/**
 * Membership re-checks (from each person's own refreshed tokens) and request
 * + approve against a real Postgres (TEST_DATABASE_URL) and the mock
 * Authentik, through AppAuth.
 */
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { ApiError } from "@viktorbarzin/runtime";
import { drizzle } from "drizzle-orm/bun-sql";

import { type AuthUser, createAppAuth, membershipFromGroups } from "./index.js";
import { ROTATION_GRACE_MS, saveMemberCheck } from "./membership.js";
import { adminUrl, type Harness, startHarness } from "./testdata/harness.js";

let h: Harness<Record<never, never>>;

beforeAll(async () => {
	if (!adminUrl) return;
	h = await startHarness();
}, 30_000);

afterAll(async () => {
	await h?.stop();
});

beforeEach(() => {
	if (!h) return;
	h.mock.apiCalls.length = 0;
	h.mock.apiFailure = null;
	h.mock.tokenFailure = null;
	h.mock.refreshDelayMs = 0;
	h.mock.refreshIdTokenFault = null;
	h.override({});
});

const db = () => drizzle({ client: h.sql });

function adminUser(sub: string, username: string): AuthUser {
	return { sub, username, via: "session", member: true, admin: true };
}

describe("membershipFromGroups", () => {
	const groups = {
		users: "App Users",
		admins: "App Admins",
		agents: "App Agents",
	};

	test("users, admins and agents are members; only admins are admins", () => {
		expect(membershipFromGroups(["App Users"], groups)).toEqual({
			member: true,
			admin: false,
		});
		expect(membershipFromGroups(["App Admins"], groups)).toEqual({
			member: true,
			admin: true,
		});
		expect(membershipFromGroups(["App Agents"], groups)).toEqual({
			member: true,
			admin: false,
		});
		expect(membershipFromGroups(["Home Server Admins"], groups)).toEqual({
			member: false,
			admin: false,
		});
	});

	test("GroupNames.members: a person in any admitted group is a member, never an admin", () => {
		const admitted = { ...groups, members: ["Family", "Friends"] };
		expect(membershipFromGroups(["Friends"], admitted)).toEqual({
			member: true,
			admin: false,
		});
		expect(membershipFromGroups(["Family", "Other"], admitted)).toEqual({
			member: true,
			admin: false,
		});
		expect(membershipFromGroups(["Neighbours"], admitted)).toEqual({
			member: false,
			admin: false,
		});
		expect(membershipFromGroups(["Family"], groups)).toEqual({
			member: false,
			admin: false,
		});
	});

	test("without an agents group, agents are not members", () => {
		expect(
			membershipFromGroups(["App Agents"], {
				users: "U",
				admins: "A",
				agents: null,
			}),
		).toEqual({
			member: false,
			admin: false,
		});
	});
});

describe.skipIf(!adminUrl)("membership re-check", () => {
	/** Signs in, then makes the stored answer older than the 15-minute window. */
	async function signedInStale(username: string, groups: string[]) {
		const user = h.mock.addUser({ username, groups });
		const { jar } = await h.signIn(username);
		await h.sql`update member_checks set checked_at = now() - interval '16 minutes' where sub = ${user.uid}`;
		h.mock.tokenRequests.length = 0;
		return { user, jar };
	}

	const refreshes = () =>
		h.mock.tokenRequests.filter((t) => t.grantType === "refresh_token");

	test("a fresh answer is used without asking the provider", async () => {
		await saveMemberCheck(
			db(),
			"sub-fresh",
			"fresh@example.com",
			{ member: true, admin: false },
			"id_token",
		);
		h.mock.tokenRequests.length = 0;
		expect(
			await h.appAuth.currentMembership("sub-fresh", "fresh@example.com"),
		).toEqual({
			member: true,
			admin: false,
		});
		expect(h.mock.tokenRequests).toHaveLength(0);
	});

	test("a stale answer is re-checked once for concurrent callers, from the person's refreshed id_token", async () => {
		const { user } = await signedInStale("stale@example.com", ["App Users"]);
		user.groups = ["App Admins"];
		const answers = await Promise.all(
			Array.from({ length: 5 }, () =>
				h.appAuth.currentMembership(user.uid, user.username),
			),
		);
		expect(answers.every((a) => a.member && a.admin)).toBe(true);
		// One refresh grant, with no scope parameter, so the original scope
		// (with offline_access) stays; and no directory read at all.
		expect(refreshes()).toEqual([
			{ grantType: "refresh_token", scope: "", clientSecret: true },
		]);
		expect(h.mock.apiCalls).toHaveLength(0);
		const [row] =
			await h.sql`select source from member_checks where sub = ${user.uid}`;
		expect(row).toEqual({ source: "refresh" });
	});

	test("two processes re-check at once: the one Authentik refuses takes the other's answer, so a rotation is not read as a removal", async () => {
		const { user } = await signedInStale("twopods@example.com", ["App Users"]);
		const other = createAppAuth(h.config);
		const answers = await Promise.all([
			h.appAuth.currentMembership(user.uid, user.username),
			other.currentMembership(user.uid, user.username),
		]);
		expect(answers).toEqual([
			{ member: true, admin: false },
			{ member: true, admin: false },
		]);
		const [row] = await h.sql`
			select m.member, a.refresh_token is not null as has_token
			from member_checks m join auth_account a on a.account_id = m.sub
			where m.sub = ${user.uid}`;
		expect(row).toEqual({ member: true, has_token: true });
	});

	test("two processes re-check at once and the answered one's id_token does not verify: the refused one keeps the last answer, not 'sign in again' (outcome.removal-15min)", async () => {
		const { user, jar } = await signedInStale("twopods-blip@example.com", [
			"App Users",
		]);
		const other = createAppAuth(h.config);
		h.mock.refreshIdTokenFault = "unverifiable";
		h.mock.refreshDelayMs = 100;
		try {
			const answers = await Promise.all([
				h.appAuth.currentMembershipOrNull(user.uid, user.username),
				other.currentMembershipOrNull(user.uid, user.username),
			]);
			expect(answers).toEqual([
				{ member: true, admin: false },
				{ member: true, admin: false },
			]);
		} finally {
			h.mock.refreshIdTokenFault = null;
			h.mock.refreshDelayMs = 0;
		}
		expect(refreshes()).toHaveLength(2);
		// The rotated token was kept, and the session's next re-check uses it.
		expect((await h.get("/api/me", jar)).status).toBe(200);
		expect(refreshes()).toHaveLength(3);
	});

	test("a refresh that answers for another subject drops the token at once, without waiting for a rotation (outcome.removal-15min)", async () => {
		const owner = h.mock.addUser({
			username: "token-owner@example.com",
			groups: ["App Users"],
		});
		await h.signIn(owner.username);
		const { user, jar } = await signedInStale("token-holder@example.com", [
			"App Users",
		]);
		// The stored refresh token is someone else's.
		await h.sql`
			update auth_account set refresh_token = (
				select refresh_token from auth_account where account_id = ${owner.uid}
			) where account_id = ${user.uid}`;
		const started = performance.now();
		expect(
			await h.appAuth.currentMembershipOrNull(user.uid, user.username),
		).toBeNull();
		expect(performance.now() - started).toBeLessThan(ROTATION_GRACE_MS);
		const rows = await h.sql`
			select refresh_token from auth_account where account_id = ${user.uid}`;
		expect(rows).toEqual([{ refresh_token: null }]);
		expect((await h.get("/api/me", jar)).status).toBe(401);
	});

	test("the refresh grant holds no database connection while the provider answers", async () => {
		const { user } = await signedInStale("slow@example.com", ["App Users"]);
		h.mock.refreshDelayMs = 600;
		const pending = h.appAuth.currentMembership(user.uid, user.username);
		await Bun.sleep(300);
		const busy = await h.sql`
			select count(*)::int as n from pg_stat_activity
			where datname = current_database() and pid <> pg_backend_pid()
			and (state like 'idle in transaction%' or wait_event_type = 'Lock')`;
		expect(busy).toEqual([{ n: 0 }]);
		expect((await pending).member).toBe(true);
	});

	test("the rotated refresh token is stored, encrypted, and the next re-check uses it", async () => {
		const { user } = await signedInStale("rotate@example.com", ["App Users"]);
		const before = await h.sql`
			select refresh_token from auth_account where account_id = ${user.uid}`;
		expect(
			(await h.appAuth.currentMembership(user.uid, user.username)).member,
		).toBe(true);
		const after = await h.sql`
			select refresh_token from auth_account where account_id = ${user.uid}`;
		const stored = (after[0] as { refresh_token: string }).refresh_token;
		expect(stored).not.toBe(
			(before[0] as { refresh_token: string }).refresh_token,
		);
		// Better Auth's cipher: hex or an envelope, never the token itself.
		expect(stored).toMatch(/^(\$ba\$|[0-9a-f]+$)/);
		await h.sql`update member_checks set checked_at = now() - interval '16 minutes' where sub = ${user.uid}`;
		expect(
			(await h.appAuth.currentMembership(user.uid, user.username)).member,
		).toBe(true);
		expect(refreshes()).toHaveLength(2);
	});

	test("an account the provider deactivated: the refresh is refused, the token is dropped and the session signs in again (outcome.removal-15min)", async () => {
		const { user, jar } = await signedInStale("off@example.com", ["App Users"]);
		user.isActive = false;
		expect((await h.get("/api/me", jar)).status).toBe(401);
		const rows = await h.sql`
			select refresh_token from auth_account where account_id = ${user.uid}`;
		expect(rows).toEqual([{ refresh_token: null }]);
		expect(
			(await h.appAuth.currentMembership(user.uid, user.username)).member,
		).toBe(false);
		expect(await h.registry.metrics()).toMatch(
			/^app_membership_checks_total\{outcome="refused"\} [1-9]/m,
		);
	});

	test("a refused refresh token is never stored as a removal: a member whose rotation was lost signs in again and gets in", async () => {
		// The stored token is one Authentik already rotated or revoked, as when
		// a re-check's write was lost after the provider answered.
		const { user, jar } = await signedInStale("lost@example.com", [
			"App Users",
		]);
		h.mock.revokeRefreshTokens(user.username);
		expect((await h.get("/api/me", jar)).status).toBe(401);
		const [row] =
			await h.sql`select member from member_checks where sub = ${user.uid}`;
		expect(row).toEqual({ member: true });
		const again = await h.signIn("lost@example.com");
		expect((await h.get("/api/me", again.jar)).status).toBe(200);
	});

	test("an outage keeps the last answer; with none, not a member", async () => {
		const { user } = await signedInStale("outage@example.com", ["App Users"]);
		user.groups = [];
		h.mock.tokenFailure = 500;
		try {
			expect(
				(await h.appAuth.currentMembership(user.uid, user.username)).member,
			).toBe(true);
			expect(
				(await h.appAuth.currentMembership("never-seen", "nobody@example.com"))
					.member,
			).toBe(false);
		} finally {
			h.mock.tokenFailure = null;
		}
		expect(await h.registry.metrics()).toMatch(
			/^app_membership_checks_total\{outcome="unreachable"\} [1-9]/m,
		);
		// The token survived the outage: the next re-check reads the removal.
		expect(
			(await h.appAuth.currentMembership(user.uid, user.username)).member,
		).toBe(false);
	});

	test.each([
		["no id_token", "missing"],
		["an id_token that does not verify (a JWKS blip)", "unverifiable"],
	] as const)("a 200 with %s keeps the last answer and stores the rotated refresh token, so the next re-check still works (outcome.removal-15min)", async (_name, fault) => {
		const { user, jar } = await signedInStale(`blip-${fault}@example.com`, [
			"App Users",
		]);
		const stored = async () =>
			(
				(
					await h.sql`
					select refresh_token from auth_account where account_id = ${user.uid}`
				)[0] as {
					refresh_token: string | null;
				}
			).refresh_token;
		const before = await stored();
		h.mock.refreshIdTokenFault = fault;
		try {
			expect(
				await h.appAuth.currentMembership(user.uid, user.username),
			).toEqual({ member: true, admin: false });
		} finally {
			h.mock.refreshIdTokenFault = null;
		}
		const after = await stored();
		expect(after).not.toBeNull();
		expect(after).not.toBe(before);
		expect(await h.registry.metrics()).toMatch(
			/^app_membership_checks_total\{outcome="unreachable"\} [1-9]/m,
		);
		// The provider rotated the token: the next re-check uses the new one
		// and is not refused, so the session stays signed in.
		expect(refreshes()).toHaveLength(1);
		expect((await h.get("/api/me", jar)).status).toBe(200);
		expect(refreshes()).toHaveLength(2);
		expect(await stored()).not.toBe(after);
		// And a removal still reads at the re-check after it.
		user.groups = [];
		await h.sql`update member_checks set checked_at = now() - interval '16 minutes' where sub = ${user.uid}`;
		expect((await h.get("/api/me", jar)).status).toBe(403);
	});

	test.each([
		["a client the provider refuses", { clientSecret: "wrong-secret" }],
		["no OIDC client", null],
	] as const)("with %s a stale answer is not kept (fails closed)", async (_name, change) => {
		const { user } = await signedInStale(
			`unconfigured-${crypto.randomUUID()}`,
			["App Users"],
		);
		h.override({
			oidc:
				change === null
					? null
					: {
							discoveryUrl: h.mock.discoveryUrl,
							clientId: h.mock.clientId,
							...change,
						},
		});
		expect(await h.appAuth.currentMembership(user.uid, user.username)).toEqual({
			member: false,
			admin: false,
		});
		h.override({});
		expect(
			(await h.appAuth.currentMembership(user.uid, user.username)).member,
		).toBe(true);
		expect(await h.registry.metrics()).toMatch(
			/^app_membership_checks_total\{outcome="misconfigured"\} [1-9]/m,
		);
	});

	test("a session with no refresh token (signed in before offline_access) signs in again once its answer is stale", async () => {
		h.override({ scopes: ["openid", "profile", "email"] });
		let jar: Awaited<ReturnType<typeof h.signIn>>["jar"];
		const user = h.mock.addUser({
			username: "old-session@example.com",
			groups: ["App Users"],
		});
		try {
			jar = (await h.signIn("old-session@example.com")).jar;
		} finally {
			h.override({});
		}
		expect((await h.get("/api/me", jar)).status).toBe(200);
		await h.sql`update member_checks set checked_at = now() - interval '16 minutes' where sub = ${user.uid}`;
		expect((await h.get("/api/me", jar)).status).toBe(401);
		expect(
			(await h.appAuth.currentMembership(user.uid, user.username)).member,
		).toBe(false);
		expect(await h.registry.metrics()).toMatch(
			/^app_membership_checks_total\{outcome="no_refresh_token"\} [1-9]/m,
		);
		// Signing in again stores a refresh token, and the session works.
		const again = await h.signIn("old-session@example.com");
		expect((await h.get("/api/me", again.jar)).status).toBe(200);
	});

	test("currentMembershipOrNull tells 'sign in again' (null) apart from 'not a member', which currentMembership folds together (outcome.removal-15min)", async () => {
		// An opaque agent token's owner who never signed in on the web, or
		// whose session predates offline_access: no refresh token is stored.
		await saveMemberCheck(
			db(),
			"sub-agent-only",
			"agent-only@example.com",
			{ member: true, admin: false },
			"api",
			new Date(Date.now() - 16 * 60_000),
		);
		expect(
			await h.appAuth.currentMembershipOrNull(
				"sub-agent-only",
				"agent-only@example.com",
			),
		).toBeNull();
		expect(
			await h.appAuth.currentMembership(
				"sub-agent-only",
				"agent-only@example.com",
			),
		).toEqual({ member: false, admin: false });

		// A removed member with a stored refresh token is an answer, not null.
		const { user } = await signedInStale("removed-or-null@example.com", [
			"App Users",
		]);
		user.groups = [];
		expect(
			await h.appAuth.currentMembershipOrNull(user.uid, user.username),
		).toEqual({ member: false, admin: false });
	});

	test("a re-check from a non-web caller rotates the stored refresh token and keeps the web session signed in (outcome.removal-15min)", async () => {
		const { user, jar } = await signedInStale("agent-and-web@example.com", [
			"App Users",
		]);
		expect(
			await h.appAuth.currentMembershipOrNull(user.uid, user.username),
		).toEqual({ member: true, admin: false });
		// The browser's next re-check uses the token the agent call stored.
		await h.sql`update member_checks set checked_at = now() - interval '16 minutes' where sub = ${user.uid}`;
		expect((await h.get("/api/me", jar)).status).toBe(200);
		expect(refreshes()).toHaveLength(2);
	});
});

describe.skipIf(!adminUrl)("request + approve", () => {
	/** An admin who signed in, so a re-check has their refresh token. */
	async function admin(name: string) {
		const user = h.mock.addUser({ username: name, groups: ["App Admins"] });
		await h.signIn(name);
		return adminUser(user.uid, user.username);
	}

	test("an admin approves: the approver token looks the person up and adds them to the users group", async () => {
		const boss = await admin("boss@example.com");
		const asker = h.mock.addUser({ username: "asker@example.com", groups: [] });
		await h.sql`insert into access_requests (sub, username, email, name, status)
			values (${asker.uid}, ${asker.username}, ${asker.email}, 'Asker', 'pending')`;

		const pending = await h.appAuth.listPendingRequests(boss);
		expect(pending.map((p) => p.username)).toContain("asker@example.com");

		h.mock.apiCalls.length = 0;
		await h.appAuth.approveRequest(boss, asker.uid);
		expect(asker.groups).toEqual(["App Users"]);
		expect(h.mock.apiCalls.find((c) => c.path.endsWith("/add_user/"))).toEqual({
			method: "POST",
			path: `/core/groups/${h.mock.usersGroupPk}/add_user/`,
			token: h.mock.approverToken,
		});
		expect(h.mock.apiCalls.every((c) => c.token === h.mock.approverToken)).toBe(
			true,
		);
		expect(
			await h.appAuth.currentMembership(asker.uid, asker.username),
		).toEqual({ member: true, admin: false });
		const after = await h.appAuth.listPendingRequests(boss);
		expect(after.map((p) => p.username)).not.toContain("asker@example.com");
		const [row] =
			await h.sql`select status, decided_by from access_requests where sub = ${asker.uid}`;
		expect(row).toEqual({ status: "approved", decided_by: "boss@example.com" });
	});

	test("a configured users group pk skips the group lookup", async () => {
		const boss = await admin("boss-pk@example.com");
		const asker = h.mock.addUser({
			username: "asker-pk@example.com",
			groups: [],
		});
		await h.sql`insert into access_requests (sub, username, status) values (${asker.uid}, ${asker.username}, 'pending')`;
		h.override({
			authentik: {
				apiUrl: h.mock.apiUrl,
				approverToken: h.mock.approverToken,
				usersGroupPk: h.mock.usersGroupPk,
			},
		});
		h.mock.apiCalls.length = 0;
		await h.appAuth.approveRequest(boss, asker.uid);
		expect(h.mock.apiCalls.some((c) => c.path === "/core/groups/")).toBe(false);
	});

	test("a non-admin cannot list or approve", async () => {
		const member = h.mock.addUser({
			username: "member2@example.com",
			groups: ["App Users"],
		});
		await saveMemberCheck(
			db(),
			member.uid,
			member.username,
			{ member: true, admin: false },
			"id_token",
		);
		const user = { ...adminUser(member.uid, member.username), admin: false };
		await expect(h.appAuth.listPendingRequests(user)).rejects.toMatchObject({
			status: 403,
			code: "forbidden",
		});
		await expect(
			h.appAuth.approveRequest(user, "anything"),
		).rejects.toBeInstanceOf(ApiError);
	});

	test("an admin removed at the provider loses admin within adminRecheckMaxAgeMs", async () => {
		const boss = await admin("demoted@example.com");
		const remote = h.mock.users.get("demoted@example.com");
		if (remote) remote.groups = ["App Users"];
		await h.sql`update member_checks set checked_at = now() - interval '2 minutes' where sub = ${boss.sub}`;
		h.mock.tokenRequests.length = 0;
		await expect(h.appAuth.requireAdmin(boss)).rejects.toMatchObject({
			status: 403,
		});
		expect(h.mock.tokenRequests.map((t) => t.grantType)).toEqual([
			"refresh_token",
		]);
	});

	test("an admin whose session has no refresh token is asked to sign in again (401), not told admins only", async () => {
		h.override({ scopes: ["openid", "profile", "email"] });
		let boss: AuthUser;
		try {
			boss = await admin("old-admin@example.com");
		} finally {
			h.override({});
		}
		await h.sql`update member_checks set checked_at = now() - interval '2 minutes' where sub = ${boss.sub}`;
		await expect(h.appAuth.requireAdmin(boss)).rejects.toMatchObject({
			status: 401,
			code: "unauthorized",
		});
	});

	test("a bearer caller's admin rights come from their token until it expires", async () => {
		await h.appAuth.requireAdmin({
			sub: "token-admin",
			username: "token-admin",
			via: "token",
			member: true,
			admin: true,
		});
		await expect(
			h.appAuth.requireAdmin({
				sub: "token-user",
				username: "token-user",
				via: "token",
				member: true,
				admin: false,
			}),
		).rejects.toMatchObject({ status: 403 });
	});

	test("approving someone whose account is gone is a conflict, and nothing is added", async () => {
		const boss = await admin("boss2@example.com");
		await h.sql`insert into access_requests (sub, username, status) values ('ghost-sub', 'ghost@example.com', 'pending')`;
		await expect(
			h.appAuth.approveRequest(boss, "ghost-sub"),
		).rejects.toMatchObject({ status: 409 });
		expect(h.mock.apiCalls.some((c) => c.path.endsWith("/add_user/"))).toBe(
			false,
		);
		await expect(
			h.appAuth.approveRequest(boss, "nobody"),
		).rejects.toMatchObject({ status: 404 });
	});

	test("a provider outage during approval is a 502 and leaves the request pending", async () => {
		const boss = await admin("boss3@example.com");
		const asker = h.mock.addUser({
			username: "asker3@example.com",
			groups: [],
		});
		await h.sql`insert into access_requests (sub, username, status) values (${asker.uid}, ${asker.username}, 'pending')`;
		h.mock.apiFailure = 503;
		await expect(
			h.appAuth.approveRequest(boss, asker.uid),
		).rejects.toMatchObject({ status: 502 });
		h.mock.apiFailure = null;
		const pending = await h.appAuth.listPendingRequests(boss);
		expect(pending.map((p) => p.sub)).toContain(asker.uid);
	});

	test("the dev user is an admin without asking anyone", async () => {
		await h.appAuth.requireAdmin({
			sub: null,
			username: "dev",
			via: "dev",
			member: true,
			admin: true,
		});
		await expect(
			h.appAuth.requireAdmin({
				sub: null,
				username: "x",
				via: "session",
				member: true,
				admin: true,
			}),
		).rejects.toMatchObject({ status: 403 });
	});
});

describe.skipIf(!adminUrl)("accessStatus", () => {
	test("signed out, pending with a request, then member after a recheck", async () => {
		expect(await h.appAuth.accessStatus(new Request(`${h.origin}/`))).toEqual({
			signedIn: false,
			username: null,
			member: false,
			admin: false,
			requestedAt: null,
			signup: "request",
		});
		const user = h.mock.addUser({
			username: "waiting@example.com",
			groups: [],
		});
		const { jar } = await h.signIn("waiting@example.com");
		const request = () =>
			new Request(`${h.origin}/`, { headers: { cookie: jar.header() } });
		const pending = await h.appAuth.accessStatus(request());
		expect(pending).toMatchObject({
			signedIn: true,
			username: "waiting@example.com",
			member: false,
			signup: "request",
		});
		expect(pending.requestedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
		user.groups = ["App Users"];
		expect((await h.appAuth.accessStatus(request())).member).toBe(false);
		const rechecked = await h.appAuth.accessStatus(request(), {
			recheck: true,
		});
		expect(rechecked).toMatchObject({ member: true, requestedAt: null });
	});

	test("Check again on a session with no refresh token answers signed out, so the page signs in again", async () => {
		h.override({ scopes: ["openid", "profile", "email"] });
		let jar: Awaited<ReturnType<typeof h.signIn>>["jar"];
		h.mock.addUser({ username: "no-refresh@example.com", groups: [] });
		try {
			jar = (await h.signIn("no-refresh@example.com")).jar;
		} finally {
			h.override({});
		}
		const status = await h.appAuth.accessStatus(
			new Request(`${h.origin}/`, { headers: { cookie: jar.header() } }),
			{ recheck: true },
		);
		expect(status).toMatchObject({ signedIn: false, member: false });
	});
});
