#!/usr/bin/env bun
// The `ui-guard` command. It lives outside dist/ so that `bun install` in the
// workspace links it before the package is built; it runs the built CLI.
import "../dist/guard/cli.js";
