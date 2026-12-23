# @viktorbarzin/auth

## 1.4.0

### Minor Changes

- Membership re-checks use the person's own tokens. Every 15 minutes the next
  request refreshes the session's tokens at the provider (grant
  `refresh_token`, no `scope` parameter) and compares the `groups` of the new,
  verified id_token. A refused refresh (`invalid_grant`) means not a member and
  drops the stored refresh token; the provider not answering keeps the last
  answer; `invalid_client` or `invalid_scope` fails closed. The refresh runs
  under a row lock on the account, since Authentik rotates refresh tokens. The
  default scopes add `offline_access`, so the provider must grant it and the
  `refresh_token` grant; without them a session signs in again after 15
  minutes. A session with no stored refresh token signs in again.
- Bearer tokens are judged by their own `groups` claim on every request: no
  claim, or one naming none of the app's groups, is 403 whatever an earlier
  sign-in saved. `requireAdmin` trusts the claim for a token.
- `groups.members`: more groups whose people are members.
- `signup: "invite"`: a stranger is refused and files no access request.
  `accessStatus` carries `signup`.
- `oidc.clientSecret` is optional: without it the client is public and signs
  in with PKCE alone.
- `authentik.readerToken` is gone; the approver token reads the people who
  asked. An app that still passes it gets a type error; drop the field.
- `createCloudAuth` is deprecated. New apps on Cloud use `createAppAuth` on
  the client Cloud makes for each App.
- `startMockAuthentik` answers the `refresh_token` grant with rotation, can
  run as a public client (`publicClient`), and offers `revokeRefreshTokens`
  and `tokenFailure`. Its API takes only the approver token.

## 1.3.0

### Minor Changes

- Automatic approval. With `approval: "auto"` in request mode, the sign-in that
  files a person's access request approves it at once: the approver token adds
  them to the users group, the member check is saved and the request reads
  approved by `auto`, so a new account, or an existing account outside the
  app's groups, is a member at the end of its first sign-in. A request an admin
  already decided is left alone, so someone removed from the group is not let
  back in. When Authentik refuses the change, the request stays pending for an
  admin and the sign-in completes. Unset, or `"admin"`, nothing changes.

## 1.2.0

### Minor Changes

- Opt-in idle sessions. With `sessionIdleSeconds` set, a session ends that many
  seconds after its last use instead of `sessionMaxAgeSeconds` after sign-in. A
  use more than a day after the last renewal renews it: Better Auth moves
  `auth_session.expires_at` forward and sends a new session cookie with a fresh
  `Max-Age`; uses within the day write nothing. An expired session is refused,
  its row deleted and its cookie cleared. Unset, sessions keep the 7-day
  absolute cap and nothing changes.

  The new `withSessionCookies(request, response)` adds the renewed (or
  clearing) session cookie to a response. `handleApi` calls it itself; an app
  that opts in calls it from its request middleware on every response, so pages
  and server functions carry the cookie too. In cloud mode it returns the
  response unchanged.

## 1.1.2

### Patch Changes

- `startBuiltServer` from `@viktorbarzin/auth/testing` counts a `/healthz`
  answer only while its own child listens on the port. Another process can
  take the port between `freePort` and the child's bind and answer 200 on
  `/healthz` while the child still loads its bundle. Before, the start
  returned that process's origin. Now it waits for the child, and fails with
  the child's EADDRINUSE error when the child cannot bind. The check reads `/proc`,
  so it runs on Linux; elsewhere any answer counts, as before. A failed start
  now waits up to 1 s for the child's output, so its error holds the server's
  last lines, and each `/healthz` request gives up after 2 s. The new
  `listensOn(pid, port)` says whether a process listens on a TCP port.

## 1.1.1

### Patch Changes

- 89b3202: `connectionBudgetFromEnv()` reads `CLOUD_DATABASE_POOL_SIZE` first: Cloud's
  count of the pool each pod may open (a whole number of at least 1), with the
  realtime LISTEN connection on top. Without it the budget comes from
  `CLOUD_DATABASE_CONNECTION_LIMIT` as before, and with neither it is the
  default pool of 4 plus one LISTEN.

  `@viktorbarzin/auth/testing` scrubs `CLOUD_DATABASE_POOL_SIZE` from the
  shell's env before it starts a built server.

## 1.1.0

### Minor Changes

- Add `createCloudAuth`, a cloud mode that returns the same `AppAuth` interface for an app behind a platform edge: identity from the `X-Cloud-User-*` headers only with the edge secret (constant-time compare), the owner's email as admin plus an `isAdmin` hook, `/oauth2/start` and `/oauth2/sign_out` links, and no bearer tokens. `AppAuth` gains `signInUrl` and `signOutUrl`; `AuthUser.via` gains `"cloud"` and an optional `email`; `isSameOriginRequest` takes `trustBearer` and `hasAmbientCredential` options; `startBuiltServer` scrubs the `CLOUD_*` variables.

## 1.0.0

### Patch Changes

- Updated dependencies [2f6874a]
  - @viktorbarzin/log@1.0.0
  - @viktorbarzin/metrics@1.0.0
  - @viktorbarzin/oidc-token@1.0.0
  - @viktorbarzin/runtime@1.0.0

## 0.1.0

- First release, extracted from the tasks app (ADR-0001 phase 4).
