/** The configuration an app passes to createAppAuth, and the types it gets back. */
import type { Logger } from "@viktorbarzin/log";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { Registry } from "prom-client";

/** Any Drizzle Postgres database whose schema includes the tables in @viktorbarzin/auth/schema. */
export type AuthDb = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;

export interface AuthUser {
	/** OIDC `sub`; null only for the dev user. */
	sub: string | null;
	/** `preferred_username`; in cloud mode the edge's username, else the email. */
	username: string;
	/** The verified email; set in cloud mode only. */
	email?: string;
	via: "session" | "token" | "dev" | "cloud";
	/** In the users, admins or agents group, as of the last check. */
	member: boolean;
	/** In the admins group. */
	admin: boolean;
}

/** How a person who is not a member yet gets in. */
export type SignupMode = "request" | "open" | "invite";

export interface AccessStatus {
	signedIn: boolean;
	username: string | null;
	member: boolean;
	admin: boolean;
	/** Set while an access request is waiting. */
	requestedAt: string | null;
	/** The app's sign-up mode, so a page can tell a non-member what to do. */
	signup: SignupMode;
}

export interface PendingRequestView {
	sub: string;
	username: string;
	email: string | null;
	name: string | null;
	requestedAt: string;
}

export interface GroupNames {
	users: string;
	admins: string;
	agents?: string | null;
	/**
	 * More groups whose people are members, never admins: other groups the
	 * app admits (Cloud passes the ones in effect as AUTH_MEMBER_GROUPS).
	 */
	members?: readonly string[];
}

/**
 * The provider's admin API, for request mode's approvals only. Membership is
 * re-checked from each person's own refreshed tokens, so no token here may
 * read the directory.
 */
export interface AuthentikSettings {
	/** The provider's base URL; `/api/v3` is appended. Null: approvals fail. */
	apiUrl: string | null;
	/**
	 * A token that may add users to the users group and see the people who
	 * asked (request mode). Null in invite and open mode.
	 */
	approverToken: string | null;
	/** The users group's pk; looked up by name with the approver token when null. */
	usersGroupPk: string | null;
	timeoutMs?: number;
}

export interface OidcClientSettings {
	/** The provider's `.well-known/openid-configuration` URL. */
	discoveryUrl: string;
	clientId: string;
	/**
	 * A confidential client's secret. Absent or null: a public client, which
	 * proves itself with PKCE alone (Cloud's per-App clients).
	 */
	clientSecret?: string | null;
}

export interface AppAuthConfig<TExtra extends object = Record<never, never>> {
	/** Shown by Better Auth, e.g. "Starter". */
	appName: string;
	/** DNS-label slug: cookie prefix, logger prefix and placeholder emails derive from it. */
	appSlug: string;
	db: () => AuthDb;
	/**
	 * Exact origins. A request on one of them signs in there (Better Auth's
	 * baseURL, so the OAuth redirect_uri); any other host gets [0]. Also the
	 * CSRF allow-list.
	 */
	publicOrigins: string[];
	/** Signs session cookies and OAuth state. */
	betterAuthSecret: string | null;
	/** Null turns browser sign-in off (dev and tests on devUser). */
	oidc: OidcClientSettings | null;
	providerId?: string;
	basePath?: string;
	scopes?: string[];
	/** Absolute session lifetime from sign-in; used while `sessionIdleSeconds` is unset. */
	sessionMaxAgeSeconds?: number;
	/**
	 * Opt in to idle sessions: a session ends this many seconds after its last
	 * renewal instead of `sessionMaxAgeSeconds` after sign-in. A use renews it
	 * (database row and cookie) at most once a day, so it ends between one day
	 * less than this and this long after the last use. Use several days or
	 * more. The renewed cookie reaches the browser only on responses that pass
	 * through `withSessionCookies`. Unset: the absolute cap.
	 */
	sessionIdleSeconds?: number;
	cookiePrefix?: string;
	/** The header the ingress sets to the client address (Traefik's real-ip plugin). */
	clientIpHeader?: string;
	/** Client IDs accepted as `aud` on bearer tokens. Defaults to [oidc.clientId]. */
	apiTokenAudiences?: string[];
	authentik: AuthentikSettings;
	groups: GroupNames;
	/** The provider's anonymous auto-login identity. */
	guestUsername?: string;
	membershipMaxAgeMs?: number;
	adminRecheckMaxAgeMs?: number;
	/**
	 * "request": a non-member gets an access_requests row. "open": the
	 * provider adds people to the group. "invite": only people an owner put in
	 * the groups get in; a non-member is told to ask the owner and files no
	 * request.
	 */
	signup: SignupMode;
	/**
	 * Who approves an access request in request mode. "admin" (the default):
	 * an admin, through `approveRequest`. "auto": the sign-in that files it
	 * approves it at once with the approver token, so a person is a member at
	 * the end of their first sign-in; it is recorded as decided by "auto". A
	 * request an admin already decided is left alone, and a provider that
	 * refuses the change leaves the request pending.
	 */
	approval?: "admin" | "auto";
	/**
	 * A stand-in user (member and admin) for callers with no session or token,
	 * for local dev and tests. Ignored, with an ERROR log, whenever `oidc` is
	 * set. The app passes it only in development and test.
	 */
	devUser?: string | null;
	/** Extra per-user fields, looked up on every resolved request and once at sign-in. */
	enrich?: (
		db: AuthDb,
		who: { sub: string | null; username: string },
	) => Promise<TExtra>;
	/** GET paths that get the CSRF origin check (SSE streams). */
	streamPaths?: string[];
	metrics?: { registry?: Registry; prefix?: string };
	/** Logger names are `<loggerPrefix>.auth` etc. Defaults to appSlug. */
	loggerPrefix?: string;
	/** Overrides the loggers entirely (tests). */
	logger?: Logger;
}

export const DEFAULTS = {
	providerId: "authentik",
	basePath: "/api/auth",
	/** offline_access: the refresh token each membership re-check uses. */
	scopes: ["openid", "profile", "email", "offline_access"],
	/** ADR-0001: sessions have an absolute cap of 7 days. */
	sessionMaxAgeSeconds: 7 * 24 * 60 * 60,
	/** With sessionIdleSeconds: a session is renewed at most this often. */
	sessionRenewAfterSeconds: 24 * 60 * 60,
	clientIpHeader: "x-real-ip",
	guestUsername: "guest",
	/** ADR-0001: membership is re-asked after 15 minutes, from a refreshed token. */
	membershipMaxAgeMs: 15 * 60 * 1000,
	adminRecheckMaxAgeMs: 60 * 1000,
	streamPaths: ["/api/events"],
	metricsPrefix: "auth",
	authentikTimeoutMs: 5_000,
} as const;
