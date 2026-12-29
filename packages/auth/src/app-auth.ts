/**
 * App-side sign-in against Authentik (ADR-0001, Identity and access):
 * Better Auth's generic OAuth with PKCE and a verified id_token, sessions in
 * the app's database (Drizzle adapter), host-only `__Host-` cookies, exact
 * trustedOrigins, sessions capped at 7 days and never extended (or, with
 * `sessionIdleSeconds`, renewed on use and ended when idle). A confidential
 * client sends its secret; a public client (no secret) relies on PKCE alone.
 * Plus bearer tokens for non-browser clients, the 15-minute membership
 * re-check from the person's own refresh token (`offline_access`), request +
 * approve, invite mode, and the CSRF origin check.
 *
 * Sign-in goes through `<basePath>/start` and `<basePath>/finish`, not Better
 * Auth's own /sign-in/social over HTTP. Everything here takes a Request and
 * returns a Response or data; the app wires it into its framework's routes
 * and middleware.
 */
import { getLogger, type Logger } from "@viktorbarzin/log";
import {
	createDiscoveredVerifier,
	type DiscoveredVerifier,
	type VerifiedToken,
} from "@viktorbarzin/oidc-token";
import {
	ApiError,
	createErrorResponder,
	errorResponse,
} from "@viktorbarzin/runtime";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, getOAuthState } from "better-auth/api";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import {
	type GenericOAuthUserInfo,
	genericOAuth,
} from "better-auth/plugins/generic-oauth";
import { and, asc, eq } from "drizzle-orm";

import { AuthentikUnavailable, createAuthentikClient } from "./authentik.js";
import {
	type AccessStatus,
	type AppAuthConfig,
	type AuthDb,
	type AuthUser,
	DEFAULTS,
	type PendingRequestView,
} from "./config.js";
import { isSameOriginRequest } from "./csrf.js";
import {
	claimedGroups,
	createMembershipChecker,
	fileAccessRequest,
	getAccessRequest,
	type Membership,
	type MembershipOptions,
	membershipFromGroups,
	type RefreshTokens,
	readMemberCheck,
	recordClaimedGroups,
	saveMemberCheck,
} from "./membership.js";
import { type AuthMetrics, authMetrics } from "./metrics.js";
import {
	createIdTokenVerifier,
	createTokenRefresher,
	type TokenRefresher,
} from "./refresh.js";
import {
	LOGIN_PARAM,
	pathWithReturn,
	safeReturnPath,
	signInPaths,
} from "./return-path.js";
import { accessRequests, authAccount, betterAuthModels } from "./schema.js";

/** Better Auth endpoints an app does not use; refused over HTTP (404). */
export const DISABLED_PATHS: readonly string[] = [
	"/sign-in/social",
	"/sign-in/oauth2",
	"/sign-in/email",
	"/sign-up/email",
	"/update-user",
	"/delete-user",
	"/change-email",
	"/change-password",
	"/set-password",
	"/request-password-reset",
	"/reset-password",
	"/link-social",
	"/unlink-account",
	"/list-accounts",
	"/account-info",
	"/get-access-token",
	"/refresh-token",
	"/update-session",
];

/** How often a missing provider (discovery failed at init) may trigger a rebuild. */
const REBUILD_INTERVAL_MS = 10_000;

/** The config with every default filled in. */
function resolve<TExtra extends object>(config: AppAuthConfig<TExtra>) {
	const publicOrigins = config.publicOrigins.map(
		(origin) => new URL(origin).origin,
	);
	return {
		...config,
		publicOrigins,
		providerId: config.providerId ?? DEFAULTS.providerId,
		basePath: config.basePath ?? DEFAULTS.basePath,
		scopes: config.scopes ?? [...DEFAULTS.scopes],
		sessionMaxAgeSeconds:
			config.sessionMaxAgeSeconds ?? DEFAULTS.sessionMaxAgeSeconds,
		sessionIdleSeconds: config.sessionIdleSeconds ?? null,
		cookiePrefix: config.cookiePrefix ?? `__Host-${config.appSlug}`,
		clientIpHeader: config.clientIpHeader ?? DEFAULTS.clientIpHeader,
		apiTokenAudiences:
			config.apiTokenAudiences ?? (config.oidc ? [config.oidc.clientId] : []),
		guestUsername: config.guestUsername ?? DEFAULTS.guestUsername,
		membershipMaxAgeMs:
			config.membershipMaxAgeMs ?? DEFAULTS.membershipMaxAgeMs,
		adminRecheckMaxAgeMs:
			config.adminRecheckMaxAgeMs ?? DEFAULTS.adminRecheckMaxAgeMs,
		// The dev user stands in only while sign-in is off. With OIDC configured,
		// a stray DEV_USER would otherwise make every anonymous caller an admin.
		devUser: config.oidc ? null : (config.devUser ?? null),
		streamPaths: config.streamPaths ?? [...DEFAULTS.streamPaths],
		loggerPrefix: config.loggerPrefix ?? config.appSlug,
	};
}
type Resolved<TExtra extends object> = ReturnType<typeof resolve<TExtra>>;

/**
 * The public origin a request came in on: the entry of publicOrigins whose
 * host is the request's, else publicOrigins[0]. Better Auth builds the OAuth
 * redirect_uri from its baseURL, so a visitor on a second origin (a custom
 * domain) is sent back to the host that holds their state cookie.
 */
function originOf(request: Request | undefined, publicOrigins: string[]) {
	if (request) {
		const host = new URL(request.url).host;
		const found = publicOrigins.find((o) => new URL(o).host === host);
		if (found) return found;
	}
	return publicOrigins[0];
}

function buildBetterAuth<TExtra extends object>(
	cfg: Resolved<TExtra>,
	baseURL: string,
	oidc: NonNullable<AppAuthConfig["oidc"]>,
	secret: string,
	onVerifiedProfile: (profile: GenericOAuthUserInfo) => Promise<{
		name: string;
		email: string;
		emailVerified: boolean;
		image: undefined;
	}>,
) {
	return betterAuth({
		appName: cfg.appName,
		baseURL,
		basePath: cfg.basePath,
		secret,
		trustedOrigins: cfg.publicOrigins,
		database: drizzleAdapter(cfg.db(), {
			provider: "pg",
			schema: betterAuthModels,
		}),
		user: { modelName: "auth_user" },
		session: {
			modelName: "auth_session",
			...(cfg.sessionIdleSeconds === null
				? {
						expiresIn: cfg.sessionMaxAgeSeconds,
						// An absolute cap: the expiry is never pushed out.
						disableSessionRefresh: true,
					}
				: {
						// Idle sessions: getSession pushes the expiry out (row and
						// cookie) once the last renewal is older than updateAge.
						expiresIn: cfg.sessionIdleSeconds,
						updateAge: DEFAULTS.sessionRenewAfterSeconds,
						disableSessionRefresh: false,
					}),
			cookieCache: { enabled: false },
		},
		account: {
			modelName: "auth_account",
			// Never link accounts by email: users are keyed on sub.
			accountLinking: { enabled: false },
			encryptOAuthTokens: true,
		},
		verification: { modelName: "auth_verification" },
		emailAndPassword: { enabled: false },
		disabledPaths: [...DISABLED_PATHS],
		telemetry: { enabled: false },
		advanced: {
			// The rate limiter (on in production) keys on the client IP. Behind a
			// CDN and Traefik, X-Forwarded-For carries several hops; the ingress's
			// real-ip plugin overwrites this header with the TCP peer's address,
			// so a client cannot spoof it.
			ipAddress: { ipAddressHeaders: [cfg.clientIpHeader] },
			// `__Host-` needs Secure, Path=/ and no Domain; Better Auth would add
			// its own `__Secure-` prefix with useSecureCookies.
			cookiePrefix: cfg.cookiePrefix,
			useSecureCookies: false,
			defaultCookieAttributes: {
				secure: true,
				sameSite: "lax",
				path: "/",
				httpOnly: true,
			},
		},
		plugins: [
			genericOAuth({
				config: [
					{
						providerId: cfg.providerId,
						name: cfg.providerId,
						discoveryUrl: oidc.discoveryUrl,
						requireIdTokenVerification: true,
						clientId: oidc.clientId,
						// No secret: a public client, authenticated by PKCE alone.
						...(oidc.clientSecret ? { clientSecret: oidc.clientSecret } : {}),
						// offline_access (in the defaults): the refresh token the
						// membership re-check uses, stored encrypted on the account.
						scopes: cfg.scopes,
						pkce: true,
						disableProviderLogout: true,
						overrideUserInfo: true,
						mapProfileToUser: onVerifiedProfile,
					},
				],
			}),
		],
	});
}

export type BetterAuthInstance = ReturnType<typeof buildBetterAuth>;

export interface AppAuth<TExtra extends object> {
	/**
	 * The Better Auth instance for the public origin `request` came in on
	 * (publicOrigins[0] without one, or for a host not listed), or null when
	 * sign-in is not configured.
	 */
	getAuth(request?: Request): BetterAuthInstance | null;
	/** GET <basePath>/start?return=<path>[&login=1]: redirect to the provider. 503 auth_unavailable when it cannot. */
	startSignIn(request: Request): Promise<Response>;
	/** GET <basePath>/finish?return=<path>: Better Auth set the session cookie; go back. */
	finishSignIn(request: Request): Response;
	/** Everything else under <basePath>: callback, sign-out, get-session, error page. */
	handleAuthRequest(request: Request): Promise<Response>;
	/** A redirect into sign-in that comes back to `returnTo`; null when sign-in is off. */
	signInRedirect(returnTo: string): Response | null;
	startUrl(returnTo: string, forceLogin: boolean): string;
	/** A link that signs the browser in and comes back to `returnTo` (a same-origin path). */
	signInUrl(returnTo: string): string;
	/** A link that signs the browser out and lands on `returnTo`; null when sign-out is not a link (Better Auth's is a POST to <basePath>/sign-out). */
	signOutUrl(returnTo: string): string | null;
	/** The caller, or null. A refused bearer token is null even with a cookie. Membership is not enforced. */
	resolveUser(request: Request): Promise<(AuthUser & TExtra) | null>;
	/** The caller, or ApiError 401 unauthorized / 403 access_pending. */
	requireUser(request: Request): Promise<AuthUser & TExtra>;
	/** Resolve the caller, run `fn`, map errors to the envelope. */
	handleApi(
		request: Request,
		fn: (user: AuthUser & TExtra) => Promise<Response>,
		toError?: (err: unknown, request: Request) => Response,
	): Promise<Response>;
	accessStatus(
		request: Request,
		opts?: { recheck?: boolean },
	): Promise<AccessStatus>;
	/** Throws ApiError 403 unless the user is an admin right now (re-checked within adminRecheckMaxAgeMs). */
	requireAdmin(user: AuthUser): Promise<void>;
	listPendingRequests(admin: AuthUser): Promise<PendingRequestView[]>;
	/** 404 not_found / 409 conflict / 502 authentik_unavailable. */
	approveRequest(admin: AuthUser, sub: string): Promise<void>;
	/**
	 * The subject's membership, re-checked from their stored web refresh
	 * token once the saved answer is older than `membershipMaxAgeMs`. Not a
	 * member when it cannot be re-checked (no refresh token stored, or the
	 * provider refused it): a caller that must tell that apart uses
	 * `currentMembershipOrNull`.
	 */
	currentMembership(
		sub: string,
		username: string,
		opts?: MembershipOptions,
	): Promise<Membership>;
	/**
	 * As `currentMembership`, but null when the saved answer is stale and
	 * cannot be re-checked: no web refresh token is stored for `sub`, or the
	 * provider refused it. The person must sign in on the web again; that is
	 * not a removal.
	 */
	currentMembershipOrNull(
		sub: string,
		username: string,
		opts?: MembershipOptions,
	): Promise<Membership | null>;
	/** The 403 envelope for a refused cross-origin request, or null to let it through. */
	csrfRejection(request: Request): Response | null;
	/**
	 * `response` with the session cookies that resolving `request` produced:
	 * a renewed cookie under `sessionIdleSeconds`, or one that clears an
	 * expired session. Call it from request middleware on every response;
	 * handleApi already does. A cookie the response sets itself wins.
	 */
	withSessionCookies(request: Request, response: Response): Response;
}

function redirect(location: string, extra?: HeadersInit): Response {
	const headers = new Headers(extra);
	headers.set("location", location);
	headers.set("cache-control", "no-store");
	return new Response(null, { status: 302, headers });
}

/** Copy every Set-Cookie from Better Auth's headers onto a response. */
function withCookies(response: Response, from: Headers): Response {
	for (const cookie of from.getSetCookie())
		response.headers.append("set-cookie", cookie);
	return response;
}

/** Set-Cookie headers waiting for `request`'s response, keyed by cookie name. */
const pendingCookies = new WeakMap<Request, Map<string, string>>();

function cookieName(setCookie: string): string {
	return setCookie.slice(0, setCookie.indexOf("=")).trim();
}

function rememberCookies(request: Request, from: Headers): void {
	const cookies = from.getSetCookie();
	if (cookies.length === 0) return;
	const pending = pendingCookies.get(request) ?? new Map<string, string>();
	for (const cookie of cookies) pending.set(cookieName(cookie), cookie);
	pendingCookies.set(request, pending);
}

function withSessionCookies(request: Request, response: Response): Response {
	const pending = pendingCookies.get(request);
	if (!pending) return response;
	pendingCookies.delete(request);
	const own = new Set(response.headers.getSetCookie().map(cookieName));
	const cookies = [...pending]
		.filter(([name]) => !own.has(name))
		.map(([, cookie]) => cookie);
	try {
		for (const cookie of cookies) response.headers.append("set-cookie", cookie);
		return response;
	} catch {
		// A Response from fetch or Response.redirect has immutable headers.
		const copy = new Response(response.body, response);
		for (const cookie of cookies) copy.headers.append("set-cookie", cookie);
		return copy;
	}
}

function authKey<TExtra extends object>(cfg: Resolved<TExtra>): string {
	return JSON.stringify([
		cfg.appName,
		cfg.publicOrigins,
		cfg.betterAuthSecret,
		cfg.oidc,
		cfg.providerId,
		cfg.basePath,
		cfg.scopes,
		cfg.sessionMaxAgeSeconds,
		cfg.sessionIdleSeconds,
		cfg.cookiePrefix,
		cfg.clientIpHeader,
	]);
}

/**
 * The app's identity layer. `config` is re-read on every call (cheap; the app
 * builds it from the environment); the Better Auth instance is rebuilt only
 * when its settings change.
 */
export function createAppAuth<TExtra extends object = Record<never, never>>(
	config: () => AppAuthConfig<TExtra>,
): AppAuth<TExtra> {
	const current = () => resolve(config());
	let devUserIgnoredLogged = false;
	const loggers = new Map<string, Logger>();
	const logger = (part: string): Logger => {
		const cfg = config();
		if (cfg.logger) return cfg.logger;
		const name = `${cfg.loggerPrefix ?? cfg.appSlug}.${part}`;
		let found = loggers.get(name);
		if (!found) {
			found = getLogger(name);
			loggers.set(name, found);
		}
		return found;
	};
	const metrics = (): AuthMetrics => {
		const m = config().metrics;
		return authMetrics({
			...(m?.registry ? { registry: m.registry } : {}),
			prefix: m?.prefix ?? DEFAULTS.metricsPrefix,
		});
	};
	const authentik = () => {
		const cfg = config();
		return createAuthentikClient({
			...cfg.authentik,
			usersGroup: cfg.groups.users,
			logger: logger("authentik"),
		});
	};
	let refresher: { key: string; refresher: TokenRefresher } | null = null;

	/** The refresher and Better Auth's token cipher; null while sign-in is off. */
	async function refreshTokens(): Promise<RefreshTokens | null> {
		const cfg = current();
		const auth = getAuth();
		if (!auth || !cfg.oidc) return null;
		const oidc = cfg.oidc;
		const key = JSON.stringify([oidc, cfg.authentik.timeoutMs]);
		if (refresher?.key !== key) {
			const timeoutMs = cfg.authentik.timeoutMs ?? DEFAULTS.authentikTimeoutMs;
			refresher = {
				key,
				refresher: createTokenRefresher({
					discoveryUrl: oidc.discoveryUrl,
					clientId: oidc.clientId,
					clientSecret: oidc.clientSecret ?? null,
					// Not the bearer verifier: see createIdTokenVerifier.
					verifyIdToken: createIdTokenVerifier({
						discoveryUrl: oidc.discoveryUrl,
						clientId: oidc.clientId,
						timeoutMs,
					}),
					timeoutMs,
				}),
			};
		}
		const { secretConfig } = await auth.$context;
		return {
			refresher: refresher.refresher,
			providerId: cfg.providerId,
			open: (sealed) => symmetricDecrypt({ key: secretConfig, data: sealed }),
			seal: (token) => symmetricEncrypt({ key: secretConfig, data: token }),
		};
	}

	const membership = createMembershipChecker({
		tokens: refreshTokens,
		groups: () => config().groups,
		defaultMaxAgeMs: () => current().membershipMaxAgeMs,
		metrics,
		log: logger("membership"),
	});

	// One Better Auth instance per public origin, so each one's baseURL, and
	// so the redirect_uri, is the host the visitor signed in from.
	let instances: {
		key: string;
		byOrigin: Map<string, BetterAuthInstance>;
	} | null = null;
	let lastRebuild = 0;
	let verifier: { key: string; verifier: DiscoveredVerifier } | null = null;

	async function enrich(
		db: AuthDb,
		sub: string | null,
		username: string,
	): Promise<TExtra> {
		const hook = config().enrich;
		return hook ? hook(db, { sub, username }) : ({} as TExtra);
	}

	/** The anonymous guest came back: retry with prompt=login once, then stop on the error page. */
	async function redirectGuest(cfg: Resolved<TExtra>): Promise<never> {
		metrics().signIns.inc({ outcome: "guest" });
		const paths = signInPaths(cfg.basePath);
		const state = await getOAuthState().catch(() => null);
		const callback = new URL(
			state?.callbackURL ?? paths.finish,
			"http://app.invalid",
		);
		const returnTo = callback.searchParams.get("return") ?? "/";
		const retried = callback.searchParams.has(LOGIN_PARAM);
		const location = retried
			? `${paths.error}?error=guest_session`
			: pathWithReturn(paths.start, returnTo, true);
		logger("auth").info(
			"guest session at the identity provider; asking for a real login",
			{ retried },
		);
		throw new APIError("FOUND", undefined, { location });
	}

	/**
	 * Approves a pending access request: the approver token adds the person
	 * to the users group, the member check is saved, and the request is
	 * marked approved by `decidedBy`. Throws a 409 ApiError when the
	 * Authentik account is gone, and AuthentikUnavailable when Authentik
	 * refuses the change.
	 */
	async function grantRequest(
		db: AuthDb,
		request: { sub: string; username: string },
		decidedBy: string,
	): Promise<void> {
		const cfg = current();
		const client = authentik();
		const user = await client.findUser(request.sub, request.username);
		if (!user || !user.isActive)
			throw new ApiError(
				409,
				"conflict",
				"that Authentik account no longer exists",
			);
		await client.addToUsersGroup(user.pk);
		await saveMemberCheck(
			db,
			request.sub,
			request.username,
			{ member: true, admin: user.groups.includes(cfg.groups.admins) },
			"api",
		);
		await db
			.update(accessRequests)
			.set({ status: "approved", decidedBy, decidedAt: new Date() })
			.where(
				and(
					eq(accessRequests.sub, request.sub),
					eq(accessRequests.status, "pending"),
				),
			);
		logger("access").info("access request approved", {
			sub: request.sub,
			user: request.username,
			by: decidedBy,
		});
	}

	/**
	 * With approval "auto", approves the person's pending request at sign-in.
	 * A failure leaves the request pending for an admin and is logged, so the
	 * sign-in still completes. Returns whether the person is now a member.
	 */
	async function autoApprove(
		db: AuthDb,
		who: { sub: string; username: string },
	): Promise<boolean> {
		const request = await getAccessRequest(db, who.sub);
		if (!request || request.status !== "pending") return false;
		try {
			await grantRequest(db, request, "auto");
			return true;
		} catch (err) {
			logger("access").warning(
				"automatic approval failed; the request stays pending",
				{
					sub: who.sub,
					error: err instanceof Error ? err.message : String(err),
				},
			);
			return false;
		}
	}

	/**
	 * Runs on every sign-in, after Better Auth verified the id_token (issuer,
	 * audience, signature, nonce): records the membership answer the token
	 * carries and, for a non-member in request mode, an access request, which
	 * approval "auto" approves at once.
	 */
	async function onVerifiedProfile(profile: GenericOAuthUserInfo) {
		const cfg = current();
		const sub =
			typeof profile.sub === "string" ? profile.sub : String(profile.sub ?? "");
		const username =
			typeof profile.preferred_username === "string"
				? profile.preferred_username
				: "";
		if (!sub || !username) {
			throw new APIError("UNAUTHORIZED", {
				message: "the identity provider sent no sub or username",
			});
		}
		if (username === cfg.guestUsername) await redirectGuest(cfg);
		const email =
			typeof profile.email === "string" && profile.email !== ""
				? profile.email
				: null;
		const name =
			typeof profile.name === "string" && profile.name !== ""
				? profile.name
				: username;
		const db = cfg.db();
		await recordClaimedGroups(
			db,
			sub,
			username,
			profile.groups,
			"id_token",
			cfg.groups,
		);
		await enrich(db, sub, username);
		let member = (await membership.current(db, sub, username)).member;
		if (!member && cfg.signup === "request") {
			await fileAccessRequest(db, { sub, username, email, name });
			if (cfg.approval === "auto")
				member = await autoApprove(db, { sub, username });
		}
		metrics().signIns.inc({ outcome: member ? "member" : "pending" });
		logger("auth").info("signed in", { sub, user: username, member });
		return {
			name,
			// Better Auth needs an email; it is never used to authorize (users are keyed on sub).
			email: email ?? `${sub}@users.${cfg.appSlug}.invalid`,
			emailVerified: profile.email_verified === true,
			image: undefined,
		};
	}

	function getAuth(request?: Request): BetterAuthInstance | null {
		const cfg = current();
		if (!cfg.oidc || !cfg.betterAuthSecret) return null;
		const origin = originOf(request, cfg.publicOrigins);
		if (!origin)
			throw new Error("publicOrigins must be set when OIDC sign-in is enabled");
		const key = authKey(cfg);
		if (instances?.key !== key) instances = { key, byOrigin: new Map() };
		let auth = instances.byOrigin.get(origin);
		if (!auth) {
			auth = buildBetterAuth(
				cfg,
				origin,
				cfg.oidc,
				cfg.betterAuthSecret,
				onVerifiedProfile,
			);
			instances.byOrigin.set(origin, auth);
		}
		return auth;
	}

	/**
	 * The instance with the provider registered. Better Auth skips a provider
	 * whose discovery fetch failed at init; rebuild (at most every 10 s) so a
	 * provider blip at pod start does not disable sign-in until a restart.
	 */
	async function getAuthWithProvider(
		request: Request,
	): Promise<BetterAuthInstance | null> {
		const auth = getAuth(request);
		if (!auth) return null;
		const providerId = current().providerId;
		const registered = async (a: BetterAuthInstance) =>
			(await a.$context).socialProviders.some(
				(provider) => provider.id === providerId,
			);
		if (await registered(auth)) return auth;
		const now = Date.now();
		if (now - lastRebuild >= REBUILD_INTERVAL_MS) {
			lastRebuild = now;
			instances = null;
			const rebuilt = getAuth(request);
			if (rebuilt && (await registered(rebuilt))) return rebuilt;
		}
		logger("auth").warning(
			"the identity provider is not registered; discovery failed",
		);
		return null;
	}

	function tokenVerifier(): DiscoveredVerifier | null {
		const cfg = current();
		if (!cfg.oidc) return null;
		const key = JSON.stringify([cfg.oidc.discoveryUrl, cfg.apiTokenAudiences]);
		if (verifier?.key !== key) {
			verifier = {
				key,
				verifier: createDiscoveredVerifier({
					discoveryUrl: cfg.oidc.discoveryUrl,
					audiences: cfg.apiTokenAudiences,
					onOutcome: (outcome) => metrics().tokenVerifications.inc({ outcome }),
					logger: logger("tokens"),
				}),
			};
		}
		return verifier.verifier;
	}

	async function userFromToken(
		token: VerifiedToken,
	): Promise<(AuthUser & TExtra) | null> {
		const cfg = current();
		if (token.preferredUsername === cfg.guestUsername) return null;
		// The token's own `groups` decide until it expires (15 minutes at
		// Authentik): a token naming none of the app's groups, or carrying no
		// `groups` claim, is not a member's.
		const answer = membershipFromGroups(
			claimedGroups(token.groups),
			cfg.groups,
		);
		const extra = await enrich(cfg.db(), token.sub, token.preferredUsername);
		return {
			...extra,
			sub: token.sub,
			username: token.preferredUsername,
			via: "token",
			...answer,
		};
	}

	async function sessionUser(
		request: Request,
	): Promise<(AuthUser & TExtra) | null> {
		if (!request.headers.get("cookie")) return null;
		const auth = getAuth(request);
		if (!auth) return null;
		const cfg = current();
		const idle = cfg.sessionIdleSeconds !== null;
		const { headers, response: found } = await auth.api.getSession({
			headers: request.headers,
			query: { disableCookieCache: true, disableRefresh: !idle },
			returnHeaders: true,
		});
		// A renewal sends a fresh session cookie; an expired session, one that
		// clears it. Both reach the browser through withSessionCookies.
		if (idle) rememberCookies(request, headers);
		if (!found) return null;
		const db = cfg.db();
		const [account] = await db
			.select({ sub: authAccount.accountId })
			.from(authAccount)
			.where(
				and(
					eq(authAccount.userId, found.user.id),
					eq(authAccount.providerId, cfg.providerId),
				),
			)
			.limit(1);
		if (!account) return null;
		const sub = account.sub;
		// The username the verified id_token carried at the last sign-in.
		const username =
			(await readMemberCheck(db, sub))?.username ?? found.user.name;
		if (username === cfg.guestUsername) return null;
		const answer = await membership.check(db, sub, username);
		// Stale, with no refresh token to re-check it: sign in again, which
		// stores one (a session from before offline_access, or one whose
		// refresh token the provider refused).
		if (!answer) return null;
		const extra = await enrich(db, sub, username);
		return { ...extra, sub, username, via: "session", ...answer };
	}

	async function resolveUser(
		request: Request,
	): Promise<(AuthUser & TExtra) | null> {
		if (request.headers.has("authorization")) {
			const check = tokenVerifier();
			if (!check) {
				metrics().tokenVerifications.inc({ outcome: "not_configured" });
				return null;
			}
			const token = await check.verifyRequest(request);
			return token ? userFromToken(token) : null;
		}
		const fromSession = await sessionUser(request);
		if (fromSession) return fromSession;
		const cfg = current();
		if (!devUserIgnoredLogged && cfg.oidc && config().devUser) {
			devUserIgnoredLogged = true;
			logger("auth").error(
				"devUser is ignored because OIDC sign-in is configured",
			);
		}
		if (cfg.devUser) {
			const extra = await enrich(cfg.db(), null, cfg.devUser);
			return {
				...extra,
				sub: null,
				username: cfg.devUser,
				via: "dev",
				member: true,
				admin: true,
			};
		}
		return null;
	}

	async function requireUser(request: Request): Promise<AuthUser & TExtra> {
		const user = await resolveUser(request);
		if (!user) throw new ApiError(401, "unauthorized", "not signed in");
		if (!user.member)
			throw new ApiError(403, "access_pending", "waiting for approval");
		return user;
	}

	async function requireAdmin(user: AuthUser): Promise<void> {
		if (user.via === "dev") return;
		if (!user.sub) throw new ApiError(403, "forbidden", "admins only");
		// A bearer token's groups stand until it expires; there is no refresh
		// token behind it to ask again with.
		if (user.via === "token") {
			if (!user.admin) throw new ApiError(403, "forbidden", "admins only");
			return;
		}
		const cfg = current();
		// A fresh answer for an admin action; when the provider cannot say, the
		// last answer stands, as for every other check. No refresh token to ask
		// with, or a refused one: sign in again, as resolveUser would say.
		const answer = await membership.check(cfg.db(), user.sub, user.username, {
			maxAgeMs: cfg.adminRecheckMaxAgeMs,
		});
		if (!answer) throw new ApiError(401, "unauthorized", "sign in again");
		if (!answer.admin) throw new ApiError(403, "forbidden", "admins only");
	}

	return {
		getAuth,
		async startSignIn(request) {
			const cfg = current();
			const url = new URL(request.url);
			const returnTo = safeReturnPath(url.searchParams.get("return"));
			const forceLogin = url.searchParams.has(LOGIN_PARAM);
			const auth = await getAuthWithProvider(request);
			if (!auth)
				return errorResponse(
					503,
					"auth_unavailable",
					"sign-in is not available right now",
				);
			const paths = signInPaths(cfg.basePath);
			const { headers, response } = await auth.api.signInSocial({
				body: {
					provider: cfg.providerId,
					callbackURL: pathWithReturn(paths.finish, returnTo, forceLogin),
					errorCallbackURL: paths.error,
					disableRedirect: true,
					...(forceLogin ? { additionalParams: { prompt: "login" } } : {}),
				},
				headers: request.headers,
				returnHeaders: true,
			});
			if (!response.url)
				throw new Error("Better Auth returned no authorization URL");
			return withCookies(redirect(response.url), headers);
		},
		finishSignIn(request) {
			return redirect(
				safeReturnPath(new URL(request.url).searchParams.get("return")),
			);
		},
		async handleAuthRequest(request) {
			const auth = getAuth(request);
			if (!auth)
				return errorResponse(404, "not_found", "sign-in is not configured");
			const response = await auth.handler(request);
			if (response.status >= 500) {
				logger("auth").warning("auth endpoint failed", {
					path: new URL(request.url).pathname,
					status: response.status,
				});
			}
			return response;
		},
		signInRedirect(returnTo) {
			if (!getAuth()) return null;
			return redirect(
				pathWithReturn(signInPaths(current().basePath).start, returnTo, false),
			);
		},
		startUrl(returnTo, forceLogin) {
			return pathWithReturn(
				signInPaths(current().basePath).start,
				returnTo,
				forceLogin,
			);
		},
		signInUrl(returnTo) {
			return pathWithReturn(
				signInPaths(current().basePath).start,
				returnTo,
				false,
			);
		},
		signOutUrl() {
			return null;
		},
		resolveUser,
		requireUser,
		async handleApi(request, fn, toError) {
			const respond =
				toError ?? createErrorResponder({ logger: logger("api") });
			let response: Response;
			try {
				response = await fn(await requireUser(request));
			} catch (err) {
				response = respond(err, request);
			}
			return withSessionCookies(request, response);
		},
		async accessStatus(request, opts = {}) {
			let user = await resolveUser(request);
			const cfg = current();
			const signedOut: AccessStatus = {
				signedIn: false,
				username: null,
				member: false,
				admin: false,
				requestedAt: null,
				signup: cfg.signup,
			};
			if (!user) return signedOut;
			const db = cfg.db();
			if (opts.recheck && user.sub && user.via === "session") {
				const answer = await membership.check(db, user.sub, user.username, {
					maxAgeMs: 0,
				});
				// No refresh token to ask with, or a refused one: sign in again.
				if (!answer) return signedOut;
				user = { ...user, ...answer };
			}
			const pending =
				user.sub && !user.member ? await getAccessRequest(db, user.sub) : null;
			return {
				signedIn: true,
				username: user.username,
				member: user.member,
				admin: user.admin,
				requestedAt:
					pending?.status === "pending"
						? pending.requestedAt.toISOString()
						: null,
				signup: cfg.signup,
			};
		},
		requireAdmin,
		async listPendingRequests(admin) {
			await requireAdmin(admin);
			const rows = await current()
				.db()
				.select()
				.from(accessRequests)
				.where(eq(accessRequests.status, "pending"))
				.orderBy(asc(accessRequests.requestedAt));
			return rows.map((row) => ({
				sub: row.sub,
				username: row.username,
				email: row.email,
				name: row.name,
				requestedAt: row.requestedAt.toISOString(),
			}));
		},
		async approveRequest(admin, sub) {
			await requireAdmin(admin);
			const db = current().db();
			const request = await getAccessRequest(db, sub);
			if (!request || request.status !== "pending")
				throw new ApiError(
					404,
					"not_found",
					"no pending request for that person",
				);
			try {
				await grantRequest(db, request, admin.username);
			} catch (err) {
				if (err instanceof AuthentikUnavailable) {
					logger("access").warning(
						"approval failed: Authentik did not answer",
						{ sub, error: err.message },
					);
					throw new ApiError(
						502,
						"authentik_unavailable",
						"Authentik did not accept the change; try again",
					);
				}
				throw err;
			}
		},
		currentMembership(sub, username, opts) {
			return membership.current(current().db(), sub, username, opts);
		},
		currentMembershipOrNull(sub, username, opts) {
			return membership.check(current().db(), sub, username, opts);
		},
		csrfRejection(request) {
			const cfg = current();
			if (isSameOriginRequest(request, cfg.publicOrigins, cfg.streamPaths))
				return null;
			metrics().csrfRejections.inc();
			return errorResponse(403, "forbidden", "cross-origin request refused");
		},
		withSessionCookies,
	};
}
