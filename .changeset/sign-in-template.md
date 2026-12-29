---
---

Template only (the auth package is bumped by hand alongside, to 2.0.0; the
template's `workspace:^` range becomes `^2.0.0` when it is packed): one
sign-in story. `auth.server.ts` signs people in with `createAppAuth`, and
falls back to the deprecated `createCloudAuth` only behind Cloud's edge
(`signIn: edge`: `CLOUD_EDGE_SECRET` set and no OIDC client), so an App on
`signIn: edge` keeps working with this build and either order of a deploy
and the switch to `signIn: app` is safe. `env.server.ts` reads
`AUTH_MEMBER_GROUPS` as a JSON array of group names, accepts
`SIGNUP_MODE=invite`, takes no client secret on a public client
(`OIDC_CLIENT_SECRET` stays for a confidential one) and ignores
`AUTHENTIK_READER_TOKEN`. In invite mode `/pending` says "Ask the owner to
invite you." and the admin page points at `cloud invite`; when the session
can no longer be re-checked, "Check again" signs in again. AGENTS.md and
docs/stack.md describe the per-App sign-in client on Cloud.
