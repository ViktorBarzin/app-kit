/**
 * Postgres access for an app on the shared CNPG cluster: Drizzle on Bun's
 * built-in SQL client (`drizzle-orm/bun-sql`).
 *
 * - The password comes from DATABASE_PASSWORD_FILE, read each time a new
 *   connection opens, so a Vault rotation does not break new connections.
 * - An app pod keeps at most 5 connections by default: the pool
 *   (APP_POOL_MAX = 4) plus the realtime LISTEN connection. The migrate
 *   entrypoint uses 1. On Cloud the pool is CLOUD_DATABASE_POOL_SIZE
 *   (connectionBudgetFromEnv); a platform with a smaller per-role
 *   connection limit sizes the pool with `max` and connectionBudget().
 * - A pool connection idle for POOL_IDLE_TIMEOUT_S (30 s) closes, so a quiet
 *   pod keeps only its LISTEN connection and the shared max_connections goes
 *   to pods that are busy. Bun opens the pool up to `max` on the first query
 *   and again after the pool drained. The realtime LISTEN client and the
 *   migrate entrypoint pass idleTimeout 0.
 * - Nothing connects at import time: the first getDb() call opens the pool.
 * - drizzle-orm's migrator takes no lock of its own, so runMigrations holds a
 *   session-level pg_advisory_lock around it.
 */
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { getLogger, type Logger } from "@viktorbarzin/log";
import { processSingleton } from "@viktorbarzin/runtime";
import { SQL } from "bun";
import { type BunSQLDatabase, drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";

export interface PgSettings {
	/** DATABASE_URL, normally without a password, e.g. `postgres://app@pg-host:5432/app`. */
	url: string;
	/** DATABASE_PASSWORD_FILE: a mounted file with the rotated password; null uses the URL's password. */
	passwordFile: string | null;
}

/** ADR budget: 5 connections per pod, one of them the realtime LISTEN. The default pool size. */
export const APP_POOL_MAX = 4;

/**
 * Seconds a pool connection may sit idle before Bun closes it. Requests come
 * in bursts a few seconds apart, and an in-cluster reconnect costs a few
 * milliseconds, so 30 s keeps a connection through a burst and lets a quiet
 * pod give its connections back. Bun's own default is 0, never.
 */
export const POOL_IDLE_TIMEOUT_S = 30;

/** How many Postgres connections one app pod may hold, and how it spends them. */
export interface ConnectionBudget {
	/** Every connection the pod may hold: the pool plus the LISTEN connection. */
	perPod: number;
	/** The pool's `max`. */
	poolMax: number;
	/** Whether the pod may hold a realtime LISTEN connection (one of perPod). */
	realtime: boolean;
}

/**
 * The per-pod budget for a role whose connection limit is `limit` (null: no
 * limit given, the default pool of APP_POOL_MAX plus one LISTEN connection).
 *
 * A pod gets half the limit, rounded down: during a rollout a surge pod runs
 * beside the old one, and the migrate container connects while the old pod
 * still holds its connections. Realtime takes one of them only when at least
 * two are left; with one, realtime is off and the pool has it.
 */
export function connectionBudget(limit: number | null): ConnectionBudget {
	if (limit === null)
		return { perPod: APP_POOL_MAX + 1, poolMax: APP_POOL_MAX, realtime: true };
	const perPod = Number.isInteger(limit) ? Math.floor(limit / 2) : 0;
	if (perPod < 1)
		throw new Error(
			`a connection limit of ${limit} leaves no connection per pod (at least 2 needed)`,
		);
	const realtime = perPod >= 2;
	return { perPod, poolMax: realtime ? perPod - 1 : perPod, realtime };
}

/**
 * The per-pod budget from the platform contract:
 *
 * - CLOUD_DATABASE_POOL_SIZE (a whole number >= 1): Cloud's own count of
 *   the pool each pod may open, with the LISTEN connection on top. Cloud
 *   works it out from the role's limit, the App's instances and every other
 *   process on the database.
 * - else CLOUD_DATABASE_CONNECTION_LIMIT: connectionBudget(limit), half the
 *   role's limit.
 * - else no limit: the default pool of APP_POOL_MAX plus one LISTEN.
 */
export function connectionBudgetFromEnv(
	env: Record<string, string | undefined> = process.env,
): ConnectionBudget {
	const pool = nonEmpty(env.CLOUD_DATABASE_POOL_SIZE);
	if (pool !== null) {
		if (!/^[0-9]+$/.test(pool) || Number(pool) < 1)
			throw new Error(
				`CLOUD_DATABASE_POOL_SIZE must be a whole number of at least 1 (got "${pool}")`,
			);
		return { perPod: Number(pool) + 1, poolMax: Number(pool), realtime: true };
	}
	const raw = nonEmpty(env.CLOUD_DATABASE_CONNECTION_LIMIT);
	if (raw === null) return connectionBudget(null);
	if (!/^[0-9]+$/.test(raw))
		throw new Error(
			`CLOUD_DATABASE_CONNECTION_LIMIT must be a whole number (got "${raw}")`,
		);
	return connectionBudget(Number(raw));
}

function nonEmpty(value: string | undefined): string | null {
	return value === undefined || value.trim() === "" ? null : value.trim();
}

/**
 * The platform env contract the Terraform app module sets: DATABASE_URL
 * (required) and DATABASE_PASSWORD_FILE.
 */
export function pgSettingsFromEnv(
	env: Record<string, string | undefined> = process.env,
): PgSettings {
	const url = nonEmpty(env.DATABASE_URL);
	if (url === null) throw new Error("DATABASE_URL is not set");
	return { url, passwordFile: nonEmpty(env.DATABASE_PASSWORD_FILE) };
}

/** The mounted password file's contents, without one trailing newline. */
export async function readPasswordFile(path: string): Promise<string> {
	const text = await Bun.file(path).text();
	return text.replace(/\r?\n$/, "");
}

/**
 * A Bun SQL client for `settings`. `max` defaults to APP_POOL_MAX and
 * `idleTimeout` (seconds) to POOL_IDLE_TIMEOUT_S; 0 keeps idle connections
 * open, as a realtime LISTEN client needs.
 */
export function createSqlClient(
	settings: PgSettings,
	opts: { max?: number; idleTimeout?: number } = {},
): SQL {
	const { passwordFile } = settings;
	return new SQL({
		url: settings.url,
		max: opts.max ?? APP_POOL_MAX,
		idleTimeout: opts.idleTimeout ?? POOL_IDLE_TIMEOUT_S,
		...(passwordFile ? { password: () => readPasswordFile(passwordFile) } : {}),
	});
}

export interface Pool<TSchema extends Record<string, unknown>> {
	getDb(): BunSQLDatabase<TSchema>;
	getClient(): SQL;
	close(): Promise<void>;
}

/**
 * The app's pool, once per process (keyed by `key`): lazy, so nothing
 * connects until the first getDb() or getClient(). `max` (default
 * APP_POOL_MAX) is read when the pool opens. `idleTimeout` (seconds,
 * default POOL_IDLE_TIMEOUT_S) closes a connection idle that long; 0 never
 * does.
 */
export function createPool<TSchema extends Record<string, unknown>>(opts: {
	settings: () => PgSettings;
	schema: TSchema;
	key?: string;
	max?: number | (() => number);
	idleTimeout?: number;
}): Pool<TSchema> {
	const slot = processSingleton(opts.key ?? "db.pool", () => ({
		shared: null as { client: SQL; db: BunSQLDatabase<TSchema> } | null,
	}));
	const open = () => {
		if (slot.shared === null) {
			const max =
				typeof opts.max === "function"
					? opts.max()
					: (opts.max ?? APP_POOL_MAX);
			if (!Number.isInteger(max) || max < 1)
				throw new Error(`pool max must be a whole number >= 1 (got ${max})`);
			const client = createSqlClient(opts.settings(), {
				max,
				...(opts.idleTimeout === undefined
					? {}
					: { idleTimeout: opts.idleTimeout }),
			});
			slot.shared = { client, db: drizzle({ client, schema: opts.schema }) };
		}
		return slot.shared;
	};
	return {
		getDb: () => open().db,
		getClient: () => open().client,
		async close() {
			if (slot.shared === null) return;
			const { client } = slot.shared;
			slot.shared = null;
			await client.close();
		},
	};
}

/** A per-app advisory-lock key: the first 8 bytes of sha256(`migrate:<app>`) as a signed int64. */
export function migrationLockKey(appName: string): bigint {
	const digest = createHash("sha256").update(`migrate:${appName}`).digest();
	return BigInt.asIntN(64, digest.readBigUInt64BE(0));
}

export interface MigrateOptions {
	migrationsFolder: string;
	lockKey: bigint;
	migrationsSchema?: string;
	migrationsTable?: string;
	/** Runs under the lock, before the migrator (e.g. marking a pulled baseline as applied). */
	beforeMigrate?: (client: SQL) => Promise<void>;
	logger?: Logger;
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

async function appliedCount(
	client: SQL,
	schema: string,
	table: string,
): Promise<number> {
	const [exists] = await client`
		select to_regclass(${`"${schema}"."${table}"`}) is not null as found`;
	if (!(exists as { found: boolean }).found) return 0;
	const [row] = await client.unsafe(
		`select count(*)::int as n from "${schema}"."${table}"`,
	);
	return (row as { n: number }).n;
}

/**
 * Run the migrations in `migrationsFolder` under a session advisory lock.
 * The client must have a pool of exactly one connection, so the lock, the
 * migrator's transaction and the unlock share one session.
 */
export async function runMigrations(
	client: SQL,
	opts: MigrateOptions,
): Promise<{ applied: number }> {
	const log = opts.logger ?? getLogger("pg.migrate");
	const schema = opts.migrationsSchema ?? "drizzle";
	const table = opts.migrationsTable ?? "__drizzle_migrations";
	if (!IDENTIFIER.test(schema) || !IDENTIFIER.test(table))
		throw new Error("migrations schema and table must be plain identifiers");
	log.info("waiting for migration lock", { lock_key: opts.lockKey });
	await client`select pg_advisory_lock(${opts.lockKey})`;
	try {
		if (opts.beforeMigrate) await opts.beforeMigrate(client);
		const before = await appliedCount(client, schema, table);
		await migrate(drizzle({ client }), {
			migrationsFolder: opts.migrationsFolder,
			migrationsSchema: schema,
			migrationsTable: table,
		});
		const applied = (await appliedCount(client, schema, table)) - before;
		log.info("migrations complete", { applied });
		return { applied };
	} finally {
		await client`select pg_advisory_unlock(${opts.lockKey})`;
	}
}

/**
 * The migrate entrypoint's body, for an init container or Job:
 *
 *   process.exitCode = await runMigrateCli({ lockKey })
 *
 * Reads DATABASE_URL, DATABASE_PASSWORD_FILE and MIGRATIONS_DIR (default
 * ./drizzle). Returns the exit code.
 */
export async function runMigrateCli(opts: {
	lockKey: bigint;
	beforeMigrate?: MigrateOptions["beforeMigrate"];
	env?: Record<string, string | undefined>;
	logger?: Logger;
}): Promise<number> {
	const env = opts.env ?? process.env;
	const log = opts.logger ?? getLogger("pg.migrate");
	const folder = resolve(nonEmpty(env.MIGRATIONS_DIR) ?? "drizzle");
	let client: SQL | null = null;
	try {
		// idleTimeout 0: the advisory lock lives as long as the session does.
		client = createSqlClient(pgSettingsFromEnv(env), {
			max: 1,
			idleTimeout: 0,
		});
		await runMigrations(client, {
			migrationsFolder: folder,
			lockKey: opts.lockKey,
			logger: log,
			...(opts.beforeMigrate ? { beforeMigrate: opts.beforeMigrate } : {}),
		});
		return 0;
	} catch (err) {
		log.exception("migration failed", err, { migrations_dir: folder });
		return 1;
	} finally {
		await client?.close().catch(() => {});
	}
}
