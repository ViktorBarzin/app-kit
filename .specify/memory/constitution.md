# app-stack Constitution

## Core Principles

### Packages are public
The `@viktorbarzin/*` packages hold no hostnames of ours, internal addresses, client IDs or secrets. Tests use `*.example` and `*.invalid` names and 127.0.0.1, and `scripts/check-public.ts` with gitleaks blocks a release that breaks this.

### Nothing instance-specific is hard-coded
Names, URLs, groups, ports and timings are config inputs with defaults, and the app's `env.server.ts` maps its environment onto them. Only `@viktorbarzin/log`, and the `@viktorbarzin/pg` helpers an app calls for the platform contract, read env vars.

### Packages do not depend on the framework
No package imports `@tanstack/react-start` or `@tanstack/react-router`, because Start ships breaking changes in minor releases. A package takes a `Request` and returns a `Response` or data, and the app wires it in.

### Process state is a singleton
Pools, LISTEN connections, registries and the log sink live on `globalThis[Symbol.for("@viktorbarzin:<key>")]` through `processSingleton`. A Nitro build bundles the server twice, so module-level state would open two pools.

### The template proves the packages
`template/` is the source of truth for the app template and uses the packages through `workspace:^`, so a package change and the template change that proves it land in one commit. `viktor/app-template` is generated from it by `scripts/export-template.ts`, so a template change is made here.

### Package versions tell apps what broke
Packages depend on each other as peers with `^0.x.y` ranges, raised when a named package's minor version moves. A change to a table in `@viktorbarzin/auth/schema` is a breaking change, since apps must regenerate their migrations.

Working rules for agents live in AGENTS.md; this file holds only what a plan for this repo must respect.

**Version**: 1.0.0 | **Ratified**: 2026-12-12 | **Last Amended**: 2026-12-12
