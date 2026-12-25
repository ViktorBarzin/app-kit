/**
 * Sign-in, sessions, bearer tokens and CSRF over HTTP, against an in-process
 * router wired to AppAuth, a real Postgres (TEST_DATABASE_URL) and the mock
 * Authentik. The template's HTTP test covers the same flow in a built app.
 */
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setSystemTime,
	test,
} from "bun:test";
import { DEFAULTS } from "./index.js";
import { adminUrl, type Harness, startHarness } from "./testdata/harness.js";
import { CookieJar, follow } from "./testing/index.js";

const DAY_MS = 24 * 3600 * 1000;
const SESSION = "__Host-app.session_token";

/** The session Set-Cookie headers on a response. */
function sessionCookies(res: Response): string[] {
	return res.headers.getSetCookie().filter((c) => c.startsWith(`${SESSION}=`));
}

/** A Set-Cookie header's Max-Age, in seconds. */
function maxAge(header: string | undefined): number | null {
	const match = /;\s*max-age=(\d+)/i.exec(header ?? "");
	return match ? Number(match[1]) : null;
}

let h: Harness<{ team: string }>;
const enriched: Array<{ sub: string | null; username: string }> = [];

beforeAll(async () => {
	if (!adminUrl) return;
	h = await startHarness<{ team: string }>({
		enrich: async (_db, who) => {
			enriched.push(who);
			return { team: `team-of-${who.username}` };
		},
	});
}, 30_000);

afterAll(async () => {
	await h?.stop();
});

describe.skipIf(!adminUrl)("browser sign-in", () => {
	test("starts the OAuth flow with PKCE, a nonce and offline_access", async () => {
		h.mock.addUser({ username: "first@example.com", groups: ["App Users"] });
		const { hops } = await h.signIn("first@example.com");
		expect(hops[0]?.status).toBe(302);
		const authorize = new URL(hops[1]?.url ?? "");
		expect(authorize.origin).toBe(h.mock.apiUrl);
		expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
		expect(authorize.searchParams.get("code_challenge")).toBeTruthy();
		expect(authorize.searchParams.get("nonce")).toBeTruthy();
		expect(authorize.searchParams.get("prompt")).toBeNull();
		expect(authorize.searchParams.get("scope")?.split(" ").sort()).toEqual([
			"email",
			"offline_access",
			"openid",
			"profile",
		]);
		expect(authorize.searchParams.get("redirect_uri")).toBe(
			`${h.origin}/api/auth/callback/authentik`,
		);
	});

	test("signin.app-env: on a second public origin the redirect_uri, state and session stay on that host", async () => {
		// localhost and 127.0.0.1 reach the same server; the visitor signs in
		// from the second origin, which is not Better Auth's first.
		const port = new URL(h.origin).port;
		h.override({ publicOrigins: [`http://localhost:${port}`, h.origin] });
		try {
			h.mock.addUser({ username: "second@example.com", groups: ["App Users"] });
			const { jar, hops, response } = await h.signIn("second@example.com");
			const authorize = new URL(hops[1]?.url ?? "");
			expect(authorize.searchParams.get("redirect_uri")).toBe(
				`${h.origin}/api/auth/callback/authentik`,
			);
			expect(hops.at(-1)?.url).toBe(`${h.origin}/`);
			expect(response.status).toBe(200);
			const me = await h.get("/api/me", jar);
			expect(me.status).toBe(200);
			// The first origin keeps its own host.
			const other = await fetch(
				`http://localhost:${port}/api/auth/start?return=%2F`,
				{ redirect: "manual" },
			);
			const location = new URL(other.headers.get("location") ?? "");
			expect(location.searchParams.get("redirect_uri")).toBe(
				`http://localhost:${port}/api/auth/callback/authentik`,
			);
		} finally {
			h.override({});
		}
	});

	test("a member gets a host-only __Host- session cookie and is resolved with enrich's fields", async () => {
		const user = h.mock.addUser({
			username: "member@example.com",
			groups: ["App Users"],
		});
		const { jar, hops, response } = await h.signIn(
			"member@example.com",
			"/api/auth/start?return=%2Flist%3Fx%3D1",
		);
		expect(hops.at(-1)?.url).toBe(`${h.origin}/list?x=1`);
		expect(response.status).toBe(200);
		const session = jar.raw.find((c) =>
			c.startsWith("__Host-app.session_token="),
		);
		expect(session).toBeDefined();
		const attributes = (session ?? "").toLowerCase();
		expect(attributes).toContain("secure");
		expect(attributes).toContain("httponly");
		expect(attributes).toContain("path=/");
		expect(attributes).toContain("samesite=lax");
		expect(attributes).not.toContain("domain=");
		expect(
			h.mock.tokenRequests.every((t) => t.grantType === "authorization_code"),
		).toBe(true);

		const me = await h.get("/api/me", jar);
		expect(me.status).toBe(200);
		expect(await me.json()).toEqual({
			team: "team-of-member@example.com",
			sub: user.uid,
			username: "member@example.com",
			via: "session",
			member: true,
			admin: false,
		});
		expect(enriched).toContainEqual({
			sub: user.uid,
			username: "member@example.com",
		});
	});

	test("sessions are capped at 7 days and never extended", async () => {
		h.mock.addUser({ username: "cap@example.com", groups: ["App Users"] });
		const { jar } = await h.signIn("cap@example.com");
		const seconds = async () => {
			const [row] = await h.sql`
				select extract(epoch from (s.expires_at - s.created_at))::int as seconds
				from auth_session s join auth_account a on a.user_id = s.user_id
				join member_checks m on m.sub = a.account_id where m.username = 'cap@example.com'`;
			return (row as { seconds: number }).seconds;
		};
		expect(await seconds()).toBe(7 * 24 * 3600);
		await h.get("/api/me", jar);
		expect(await seconds()).toBe(7 * 24 * 3600);
	});

	test("with sessionIdleSeconds unset, a use sends no new session cookie", async () => {
		h.mock.addUser({
			username: "capcookie@example.com",
			groups: ["App Users"],
		});
		const { jar } = await h.signIn("capcookie@example.com");
		const start = Date.now();
		try {
			setSystemTime(new Date(start + 2 * DAY_MS));
			const res = await h.get("/page/me", jar);
			expect(res.status).toBe(200);
			expect(sessionCookies(res)).toEqual([]);
		} finally {
			setSystemTime();
		}
	});

	test("a subject without an email gets a placeholder under the app slug", async () => {
		const user = h.mock.addUser({
			username: "noemail",
			email: null,
			groups: ["App Users"],
		});
		await h.signIn("noemail");
		const rows =
			await h.sql`select email from auth_user where name = 'noemail'`;
		expect(rows).toEqual([{ email: `${user.uid}@users.app.invalid` }]);
	});

	test("the anonymous guest is sent back with prompt=login", async () => {
		h.mock.addUser({ username: "real@example.com", groups: ["App Users"] });
		h.mock.session = "guest";
		h.mock.loginAs = "real@example.com";
		h.mock.authorizations.length = 0;
		const jar = new CookieJar();
		const { hops } = await follow(
			`${h.origin}/api/auth/start?return=%2F`,
			jar,
			h.origin,
		);
		expect(h.mock.authorizations.map((a) => [a.prompt, a.user])).toEqual([
			[null, "guest"],
			["login", "real@example.com"],
		]);
		expect(
			hops.some((hop) =>
				hop.url.includes("/api/auth/start?return=%2F&login=1"),
			),
		).toBe(true);
		expect(hops.at(-1)?.url).toBe(`${h.origin}/`);
		expect((await h.get("/api/me", jar)).status).toBe(200);
		const guests =
			await h.sql`select count(*)::int as n from auth_user where name = 'guest'`;
		expect((guests[0] as { n: number }).n).toBe(0);
	});

	test("a guest again after prompt=login stops on the error page, not a loop", async () => {
		h.mock.session = "guest";
		h.mock.loginAs = "guest";
		const jar = new CookieJar();
		const { hops } = await follow(
			`${h.origin}/api/auth/start?return=%2F`,
			jar,
			h.origin,
		);
		expect(hops.at(-1)?.url).toBe(
			`${h.origin}/api/auth/error?error=guest_session`,
		);
		expect(jar.cookies.has("__Host-app.session_token")).toBe(false);
	});

	test("an absolute return URL is not followed (no open redirect)", async () => {
		h.mock.addUser({ username: "redir@example.com", groups: ["App Users"] });
		const { hops } = await h.signIn(
			"redir@example.com",
			"/api/auth/start?return=https%3A%2F%2Fevil.example%2F",
		);
		expect(hops.at(-1)?.url).toBe(`${h.origin}/`);
		for (const evil of [
			"/.//evil.example/x",
			"/..//evil.example",
			"/./\\evil",
		]) {
			const res = await h.get(
				`/api/auth/finish?return=${encodeURIComponent(evil)}`,
				null,
			);
			expect(res.status).toBe(302);
			expect(res.headers.get("location")).toBe("/");
		}
	});

	test("sign-out ends the session", async () => {
		h.mock.addUser({ username: "bye@example.com", groups: ["App Users"] });
		const { jar } = await h.signIn("bye@example.com");
		const out = await fetch(`${h.origin}/api/auth/sign-out`, {
			method: "POST",
			headers: {
				cookie: jar.header(),
				origin: h.origin,
				"content-type": "application/json",
			},
			body: "{}",
		});
		expect(out.status).toBe(200);
		jar.store(out);
		expect((await h.get("/api/me", jar)).status).toBe(401);
	});

	test("Better Auth endpoints the app does not use are refused", async () => {
		const res = await fetch(`${h.origin}/api/auth/sign-in/social`, {
			method: "POST",
			headers: { origin: h.origin, "content-type": "application/json" },
			body: JSON.stringify({ provider: "authentik" }),
		});
		expect(res.status).toBe(404);
	});

	test("sign-ins are counted under the configured metric prefix", async () => {
		const text = await h.registry.metrics();
		expect(text).toMatch(/^app_sign_ins_total\{outcome="member"\} [1-9]/m);
		expect(text).toMatch(/^app_sign_ins_total\{outcome="guest"\} [1-9]/m);
	});
});

describe.skipIf(!adminUrl)("idle sessions (sessionIdleSeconds)", () => {
	const idle = 30 * 24 * 3600;
	beforeAll(() => h.override({ sessionIdleSeconds: idle }));
	afterAll(() => {
		setSystemTime();
		h.override({});
	});

	/** Seconds between two of the session's timestamps, computed in Postgres. */
	const span = async (username: string) => {
		const [row] = await h.sql`
			select extract(epoch from (s.expires_at - s.created_at))::int as lifetime,
				extract(epoch from (s.expires_at - s.updated_at))::int as left_after_update,
				s.expires_at::text as expires_at, s.updated_at::text as updated_at
			from auth_session s join auth_account a on a.user_id = s.user_id
			join member_checks m on m.sub = a.account_id where m.username = ${username}`;
		return row as
			| {
					lifetime: number;
					left_after_update: number;
					expires_at: string;
					updated_at: string;
			  }
			| undefined;
	};

	test("sign-in sets a session and a cookie that last sessionIdleSeconds", async () => {
		h.mock.addUser({ username: "idle0@example.com", groups: ["App Users"] });
		const { jar } = await h.signIn("idle0@example.com");
		expect((await span("idle0@example.com"))?.lifetime).toBe(idle);
		const cookie = jar.raw.filter((c) => c.startsWith(`${SESSION}=`)).at(-1);
		expect(maxAge(cookie)).toBe(idle);
	});

	test("a session used on day 29 is renewed: its row and its cookie move forward", async () => {
		const user = h.mock.addUser({
			username: "idle29@example.com",
			groups: ["App Users"],
		});
		const { jar } = await h.signIn("idle29@example.com");
		const start = Date.now();
		try {
			setSystemTime(new Date(start + 29 * DAY_MS));
			h.mock.tokenRequests.length = 0;
			const res = await h.get("/api/me", jar);
			expect(res.status).toBe(200);
			// The row now ends 30 days after this use, 59 days after sign-in.
			const row = await span("idle29@example.com");
			expect(row?.left_after_update).toBe(idle);
			expect(Math.round((row?.lifetime ?? 0) / 86_400)).toBe(59);
			// The browser cookie follows, once, with a fresh Max-Age.
			const renewed = sessionCookies(res);
			expect(renewed).toHaveLength(1);
			expect(maxAge(renewed[0])).toBe(idle);
			// The 15-minute membership re-check still runs, from the refresh token.
			expect(h.mock.tokenRequests.map((t) => t.grantType)).toEqual([
				"refresh_token",
			]);
			jar.store(res);
			// Day 58: 29 days after the last use, past the sign-in's 30 days.
			setSystemTime(new Date(start + 58 * DAY_MS));
			const later = await h.get("/api/me", jar);
			expect(later.status).toBe(200);
			expect(await later.json()).toMatchObject({ sub: user.uid });
		} finally {
			setSystemTime();
		}
	});

	test("a page that resolves the session without handleApi also renews the cookie", async () => {
		h.mock.addUser({ username: "idlepage@example.com", groups: ["App Users"] });
		const { jar } = await h.signIn("idlepage@example.com");
		const start = Date.now();
		try {
			setSystemTime(new Date(start + 2 * DAY_MS));
			const res = await h.get("/page/me", jar);
			expect(res.status).toBe(200);
			expect(await res.json()).toMatchObject({ via: "session" });
			const renewed = sessionCookies(res);
			expect(renewed).toHaveLength(1);
			expect(maxAge(renewed[0])).toBe(idle);
		} finally {
			setSystemTime();
		}
	});

	test("a session left unused for 31 days is refused and its cookie cleared", async () => {
		h.mock.addUser({ username: "idle31@example.com", groups: ["App Users"] });
		const { jar } = await h.signIn("idle31@example.com");
		const start = Date.now();
		try {
			setSystemTime(new Date(start + 31 * DAY_MS));
			const res = await h.get("/api/me", jar);
			expect(res.status).toBe(401);
			jar.store(res);
			expect(jar.cookies.has(SESSION)).toBe(false);
			expect(await span("idle31@example.com")).toBeUndefined();
		} finally {
			setSystemTime();
		}
	});

	test("a use within a day of the last renewal writes nothing and sends no cookie", async () => {
		h.mock.addUser({ username: "idle1h@example.com", groups: ["App Users"] });
		const { jar } = await h.signIn("idle1h@example.com");
		const before = await span("idle1h@example.com");
		const start = Date.now();
		try {
			setSystemTime(new Date(start + 23 * 3600 * 1000));
			const res = await h.get("/api/me", jar);
			expect(res.status).toBe(200);
			expect(sessionCookies(res)).toEqual([]);
			expect(await span("idle1h@example.com")).toEqual(before);
		} finally {
			setSystemTime();
		}
	});
});

describe.skipIf(!adminUrl)("membership", () => {
	test("a signed-in non-member gets 403 access_pending and an access request", async () => {
		const user = h.mock.addUser({
			username: "stranger@example.com",
			groups: [],
		});
		const { jar } = await h.signIn("stranger@example.com");
		const me = await h.get("/api/me", jar);
		expect(me.status).toBe(403);
		expect((await me.json()).error.code).toBe("access_pending");
		const rows =
			await h.sql`select status, username from access_requests where sub = ${user.uid}`;
		expect(rows).toEqual([
			{ status: "pending", username: "stranger@example.com" },
		]);
	});

	test("in open sign-up mode a non-member files no request", async () => {
		h.override({ signup: "open" });
		try {
			const user = h.mock.addUser({ username: "open@example.com", groups: [] });
			const { jar } = await h.signIn("open@example.com");
			expect((await h.get("/api/me", jar)).status).toBe(403);
			const rows =
				await h.sql`select 1 from access_requests where sub = ${user.uid}`;
			expect(rows).toHaveLength(0);
		} finally {
			h.override({});
		}
	});

	test("approval auto: a non-member is a member at the end of their first sign-in", async () => {
		h.override({ approval: "auto" });
		try {
			const user = h.mock.addUser({ username: "auto@example.com", groups: [] });
			const { jar } = await h.signIn("auto@example.com");
			expect((await h.get("/api/me", jar)).status).toBe(200);
			expect(user.groups).toEqual(["App Users"]);
			const rows =
				await h.sql`select status, decided_by from access_requests where sub = ${user.uid}`;
			expect(rows).toEqual([{ status: "approved", decided_by: "auto" }]);
			expect(await h.registry.metrics()).toMatch(
				/^app_sign_ins_total\{outcome="member"\} [1-9]/m,
			);
		} finally {
			h.override({});
		}
	});

	test("approval auto: a request an admin already decided is not approved again", async () => {
		h.override({ approval: "auto" });
		try {
			const user = h.mock.addUser({
				username: "removed@example.com",
				groups: [],
			});
			await h.sql`insert into access_requests (sub, username, status, decided_by)
				values (${user.uid}, ${user.username}, 'approved', 'boss@example.com')`;
			const { jar } = await h.signIn("removed@example.com");
			expect((await h.get("/api/me", jar)).status).toBe(403);
			expect(user.groups).toEqual([]);
		} finally {
			h.override({});
		}
	});

	test("approval auto: when the provider refuses the change, the request stays pending", async () => {
		h.override({ approval: "auto" });
		try {
			const user = h.mock.addUser({
				username: "outage-auto@example.com",
				groups: [],
			});
			h.mock.apiFailure = 500;
			const { jar } = await h.signIn("outage-auto@example.com");
			h.mock.apiFailure = null;
			expect((await h.get("/api/me", jar)).status).toBe(403);
			const rows =
				await h.sql`select status from access_requests where sub = ${user.uid}`;
			expect(rows).toEqual([{ status: "pending" }]);
		} finally {
			h.mock.apiFailure = null;
			h.override({});
		}
	});

	test("in invite mode a stranger is refused and files no request (signup.invite-refuses-strangers)", async () => {
		h.override({ signup: "invite" });
		try {
			const user = h.mock.addUser({
				username: "stranger-invite@example.com",
				groups: ["Some Other App Users"],
			});
			h.mock.apiCalls.length = 0;
			const { jar } = await h.signIn("stranger-invite@example.com");
			const me = await h.get("/api/me", jar);
			expect(me.status).toBe(403);
			expect((await me.json()).error.code).toBe("access_pending");
			const rows =
				await h.sql`select 1 from access_requests where sub = ${user.uid}`;
			expect(rows).toHaveLength(0);
			const status = await h.appAuth.accessStatus(
				new Request(`${h.origin}/`, { headers: { cookie: jar.header() } }),
			);
			expect(status).toMatchObject({
				signedIn: true,
				member: false,
				requestedAt: null,
				signup: "invite",
			});
			// No approval reaches the provider either: nothing was asked for.
			expect(h.mock.apiCalls.some((c) => c.path.endsWith("/add_user/"))).toBe(
				false,
			);
		} finally {
			h.override({});
		}
	});

	test("in invite mode a person the owner put in a group signs in as a member", async () => {
		h.override({ signup: "invite" });
		try {
			h.mock.addUser({
				username: "invited@example.com",
				groups: ["App Users"],
			});
			const { jar } = await h.signIn("invited@example.com");
			expect((await h.get("/api/me", jar)).status).toBe(200);
		} finally {
			h.override({});
		}
	});

	test("GroupNames.members: a person in an admitted group is a member, not an admin", async () => {
		h.override({
			groups: {
				users: "App Users",
				admins: "App Admins",
				agents: "App Agents",
				members: ["Family"],
			},
		});
		try {
			h.mock.addUser({ username: "cousin@example.com", groups: ["Family"] });
			const { jar } = await h.signIn("cousin@example.com");
			const me = await h.get("/api/me", jar);
			expect(me.status).toBe(200);
			expect(await me.json()).toMatchObject({ member: true, admin: false });
		} finally {
			h.override({});
		}
	});

	test("a removed member loses access at the first re-check after 15 minutes, from their own refreshed token (outcome.removal-15min)", async () => {
		expect(DEFAULTS.membershipMaxAgeMs).toBe(15 * 60 * 1000);
		const user = h.mock.addUser({
			username: "leaver@example.com",
			groups: ["App Users"],
		});
		const { jar } = await h.signIn("leaver@example.com");
		expect((await h.get("/api/me", jar)).status).toBe(200);
		user.groups = [];
		// Inside the window the last answer stands, and nobody is asked.
		h.mock.tokenRequests.length = 0;
		await h.sql`update member_checks set checked_at = now() - interval '14 minutes' where sub = ${user.uid}`;
		expect((await h.get("/api/me", jar)).status).toBe(200);
		expect(h.mock.tokenRequests).toHaveLength(0);
		// Past it, the refresh succeeds (Authentik runs no binding on a
		// refresh), but the new id_token's groups no longer name the app's.
		await h.sql`update member_checks set checked_at = now() - interval '16 minutes' where sub = ${user.uid}`;
		h.mock.apiCalls.length = 0;
		expect((await h.get("/api/me", jar)).status).toBe(403);
		expect(h.mock.tokenRequests).toEqual([
			{ grantType: "refresh_token", scope: "", clientSecret: true },
		]);
		expect(h.mock.apiCalls).toEqual([]);
		expect(await h.registry.metrics()).toMatch(
			/^app_membership_checks_total\{outcome="removed"\} [1-9]/m,
		);
	});

	test("a shorter membershipMaxAgeMs re-checks sooner", async () => {
		const user = h.mock.addUser({
			username: "short@example.com",
			groups: ["App Users"],
		});
		const { jar } = await h.signIn("short@example.com");
		user.groups = [];
		h.override({ membershipMaxAgeMs: 1 });
		try {
			await Bun.sleep(5);
			expect((await h.get("/api/me", jar)).status).toBe(403);
		} finally {
			h.override({});
		}
	});

	test("when the provider cannot answer, the last answer stands", async () => {
		const user = h.mock.addUser({
			username: "steady@example.com",
			groups: ["App Users"],
		});
		const { jar } = await h.signIn("steady@example.com");
		await h.sql`update member_checks set checked_at = now() - interval '16 minutes' where sub = ${user.uid}`;
		h.mock.tokenFailure = 503;
		try {
			expect((await h.get("/api/me", jar)).status).toBe(200);
		} finally {
			h.mock.tokenFailure = null;
		}
	});
});

describe.skipIf(!adminUrl)("CSRF origin check", () => {
	let jar: CookieJar;
	beforeAll(async () => {
		h.mock.addUser({ username: "csrf@example.com", groups: ["App Users"] });
		jar = (await h.signIn("csrf@example.com")).jar;
	});

	const post = (headers: Record<string, string>) =>
		fetch(`${h.origin}/api/write`, {
			method: "POST",
			headers: {
				cookie: jar.header(),
				"content-type": "application/json",
				...headers,
			},
			body: "{}",
		});

	test("a cookie POST from another origin is refused with the envelope", async () => {
		const res = await post({ origin: "https://pages.example.test" });
		expect(res.status).toBe(403);
		expect((await res.json()).error.code).toBe("forbidden");
	});

	test("Sec-Fetch-Site other than same-origin, or no header at all, is refused", async () => {
		expect((await post({ "sec-fetch-site": "same-site" })).status).toBe(403);
		expect((await post({})).status).toBe(403);
	});

	test("the public origin passes", async () => {
		expect((await post({ origin: h.origin })).status).toBe(200);
	});

	test("the stream path is covered, and rejections are counted", async () => {
		expect(
			(await h.get("/api/events", jar, { "sec-fetch-site": "cross-site" }))
				.status,
		).toBe(403);
		expect(await h.registry.metrics()).toMatch(
			/^app_csrf_rejections_total [1-9]/m,
		);
	});
});

describe.skipIf(!adminUrl)("API bearer tokens", () => {
	const bearer = (token: string, extra: Record<string, string> = {}) =>
		fetch(`${h.origin}/api/me`, {
			headers: { authorization: `Bearer ${token}`, ...extra },
		});

	test("a valid JWT is accepted, for any of the app's client IDs", async () => {
		const user = h.mock.addUser({
			username: "cli@example.com",
			groups: ["App Users"],
		});
		const claims = {
			sub: user.uid,
			preferred_username: user.username,
			groups: user.groups,
		};
		const web = await bearer(await h.mock.mintAccessToken(claims));
		expect(web.status).toBe(200);
		expect(await web.json()).toMatchObject({
			username: "cli@example.com",
			via: "token",
		});
		expect(
			(
				await bearer(
					await h.mock.mintAccessToken(claims, { audience: "app-cli" }),
				)
			).status,
		).toBe(200);
	});

	test("a service account in the agents group is a member", async () => {
		const agent = h.mock.addUser({
			username: "ha-agent",
			groups: ["App Agents"],
		});
		const token = await h.mock.mintAccessToken({
			sub: agent.uid,
			preferred_username: agent.username,
			groups: agent.groups,
		});
		expect((await bearer(token)).status).toBe(200);
	});

	test("with no agents group configured, an agent is not a member", async () => {
		h.override({
			groups: { users: "App Users", admins: "App Admins", agents: null },
		});
		try {
			const agent = h.mock.addUser({
				username: "orphan-agent",
				groups: ["App Agents"],
			});
			const token = await h.mock.mintAccessToken({
				sub: agent.uid,
				preferred_username: agent.username,
				groups: agent.groups,
			});
			expect((await bearer(token)).status).toBe(403);
		} finally {
			h.override({});
		}
	});

	test.each([
		[
			"another client's audience (bearer.audience-bound)",
			{ audience: "grafana" },
		],
		["an expired token", { expiresIn: Math.floor(Date.now() / 1000) - 60 }],
		["HS256 instead of RS256", { alg: "HS256" }],
	] as const)("refuses %s", async (_name, options) => {
		const user = h.mock.addUser({
			username: `bad-${crypto.randomUUID()}`,
			groups: ["App Users"],
		});
		const token = await h.mock.mintAccessToken(
			{ sub: user.uid, preferred_username: user.username, groups: user.groups },
			options,
		);
		const res = await bearer(token);
		expect(res.status).toBe(401);
		expect((await res.json()).error.code).toBe("unauthorized");
	});

	test("a token whose groups name none of the app's groups gets 403 (bearer.non-member-refused)", async () => {
		const stranger = h.mock.addUser({
			username: "token-stranger",
			groups: ["Other App Users"],
		});
		const res = await bearer(
			await h.mock.mintAccessToken({
				sub: stranger.uid,
				preferred_username: stranger.username,
				groups: stranger.groups,
			}),
		);
		expect(res.status).toBe(403);
		expect((await res.json()).error.code).toBe("access_pending");
		// No `groups` claim names no group either.
		const bare = await bearer(
			await h.mock.mintAccessToken({
				sub: stranger.uid,
				preferred_username: stranger.username,
			}),
		);
		expect(bare.status).toBe(403);
	});

	test("the token's groups decide, not an earlier answer stored for that person (bearer.non-member-refused)", async () => {
		const former = h.mock.addUser({ username: "former", groups: [] });
		await h.sql`insert into member_checks (sub, username, member, admin, source, checked_at)
			values (${former.uid}, 'former', true, true, 'id_token', now())`;
		const res = await bearer(
			await h.mock.mintAccessToken({
				sub: former.uid,
				preferred_username: former.username,
				groups: [],
			}),
		);
		expect(res.status).toBe(403);
	});

	test("a bad bearer token does not fall back to the session cookie", async () => {
		h.mock.addUser({ username: "both@example.com", groups: ["App Users"] });
		const { jar } = await h.signIn("both@example.com");
		expect((await bearer("not-a-jwt", { cookie: jar.header() })).status).toBe(
			401,
		);
	});

	test("verifications are counted under the configured prefix", async () => {
		const text = await h.registry.metrics();
		expect(text).toMatch(
			/^app_api_token_verifications_total\{outcome="ok"\} [1-9]/m,
		);
		expect(text).toMatch(
			/^app_api_token_verifications_total\{outcome="bad_aud"\} [1-9]/m,
		);
	});
});

describe.skipIf(!adminUrl)("without sign-in configured", () => {
	test("start is 503, the auth handler 404, and the dev user stands in", async () => {
		h.override({ oidc: null, devUser: "dev" });
		try {
			const start = await h.get("/api/auth/start?return=%2F", null);
			expect(start.status).toBe(503);
			expect((await start.json()).error.code).toBe("auth_unavailable");
			expect((await h.get("/api/auth/get-session", null)).status).toBe(404);
			expect(h.appAuth.signInRedirect("/")).toBeNull();
			const me = await h.get("/api/me", null);
			expect(await me.json()).toEqual({
				team: "team-of-dev",
				sub: null,
				username: "dev",
				via: "dev",
				member: true,
				admin: true,
			});
		} finally {
			h.override({});
		}
	});

	test("with sign-in configured, devUser is ignored: an anonymous caller stays anonymous", async () => {
		h.override({ devUser: "dev" });
		try {
			expect(await h.appAuth.resolveUser(new Request(`${h.origin}/x`))).toBe(
				null,
			);
			expect((await h.get("/api/me", null)).status).toBe(401);
		} finally {
			h.override({});
		}
	});

	test("the start URL and redirect follow basePath", () => {
		expect(h.appAuth.startUrl("/x", true)).toBe(
			"/api/auth/start?return=%2Fx&login=1",
		);
		h.override({ basePath: "/auth" });
		try {
			expect(h.appAuth.startUrl("//evil", false)).toBe(
				"/auth/start?return=%2F",
			);
			expect(h.appAuth.signInRedirect("/x")?.headers.get("location")).toBe(
				"/auth/start?return=%2Fx",
			);
		} finally {
			h.override({});
		}
	});
});

describe.skipIf(!adminUrl)("a public client (no clientSecret)", () => {
	let pub: Harness<Record<never, never>>;
	beforeAll(async () => {
		pub = await startHarness(
			{},
			{ clientId: "app-public", publicClient: true },
		);
	}, 30_000);
	afterAll(async () => {
		await pub?.stop();
	});

	test("signs in with PKCE and no secret, and re-checks membership by refreshing with no secret", async () => {
		const user = pub.mock.addUser({
			username: "public@example.com",
			groups: ["App Users"],
		});
		const { jar, hops } = await pub.signIn("public@example.com");
		const authorize = new URL(hops[1]?.url ?? "");
		expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
		expect(pub.mock.tokenRequests).toEqual([
			{ grantType: "authorization_code", scope: "", clientSecret: false },
		]);
		expect((await pub.get("/api/me", jar)).status).toBe(200);
		user.groups = [];
		await pub.sql`update member_checks set checked_at = now() - interval '16 minutes' where sub = ${user.uid}`;
		expect((await pub.get("/api/me", jar)).status).toBe(403);
		expect(pub.mock.tokenRequests.at(-1)).toEqual({
			grantType: "refresh_token",
			scope: "",
			clientSecret: false,
		});
	});
});

describe.skipIf(!adminUrl)("bearer and re-check verifiers stay apart", () => {
	// apiTokenAudiences is the client_id alone (the default), the same
	// audience the refreshed id_token carries.
	let iso: Harness<Record<never, never>>;
	beforeAll(async () => {
		iso = await startHarness(
			{ apiTokenAudiences: ["app-iso"] },
			{ clientId: "app-iso" },
		);
	}, 30_000);
	afterAll(async () => {
		await iso?.stop();
	});

	const bearerCounts = async () => {
		const text = await iso.registry.metrics();
		const found: Record<string, number> = {};
		for (const [, outcome, value] of text.matchAll(
			/^app_api_token_verifications_total\{outcome="([^"]+)"\} (\d+)/gm,
		))
			found[outcome as string] = Number(value);
		return found;
	};

	test("a re-check before the first bearer call does not take over its counter, and a refresh check is never counted as a bearer outcome (bearer.audience-bound)", async () => {
		const user = iso.mock.addUser({
			username: "both-ways@example.com",
			groups: ["App Users"],
		});
		const { jar } = await iso.signIn("both-ways@example.com");
		const stale = () =>
			iso.sql`update member_checks set checked_at = now() - interval '16 minutes' where sub = ${user.uid}`;
		await stale();
		expect((await iso.get("/api/me", jar)).status).toBe(200);
		expect(await bearerCounts()).toEqual({});

		const token = await iso.mock.mintAccessToken({
			sub: user.uid,
			preferred_username: user.username,
			groups: user.groups,
		});
		const res = await fetch(`${iso.origin}/api/me`, {
			headers: { authorization: `Bearer ${token}` },
		});
		expect(res.status).toBe(200);
		expect(await bearerCounts()).toEqual({ ok: 1 });

		await stale();
		iso.mock.refreshIdTokenFault = "unverifiable";
		try {
			expect((await iso.get("/api/me", jar)).status).toBe(200);
		} finally {
			iso.mock.refreshIdTokenFault = null;
		}
		await stale();
		expect((await iso.get("/api/me", jar)).status).toBe(200);
		expect(await bearerCounts()).toEqual({ ok: 1 });
	});
});
