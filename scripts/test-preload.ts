/**
 * bun test preload for packages/ and scripts/: quiet logs unless LOG_LEVEL is
 * set. @viktorbarzin/log reads LOG_LEVEL once, when it is first imported.
 */
process.env.LOG_LEVEL ??= "WARNING";

// `bun test` sets NODE_ENV=test only when it is unset; a shell that exports
// NODE_ENV=production would load React's production build, which has no act().
process.env.NODE_ENV = "test";
