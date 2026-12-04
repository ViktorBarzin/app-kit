---
---

Template only (the packages are bumped by hand alongside): every server
error reaches GlitchTip. A server function that throws is reported by a
function middleware in start.ts; a route that throws and an /api error are
ERROR log lines, which nitro-plugin.server.ts reports through
`onErrorRecord(reportLoggedError)`. Error reports start with SENTRY_DSN
alone (`serverErrorDsn()`), without TELEMETRY_WRITE_KEY. The browser's DSN
is now SENTRY_BROWSER_DSN (the web project's public key), as the apps
already do; SENTRY_DSN, the server project's secret key, no longer goes to
the browser.
