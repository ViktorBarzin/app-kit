# @viktorbarzin/auth

App-side sign-in against Authentik, built on Better Auth 1.7:

- generic OAuth with PKCE and a verified id_token, sessions in the app's own
  database (Drizzle adapter), host-only `__Host-` cookies, exact trusted
  origins, a 7-day absolute session cap (or opt-in idle sessions),
  `offline_access` for the re-check below, and a single
  `prompt=login` retry when the provider answers with its anonymous guest;
- a confidential client (`clientSecret`) or a public one (no secret, PKCE
  only);
- caller resolution: a bearer JWT, else the session cookie, else a dev user;
- a membership re-check every 15 minutes from the person's own refreshed
  tokens (below), which fails closed when the app is misconfigured and keeps
  the last answer when the provider is unreachable;
- request, open and invite sign-up, approval, the explicit CSRF origin check,
  and identity metrics;
- a cloud mode (`createCloudAuth`, deprecated) for an app behind a platform
  edge that signs people in itself and forwards who they are as headers.

<!-- typecheck-preamble
import type { AuthDb } from "@viktorbarzin/auth";
declare const pool: { getDb(): AuthDb };
declare const env: Record<string, string | undefined>;
declare const discoveryUrl: string, clientId: string, clientSecret: string;
declare const apiUrl: string | null, approverToken: string | null, usersGroupPk: string | null;
declare const isDevOrTest: boolean;
-->
```ts
import { createAppAuth } from "@viktorbarzin/auth";

export const appAuth = createAppAuth(() => ({
	appName: "My App",
	appSlug: "myapp",
	db: () => pool.getDb(),
	publicOrigins: ["https://myapp.example"],
	betterAuthSecret: env.BETTER_AUTH_SECRET ?? null,
	// Leave clientSecret out for a public client (PKCE only).
	oidc: { discoveryUrl, clientId, clientSecret },
	authentik: { apiUrl, approverToken, usersGroupPk },
	// `members`: more groups whose people are members, such as a household.
	groups: { users: "My App Users", admins: "My App Admins", agents: "My App Agents", members: ["Family"] },
	// "request" files an access request; "open" admits anyone; "invite" files nothing.
	signup: "request",
	// "auto": each access request is approved at the sign-in that files it.
	approval: "admin",
	// Honoured only while `oidc` is null; pass it only in development and test.
	devUser: isDevOrTest ? (env.DEV_USER ?? null) : null,
}));

// routes: <basePath>/start → appAuth.startSignIn, <basePath>/finish → appAuth.finishSignIn,
//         <basePath>/$ → appAuth.handleAuthRequest
// middleware: appAuth.csrfRejection(request) ?? next()
// /api routes: appAuth.handleApi(request, async (user) => Response.json(...))
```

The config function is read on every call; the Better Auth instance is
rebuilt only when its settings change. Every name, URL, group, path, cookie
prefix, timing and metric prefix is a config input (see `AppAuthConfig`).

| Export | |
|---|---|
| `createAppAuth(config)` | `startSignIn`, `finishSignIn`, `handleAuthRequest`, `signInRedirect`, `startUrl`, `signInUrl`, `signOutUrl` (null: Better Auth signs out with a POST), `resolveUser`, `requireUser` (401 `unauthorized`, 403 `access_pending`), `handleApi`, `accessStatus`, `requireAdmin`, `listPendingRequests`, `approveRequest` (404 / 409 / 502), `currentMembership`, `currentMembershipOrNull`, `csrfRejection`, `withSessionCookies`, `getAuth` |
| `createCloudAuth(config)`, `CLOUD_HEADERS`, `CLOUD_DEFAULTS` | the same interface in cloud mode (below) |
| `enrich(db, { sub, username })` (config) | extra per-user fields, looked up on each resolved request and once at sign-in |
| `safeReturnPath`, `isSameOriginRequest`, `needsOriginCheck`, `membershipFromGroups` | the pure checks |
| `createAuthentikClient`, `AuthentikUnavailable`, `AuthentikNotConfigured` | the three Authentik API calls |
| metrics (prefix `p`, default `auth`) | `p_membership_checks_total{outcome}`, `p_api_token_verifications_total{outcome}`, `p_csrf_rejections_total`, `p_sign_ins_total{outcome}`, `p_cloud_edge_refusals_total` |
| `@viktorbarzin/auth/schema` | `auth_user`, `auth_session`, `auth_account`, `auth_verification`, `member_checks`, `access_requests` for the app's Drizzle schema |
| `@viktorbarzin/auth/testing` | `startMockAuthentik` (OIDC provider plus the API calls), `startBuiltServer` (which counts a `/healthz` answer only while its own child listens on the port; on Linux, where it reads `/proc`), `listensOn`, `CookieJar`, `follow` |

## Membership

A person is a member when the `groups` claim of their id_token names the
users group, the admins group, the agents group or one of `groups.members`.

- At sign-in the id_token decides, and the answer is saved.
- After `membershipMaxAgeMs` (15 minutes), the next request refreshes
  the person's own tokens at the provider's token endpoint (grant
  `refresh_token`, no `scope` parameter, so the original scope with
  `offline_access` stands) and compares the groups of the new, verified
  id_token. A successful refresh alone proves nothing; the groups decide.
- A refused refresh (`invalid_grant`: the account is inactive, the token was
  revoked, expired or already rotated) drops the stored refresh token, and
  the request answers 401 `unauthorized`: the session signs in again, which
  runs the provider's bindings and reads the groups from a fresh id_token. A
  refusal is never stored as a removal, since a rotation whose answer was
  lost looks the same.
- The provider not answering keeps the last answer. So does a 200 whose
  id_token is missing or does not verify (a JWKS or discovery blip, clock
  skew), and the rotated refresh token in that answer is stored, so the
  next re-check is not refused. The id_token is verified with the
  re-check's own verifier, never the bearer one: bearer outcomes alone
  count in `auth_api_token_verifications_total`. A refusal that means
  the app is misconfigured (`invalid_client`, `invalid_scope`, no OIDC
  config) fails closed and logs at ERROR.
- A session with no stored refresh token signs in again (401).
- `requireAdmin` asks again when the answer is older than
  `adminRecheckMaxAgeMs` (1 minute); when the session must sign in again it
  answers 401, as does `accessStatus({ recheck: true })` with
  `signedIn: false`.
- The refresh runs outside any transaction and holds no database
  connection. Authentik rotates refresh tokens, so when two pods refresh one
  token at once, one is refused: that one waits up to 2 seconds,
  reading the account under its row lock, for the other's new token, and
  takes its answer. The new tokens are stored encrypted, as
  Better Auth stores them.

The provider must grant `offline_access` and the `refresh_token` grant to the
client; without them every session signs in again after 15 minutes.

`currentMembership(sub, username)` answers for a subject outside a
request, such as the owner of an app's own opaque agent token. Since 2.0.0
it re-checks through that subject's stored web refresh token, the same one
their browser session uses:

- When the saved answer is stale and no refresh token is stored (a person
  who only ever used agent tokens, one signed in before the upgrade, or one
  whose token the provider refused), it answers not a member. 1.x asked
  the directory with the reader token and needed no sign-in.
- `currentMembershipOrNull` answers null in that case instead, so the
  caller can say "sign in on the web again" (401) rather than "not a
  member" (403).
- A re-check from such a caller rotates the stored refresh token and stores
  the new one, so the browser session keeps working. A token the provider
  refuses is dropped, and the browser signs in again at its next request,
  as it would at its own next re-check.

A bearer JWT needs neither: `resolveUser` and `requireUser` judge it by its
own `groups` claim.

A bearer JWT carries its own `groups` claim, which decides on every request:
no claim, or one that names none of the app's groups, is 403, whatever an
earlier sign-in saved. An admin is a token whose claim names the admins
group. The token's audience must be the app's own client.

The approver token (`authentik.approverToken`) adds approved requesters to
the users group. It reads only the people who asked.

## Idle sessions

By default a session ends `sessionMaxAgeSeconds` (7 days) after sign-in,
however often it is used. Set `sessionIdleSeconds` to end it that many
seconds after its last use instead:

- A use more than a day after the last renewal renews the session: Better
  Auth moves `auth_session.expires_at` forward and sends a new session cookie
  with a fresh `Max-Age`. Uses within the day write nothing. So a session
  ends between `sessionIdleSeconds` minus one day and `sessionIdleSeconds`
  after its last use; pick several days or more.
- An expired session is refused (401 `unauthorized`), its row deleted and
  its cookie cleared.
- The membership re-check every 15 minutes is unchanged, and still decides
  who keeps access.

The renewed cookie must reach the browser, or the browser drops the session
when the sign-in cookie runs out even though the row lives on. `handleApi`
adds it itself. Every other response, such as pages and server functions,
gets it from `withSessionCookies` in the app's request middleware:

<!-- typecheck-preamble
import type { AppAuthConfig } from "@viktorbarzin/auth";
declare const base: AppAuthConfig;
-->
```ts
import { createAppAuth } from "@viktorbarzin/auth";

export const appAuth = createAppAuth(() => ({
	...base,
	sessionIdleSeconds: 30 * 24 * 60 * 60,
}));

// Request middleware (TanStack Start: src/start.ts, requestMiddleware):
export async function sessionCookies(
	request: Request,
	next: () => Promise<{ response: Response }>,
) {
	const result = await next();
	return { ...result, response: appAuth.withSessionCookies(request, result.response) };
}
```

`withSessionCookies` keys on the `Request` object, so pass the same one the
session was resolved from (Start's `getRequest()` in a server function is the
middleware's `request`). A cookie the response already sets wins. In cloud
mode it returns the response unchanged.

## Cloud mode (deprecated)

New apps on Cloud sign people in themselves with `createAppAuth`, on a
client Cloud makes for each App. `createCloudAuth` stays for older Apps that
still run behind Cloud's edge sign-in, and will go in a later major version.

`createCloudAuth` returns the same `AppAuth` interface for an app that runs
behind a platform edge with its own oauth2-proxy. The edge forwards
`X-Cloud-User-Id`, `X-Cloud-User-Email`, `X-Cloud-User-Username` (when the
provider has one) and `X-Cloud-Edge-Secret`, after deleting any copies the
client sent.

- Identity comes only from those headers, and only when
  `X-Cloud-Edge-Secret` equals `edgeSecret` (compared in constant time, at
  least 32 characters). Without it the request is anonymous, and
  `<prefix>_cloud_edge_refusals_total` counts it.
- Everyone the edge lets through is a member (`via: "cloud"`, `email` set);
  the edge decides who may use a private app. The `ownerEmail` is an admin,
  matched without case; `isAdmin` adds admins from the app's own table.
- `signInUrl(path)` is `/oauth2/start?rd=<path>` and `signOutUrl(path)` is
  `/oauth2/sign_out?rd=<path>`, with `path` checked by `safeReturnPath`. The
  app's own `<basePath>/start` route redirects there too.
- Bearer tokens are not supported: a call with only `Authorization` gets 401
  `unauthorized` saying so, and the CSRF check does not exempt it.
- There are no access requests: `listPendingRequests` is empty for an admin,
  `approveRequest` is 404, and `currentMembership` and
  `currentMembershipOrNull` throw.
- The CSRF allow-list is the origin of `publicUrl`.

<!-- typecheck-preamble
declare const env: Record<string, string | undefined>;
declare const db: { isAppAdmin(email: string): Promise<boolean> };
-->
```ts
import { createCloudAuth } from "@viktorbarzin/auth";

export const appAuth = createCloudAuth(() => ({
	appSlug: "myapp",
	edgeSecret: env.CLOUD_EDGE_SECRET ?? "",
	ownerEmail: env.CLOUD_OWNER_EMAIL ?? "",
	publicUrl: env.CLOUD_PUBLIC_URL ?? "",
	// Optional: more admins from the app's own table.
	isAdmin: (who) => db.isAppAdmin(who.email),
}));

// Links for the UI: appAuth.signInUrl("/"), appAuth.signOutUrl("/")
```

A bad config value (a short secret, no owner email, a public URL that is not
http(s)) makes every call throw, so a misconfigured app fails closed.

A schema change is a major version: apps regenerate their migrations.
Peers: `better-auth` >=1.7.7 <1.8 (the callback path changed in 1.7),
`drizzle-orm` ^0.45, `prom-client` ^15.1 and the other `@viktorbarzin`
packages.
