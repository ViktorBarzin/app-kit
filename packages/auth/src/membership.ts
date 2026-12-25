/**
 * Membership: may this subject use the app, and administer it?
 *
 * The first answer comes from the verified id_token's `groups` claim at
 * sign-in. Once the stored answer is older than 15 minutes, the next request
 * re-checks it from the person's own refresh token (web sign-in asks for
 * `offline_access`): the refresh gives a new id_token with their current
 * `groups`, which decide. So removing someone from the groups takes effect
 * within that window, and the app needs no token that may read the
 * directory. Authentik's refresh grant does not run the application's
 * bindings, so a refresh that succeeds proves nothing by itself; only the
 * groups it carries do.
 *
 * Failure direction:
 * - the provider refuses the refresh token (revoked, expired, already
 *   rotated, an inactive account): the token is dropped and the session
 *   signs in again, which runs the application's bindings and reads the
 *   groups from a fresh id_token. A refusal is never stored as a removal,
 *   since a rotation whose answer was lost looks the same;
 * - the provider cannot answer (network error, 5xx, a token that does not
 *   verify): the last answer stands; with no earlier answer, not a member.
 *   When it answered 200 with an id_token that does not verify, the rotated
 *   refresh token it sent is stored all the same;
 * - the app is misconfigured (no OIDC client, the client refused): fails
 *   closed and logs an ERROR on every re-check;
 * - no refresh token is stored (a session from before offline_access, or a
 *   provider without the offline_access mapping): the check cannot be made,
 *   and the session signs in again.
 * `check` answers null for "sign in again"; `current` reads it as not a
 * member.
 *
 * The refresh grant runs outside any transaction and holds no connection.
 * Only the read-compare-write after a refusal is serialised, by the
 * account's row lock: Authentik rotates the refresh token, so of two
 * processes refreshing one token at once, one is refused. That one waits up
 * to ROTATION_GRACE_MS for the stored token to change, and then takes the
 * other's answer, or the last answer when the other stored a rotated token
 * but no answer (its id_token did not verify); otherwise it drops the token.
 * A refresh that answers for another subject drops the token at once.
 *
 * Bearer callers are judged by their token's own `groups` claim until it
 * expires (app-auth.ts), not here.
 */
import { setTimeout as sleep } from "node:timers/promises";
import type { Logger } from "@viktorbarzin/log";
import { and, eq } from "drizzle-orm";

import { AuthentikNotConfigured, AuthentikUnavailable } from "./authentik.js";
import type { AuthDb, GroupNames } from "./config.js";
import type { AuthMetrics } from "./metrics.js";
import type { TokenRefresher } from "./refresh.js";
import {
	type AccessRequest,
	accessRequests,
	authAccount,
	type MemberCheck,
	memberChecks,
} from "./schema.js";

export interface Membership {
	member: boolean;
	admin: boolean;
}

const NOT_A_MEMBER: Membership = { member: false, admin: false };

/**
 * Members are in the users, admins or agents group, or one of the member
 * groups; admins are in the admins group.
 */
export function membershipFromGroups(
	groups: readonly string[],
	cfg: GroupNames,
): Membership {
	const set = new Set(groups);
	const admin = set.has(cfg.admins);
	const agent = cfg.agents ? set.has(cfg.agents) : false;
	const admitted = (cfg.members ?? []).some((name) => set.has(name));
	return { member: admin || agent || admitted || set.has(cfg.users), admin };
}

/** A token's `groups` claim as names; a token without the claim names none. */
export function claimedGroups(groups: unknown): string[] {
	return Array.isArray(groups)
		? groups.filter((g): g is string => typeof g === "string")
		: [];
}

export async function readMemberCheck(
	db: AuthDb,
	sub: string,
): Promise<MemberCheck | null> {
	const rows = await db
		.select()
		.from(memberChecks)
		.where(eq(memberChecks.sub, sub))
		.limit(1);
	return rows[0] ?? null;
}

export async function saveMemberCheck(
	db: AuthDb,
	sub: string,
	username: string,
	membership: Membership,
	source: "id_token" | "token" | "api" | "refresh",
	checkedAt: Date = new Date(),
): Promise<void> {
	await db
		.insert(memberChecks)
		.values({ sub, username, ...membership, source, checkedAt })
		.onConflictDoUpdate({
			target: memberChecks.sub,
			set: { username, ...membership, source, checkedAt },
		});
}

/**
 * Record an answer that came with a verified id_token (`groups` claim). A
 * token without the claim says nothing about membership and changes nothing.
 */
export async function recordClaimedGroups(
	db: AuthDb,
	sub: string,
	username: string,
	groups: unknown,
	source: "id_token" | "token",
	cfg: GroupNames,
): Promise<void> {
	if (!Array.isArray(groups)) return;
	await saveMemberCheck(
		db,
		sub,
		username,
		membershipFromGroups(claimedGroups(groups), cfg),
		source,
	);
}

export interface MembershipOptions {
	/** Re-ask when the stored answer is older than this. 0 forces a fresh answer. */
	maxAgeMs?: number;
	now?: () => number;
}

/** What a re-check needs from the sign-in: the refresher and the token cipher. */
export interface RefreshTokens {
	refresher: TokenRefresher;
	/** Decrypts a refresh token as Better Auth stored it. */
	open(sealed: string): Promise<string>;
	/** Encrypts a token the way Better Auth stores it. */
	seal(token: string): Promise<string>;
	providerId: string;
}

export interface MembershipChecker {
	/** The answer; not a member when it cannot be checked at all. */
	current(
		db: AuthDb,
		sub: string,
		username: string,
		opts?: MembershipOptions,
	): Promise<Membership>;
	/**
	 * As `current`, but null when the stored answer is stale and no refresh
	 * token is stored to re-check it: the session must sign in again.
	 */
	check(
		db: AuthDb,
		sub: string,
		username: string,
		opts?: MembershipOptions,
	): Promise<Membership | null>;
}

/**
 * How long a refused re-check waits for another process's rotation to land
 * before it drops the token. Two processes may refresh one token at once;
 * Authentik rotates it, so one of them is refused while the other is still
 * verifying and storing its answer, which takes milliseconds.
 */
export const ROTATION_GRACE_MS = 2_000;
const ROTATION_POLL_MS = 100;

export function createMembershipChecker(deps: {
	/** Null when sign-in is not configured: re-checks then fail closed. */
	tokens: () => Promise<RefreshTokens | null>;
	groups: () => GroupNames;
	defaultMaxAgeMs: () => number;
	metrics: () => AuthMetrics;
	log: Logger;
	/** Tests shorten it; ROTATION_GRACE_MS by default. */
	rotationGraceMs?: number;
}): MembershipChecker {
	const inFlight = new Map<string, Promise<Membership | null>>();
	const graceMs = deps.rotationGraceMs ?? ROTATION_GRACE_MS;

	function count(outcome: string): void {
		deps.metrics().membershipChecks.inc({ outcome });
	}

	/**
	 * The provider refused the refresh token, or answered for another subject.
	 * Under the account's row lock: when the stored token is no longer the one
	 * sent, another process refreshed it first and its answer stands, or the
	 * last answer when it stored a rotated token with no answer (its id_token
	 * did not verify), since the session still holds a working token. When the
	 * stored token is the one sent after `waitMs`, drop it. Either way nothing
	 * is stored as a removal: a refusal sends the session to sign in again
	 * (null), which runs the application's bindings and reads the groups from
	 * a fresh id_token.
	 */
	async function afterRefusal(
		db: AuthDb,
		accountId: string,
		sent: string,
		sub: string,
		username: string,
		last: MemberCheck | null,
		reason: string,
		waitMs: number,
	): Promise<Membership | null> {
		const deadline = Date.now() + waitMs;
		for (;;) {
			const outcome = await db.transaction(async (tx) => {
				const [row] = await tx
					.select({ refreshToken: authAccount.refreshToken })
					.from(authAccount)
					.where(eq(authAccount.id, accountId))
					.limit(1)
					.for("update");
				if (row?.refreshToken !== sent) return "rotated" as const;
				if (Date.now() < deadline) return "wait" as const;
				await tx
					.update(authAccount)
					.set({ refreshToken: null, updatedAt: new Date() })
					.where(eq(authAccount.id, accountId));
				return "dropped" as const;
			});
			if (outcome === "rotated") {
				const latest = await readMemberCheck(db, sub);
				if (
					latest &&
					latest.checkedAt.getTime() !== (last?.checkedAt.getTime() ?? null)
				)
					return { member: latest.member, admin: latest.admin };
				return last ? { member: last.member, admin: last.admin } : NOT_A_MEMBER;
			}
			if (outcome === "dropped") {
				count("refused");
				deps.log.info(
					"membership: the provider refused the refresh token; the session signs in again",
					{ sub, user: username, reason },
				);
				return null;
			}
			await sleep(ROTATION_POLL_MS);
		}
	}

	/**
	 * Refresh outside any transaction, so no connection or row lock is held
	 * while the provider answers; then store the tokens and the answer in one
	 * short transaction.
	 */
	async function recheck(
		db: AuthDb,
		sub: string,
		username: string,
		last: MemberCheck | null,
	): Promise<Membership | null> {
		try {
			const tokens = await deps.tokens();
			if (!tokens)
				throw new AuthentikNotConfigured("OIDC sign-in is not configured");
			const [account] = await db
				.select({ id: authAccount.id, refreshToken: authAccount.refreshToken })
				.from(authAccount)
				.where(
					and(
						eq(authAccount.providerId, tokens.providerId),
						eq(authAccount.accountId, sub),
					),
				)
				.limit(1);
			if (!account?.refreshToken) {
				count("no_refresh_token");
				deps.log.warning(
					"membership: no refresh token to re-check with; the session signs in again",
					{ sub, user: username },
				);
				return null;
			}
			let refreshToken: string;
			try {
				refreshToken = await tokens.open(account.refreshToken);
			} catch {
				count("no_refresh_token");
				deps.log.warning(
					"membership: the stored refresh token cannot be read; the session signs in again",
					{ sub, user: username },
				);
				return null;
			}
			const answer = await tokens.refresher.refresh(refreshToken);
			if (answer.kind === "unverified") {
				// No groups to believe, but the provider spent the token it was
				// sent: keep the rotated one, or the next re-check is refused
				// and signs the person out over one blip.
				if (answer.refreshToken) {
					const sealed = await tokens.seal(answer.refreshToken);
					await db
						.update(authAccount)
						.set({ refreshToken: sealed, updatedAt: new Date() })
						.where(eq(authAccount.id, account.id));
				}
				throw new AuthentikUnavailable(answer.reason);
			}
			if (answer.kind === "refused")
				return await afterRefusal(
					db,
					account.id,
					account.refreshToken,
					sub,
					username,
					last,
					answer.reason,
					graceMs,
				);
			// The token is spent and answers for someone else: no rotation by
			// another process explains that, so there is nothing to wait for.
			if (answer.sub !== sub)
				return await afterRefusal(
					db,
					account.id,
					account.refreshToken,
					sub,
					username,
					last,
					"another sub",
					0,
				);
			if (answer.groups === null)
				deps.log.warning(
					"membership: the refreshed id_token has no groups claim; not a member",
					{ sub, user: username },
				);
			const membership = membershipFromGroups(
				answer.groups ?? [],
				deps.groups(),
			);
			const { tokens: fresh } = answer;
			const sealedAccess = await tokens.seal(fresh.accessToken);
			const sealedRefresh = fresh.refreshToken
				? await tokens.seal(fresh.refreshToken)
				: null;
			await db.transaction(async (tx) => {
				await tx
					.update(authAccount)
					.set({
						accessToken: sealedAccess,
						...(sealedRefresh ? { refreshToken: sealedRefresh } : {}),
						idToken: fresh.idToken,
						accessTokenExpiresAt: fresh.accessTokenExpiresAt,
						updatedAt: new Date(),
					})
					.where(eq(authAccount.id, account.id));
				await saveMemberCheck(tx, sub, username, membership, "refresh");
			});
			count(membership.member ? "member" : "removed");
			if (last?.member && !membership.member)
				deps.log.info("membership: no longer a member", {
					sub,
					user: username,
				});
			return membership;
		} catch (err) {
			if (err instanceof AuthentikNotConfigured) {
				count("misconfigured");
				deps.log.error("membership: cannot re-check, access refused", {
					sub,
					user: username,
					error: err.message,
				});
				return NOT_A_MEMBER;
			}
			if (!(err instanceof AuthentikUnavailable)) throw err;
			count("unreachable");
			deps.log.warning("membership: cannot check, the last answer stands", {
				sub,
				user: username,
				error: err.message,
			});
			return last ? { member: last.member, admin: last.admin } : NOT_A_MEMBER;
		}
	}

	async function check(
		db: AuthDb,
		sub: string,
		username: string,
		opts: MembershipOptions = {},
	): Promise<Membership | null> {
		const maxAge = opts.maxAgeMs ?? deps.defaultMaxAgeMs();
		const now = opts.now ?? Date.now;
		const last = await readMemberCheck(db, sub);
		if (last && maxAge > 0 && now() - last.checkedAt.getTime() < maxAge) {
			return { member: last.member, admin: last.admin };
		}
		const pending = inFlight.get(sub);
		if (pending) return pending;
		const started = recheck(db, sub, username, last).finally(() =>
			inFlight.delete(sub),
		);
		inFlight.set(sub, started);
		return started;
	}

	return {
		check,
		async current(db, sub, username, opts) {
			return (await check(db, sub, username, opts)) ?? NOT_A_MEMBER;
		},
	};
}

export interface RequestDetails {
	sub: string;
	username: string;
	email: string | null;
	name: string | null;
}

/** File (or refresh) a pending request. An approved request is left alone. */
export async function fileAccessRequest(
	db: AuthDb,
	details: RequestDetails,
): Promise<void> {
	await db
		.insert(accessRequests)
		.values({ ...details, status: "pending" })
		.onConflictDoUpdate({
			target: accessRequests.sub,
			set: {
				username: details.username,
				email: details.email,
				name: details.name,
			},
		});
}

export async function getAccessRequest(
	db: AuthDb,
	sub: string,
): Promise<AccessRequest | null> {
	const rows = await db
		.select()
		.from(accessRequests)
		.where(eq(accessRequests.sub, sub))
		.limit(1);
	return rows[0] ?? null;
}
