---
---

Template only (the auth package is bumped by hand alongside, to 1.4.0): one
sign-in story. `auth.server.ts` uses `createAppAuth` alone; the cloud mode,
its tests and its Playwright project are gone. `env.server.ts` reads
`AUTH_MEMBER_GROUPS` as a JSON array of group names, accepts
`SIGNUP_MODE=invite`, takes no client secret on a public client
(`OIDC_CLIENT_SECRET` stays for a confidential one) and ignores
`AUTHENTIK_READER_TOKEN`. In invite mode `/pending` says "Ask the owner to
invite you." and the admin page points at `cloud invite`. AGENTS.md and
docs/stack.md describe the per-App sign-in client on Cloud.
