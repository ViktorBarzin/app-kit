/**
 * The only module that reads process.env. It maps the platform's env
 * contract onto the package configs. The sign-in contract is the same on
 * Cloud (`signIn: app`) and on the Terraform app module (infra
 * modules/kubernetes/tanstack_app): OIDC_*, AUTH_*_GROUP, AUTH_MEMBER_GROUPS,
 * SIGNUP_MODE and the approver token. An App behind Cloud's edge
 * (`signIn: edge`) gets no OIDC_* and reads the edge's contract instead
 * (`behindCloudEdge`). Secrets may be given inline or as a `<NAME>_FILE` path.
 */
import { readFileSync } from "node:fs";
import type {
	AppAuthConfig,
	AuthDb,
	CloudAuthConfig,
	SignupMode,
} from "@viktorbarzin/auth";
import { parseMetricsPort } from "@viktorbarzin/metrics";
import {
	type ConnectionBudget,
	connectionBudgetFromEnv,
	type PgSettings,
	pgSettingsFromEnv,
} from "@viktorbarzin/pg";

import { app } from "#/app.config";

/**
 * Read through an alias: Vite rewrites the literal `process.env.NODE_ENV` to
 * "production" at build time, which would make the built server ignore the
 * runtime value. The image sets NODE_ENV=production; tests run the built
 * server with NODE_ENV=test.
 */
const runtimeEnv: Record<string, string | undefined> = process.env;

function env(name: string): string | null {
	const value = runtimeEnv[name];
	return value === undefined || value.trim() === "" ? null : value.trim();
}

/** `NAME`, or the trimmed contents of the file at `NAME_FILE`. */
function secret(name: string): string | null {
	const inline = env(name);
	if (inline !== null) return inline;
	const path = env(`${name}_FILE`);
	if (path === null) return null;
	const text = readFileSync(path, "utf8").trim();
	return text === "" ? null : text;
}

function list(name: string): string[] {
	return (env(name) ?? "")
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);
}

export function isDevelopment(): boolean {
	return runtimeEnv.NODE_ENV === "development";
}

/**
 * Development or test, exactly. Anything else (unset, "staging", a typo) is
 * treated like production, so a stray DEV_USER cannot open the app.
 */
export function isDevOrTest(): boolean {
	return isDevelopment() || runtimeEnv.NODE_ENV === "test";
}

/**
 * SIGNUP_MODE: the Terraform module's signup_mode, or Cloud's signUp
 * (`invite` for a new App); "request" when unset.
 */
export function signupMode(): SignupMode {
	const mode = env("SIGNUP_MODE") ?? "request";
	if (mode === "request" || mode === "open" || mode === "invite") return mode;
	throw new Error(
		`SIGNUP_MODE must be "request", "open" or "invite" (got "${mode}")`,
	);
}

/**
 * AUTH_MEMBER_GROUPS: a JSON array of more group names whose people are
 * members (never admins). Cloud sets the groups an App admits that are in
 * effect; unset is none.
 */
function memberGroups(): string[] {
	const raw = env("AUTH_MEMBER_GROUPS");
	if (raw === null) return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		throw new Error("AUTH_MEMBER_GROUPS must be a JSON array of group names");
	}
	if (
		!Array.isArray(parsed) ||
		!parsed.every((name) => typeof name === "string" && name.trim() !== "")
	)
		throw new Error("AUTH_MEMBER_GROUPS must be a JSON array of group names");
	return parsed.map((name: string) => name.trim());
}

export function databaseConfigured(): boolean {
	return env("DATABASE_URL") !== null;
}

/** DATABASE_URL and DATABASE_PASSWORD_FILE. */
export function pgSettings(): PgSettings {
	return pgSettingsFromEnv(runtimeEnv);
}

/**
 * The pod's Postgres connections: on Cloud a pool of
 * CLOUD_DATABASE_POOL_SIZE plus the realtime LISTEN connection (older
 * Clouds: half of CLOUD_DATABASE_CONNECTION_LIMIT), else the default pool
 * of 4 plus the LISTEN connection.
 */
export function connectionBudget(): ConnectionBudget {
	return connectionBudgetFromEnv(runtimeEnv);
}

/** Realtime (LISTEN + SSE) is on unless the connection budget is 1. Off: the UI refetches. */
export function realtimeEnabled(): boolean {
	return connectionBudget().realtime;
}

export interface BucketSettings {
	/** S3_ENDPOINT: the S3 API inside the cluster, path-style. */
	endpoint: string;
	/** S3_REGION: the region the store signs with (Garage: `garage`). */
	region: string;
	/** S3_BUCKET, or CLOUD_S3_BUCKET_<NAME> for a named Bucket. */
	bucket: string;
	accessKeyId: string;
	secretAccessKey: string;
}

/**
 * A Bucket's S3 settings, or null when the App has none (S3_BUCKET
 * unset). With a name, the Bucket of that Service: Cloud sets
 * CLOUD_S3_BUCKET_<NAME>, CLOUD_S3_ACCESS_KEY_ID_<NAME> and
 * CLOUD_S3_SECRET_ACCESS_KEY_<NAME> for each Bucket the App connects to
 * (<NAME> upper-cased, dashes as underscores), and S3_* for the first one.
 */
export function bucketSettings(name?: string): BucketSettings | null {
	const suffix =
		name === undefined ? "" : `_${name.toUpperCase().replaceAll("-", "_")}`;
	const names =
		name === undefined
			? {
					bucket: "S3_BUCKET",
					accessKeyId: "S3_ACCESS_KEY_ID",
					secretAccessKey: "S3_SECRET_ACCESS_KEY",
				}
			: {
					bucket: `CLOUD_S3_BUCKET${suffix}`,
					accessKeyId: `CLOUD_S3_ACCESS_KEY_ID${suffix}`,
					secretAccessKey: `CLOUD_S3_SECRET_ACCESS_KEY${suffix}`,
				};
	const bucket = env(names.bucket);
	if (bucket === null) return null;
	const values = {
		S3_ENDPOINT: env("S3_ENDPOINT"),
		S3_REGION: env("S3_REGION"),
		[names.accessKeyId]: env(names.accessKeyId),
		[names.secretAccessKey]: secret(names.secretAccessKey),
	};
	const missing = Object.entries(values)
		.filter(([, value]) => value === null)
		.map(([key]) => key);
	if (missing.length > 0)
		throw new Error(`${missing.join(", ")} must be set with ${names.bucket}`);
	return {
		endpoint: values.S3_ENDPOINT ?? "",
		region: values.S3_REGION ?? "",
		bucket,
		accessKeyId: values[names.accessKeyId] ?? "",
		secretAccessKey: values[names.secretAccessKey] ?? "",
	};
}

/**
 * True when Cloud's edge signs people in for this App (`signIn: edge`, which
 * is also what an App with no `signIn` gets): CLOUD_EDGE_SECRET is set and no
 * OIDC client is. Cloud sets CLOUD_EDGE_SECRET for a `signIn: app` App too,
 * so OIDC_DISCOVERY_URL with OIDC_CLIENT_ID wins. Either order of deploying
 * this build and switching the App's `signIn` keeps it working.
 */
export function behindCloudEdge(): boolean {
	const oidc =
		env("OIDC_DISCOVERY_URL") !== null && env("OIDC_CLIENT_ID") !== null;
	return !oidc && secret("CLOUD_EDGE_SECRET") !== null;
}

export interface CloudSettings {
	/** CLOUD_EDGE_SECRET: the edge sends it on every request it forwards. */
	edgeSecret: string;
	/** CLOUD_OWNER_EMAIL: the Project owner, this app's admin. */
	ownerEmail: string;
	/** CLOUD_PUBLIC_URL: `https://<host>`; the CSRF origin. */
	publicUrl: string;
}

/** The edge's env contract, or null unless the App is behind Cloud's edge. */
export function cloudSettings(): CloudSettings | null {
	if (!behindCloudEdge()) return null;
	const edgeSecret = secret("CLOUD_EDGE_SECRET") ?? "";
	const ownerEmail = env("CLOUD_OWNER_EMAIL");
	if (ownerEmail === null)
		throw new Error("CLOUD_OWNER_EMAIL must be set with CLOUD_EDGE_SECRET");
	const publicUrl = env("CLOUD_PUBLIC_URL");
	if (publicUrl === null)
		throw new Error("CLOUD_PUBLIC_URL must be set with CLOUD_EDGE_SECRET");
	return { edgeSecret, ownerEmail, publicUrl };
}

/** The identity config behind Cloud's edge. Throws anywhere else. */
export function cloudAuthConfig(): CloudAuthConfig {
	const cloud = cloudSettings();
	if (cloud === null) throw new Error("this App is not behind Cloud's edge");
	return {
		appSlug: app.slug,
		edgeSecret: cloud.edgeSecret,
		ownerEmail: cloud.ownerEmail,
		publicUrl: cloud.publicUrl,
	};
}

export function metricsPort(): number | null {
	return parseMetricsPort(runtimeEnv.METRICS_PORT);
}

/** The service fields for logs and telemetry. */
export function serviceInfo(): {
	name: string;
	version: string;
	environment: string;
} {
	return {
		name: app.slug,
		// The image sets SERVICE_VERSION to the commit it was built from.
		version: env("SERVICE_VERSION") ?? "dev",
		environment:
			env("DEPLOYMENT_ENVIRONMENT") ??
			(runtimeEnv.NODE_ENV === "production" ? "production" : "dev"),
	};
}

export interface TelemetrySettings {
	writeKey: string;
	/** The event pipeline inside the cluster, for server-side events. */
	eventsUrl: string;
	siteId: string;
	/**
	 * The browser's GlitchTip DSN, `https://<key>@<app host>/_t/x/<project>`:
	 * the app's web project, whose key is public.
	 */
	browserDsn: string | null;
	productionHosts: readonly string[];
	release: string;
	environment: string;
}

const OFF = new Set(["off", "false", "0", "no"]);

/**
 * Telemetry settings, or null when it is off: `app.telemetry.enabled` is
 * false, TELEMETRY is off, or no write key is configured (local runs, tests).
 */
export function telemetrySettings(): TelemetrySettings | null {
	if (!app.telemetry.enabled) return null;
	if (OFF.has((env("TELEMETRY") ?? "").toLowerCase())) return null;
	const writeKey = secret("TELEMETRY_WRITE_KEY");
	if (writeKey === null) return null;
	const service = serviceInfo();
	return {
		writeKey,
		eventsUrl:
			env("TELEMETRY_EVENTS_URL") ??
			"http://event-pipeline.rybbit.svc.cluster.local",
		siteId: env("TELEMETRY_SITE_ID") ?? app.telemetry.siteId,
		browserDsn: env("SENTRY_BROWSER_DSN"),
		productionHosts: app.telemetry.productionHosts,
		release: service.version,
		environment: service.environment,
	};
}

/**
 * The server's GlitchTip DSN (SENTRY_DSN): the app's server project, reached
 * inside the cluster, with a key that stays secret. Errors are reported with
 * it whether or not product events are on; null when unset or TELEMETRY is off.
 */
export function serverErrorDsn(): string | null {
	if (OFF.has((env("TELEMETRY") ?? "").toLowerCase())) return null;
	return secret("SENTRY_DSN");
}

/**
 * The identity config. `db` is passed in so this module stays free of the
 * pool. Sign-in is on with OIDC_DISCOVERY_URL and OIDC_CLIENT_ID; with
 * OIDC_CLIENT_SECRET the client is confidential (the Terraform module),
 * without it public, proven by PKCE alone (Cloud).
 */
export function authConfig(db: () => AuthDb): AppAuthConfig {
	const discoveryUrl = env("OIDC_DISCOVERY_URL");
	const clientId = env("OIDC_CLIENT_ID");
	const clientSecret = secret("OIDC_CLIENT_SECRET");
	const audiences = list("API_TOKEN_AUDIENCES");
	const members = memberGroups();
	return {
		appName: app.displayName,
		appSlug: app.slug,
		db,
		publicOrigins: list("PUBLIC_ORIGINS"),
		betterAuthSecret: secret("BETTER_AUTH_SECRET"),
		oidc:
			discoveryUrl && clientId
				? { discoveryUrl, clientId, ...(clientSecret ? { clientSecret } : {}) }
				: null,
		...(audiences.length > 0 ? { apiTokenAudiences: audiences } : {}),
		authentik: {
			apiUrl: env("AUTHENTIK_API_URL"),
			approverToken: secret("AUTHENTIK_APPROVER_TOKEN"),
			usersGroupPk: env("AUTHENTIK_USERS_GROUP_ID"),
		},
		groups: {
			users: env("AUTH_USERS_GROUP") ?? app.usersGroup,
			admins: env("AUTH_ADMINS_GROUP") ?? app.adminsGroup,
			agents: env("AUTH_AGENTS_GROUP") ?? app.agentsGroup,
			...(members.length > 0 ? { members } : {}),
		},
		signup: signupMode(),
		// DEV_USER is a dev and test fallback, honoured only when NODE_ENV is
		// exactly development or test (and @viktorbarzin/auth ignores it while
		// OIDC is configured).
		devUser: isDevOrTest() ? env("DEV_USER") : null,
	};
}
