# app-template constitution

## Core principles

### One default stack, shared plumbing in packages

Every app copied from this template is TanStack Start on Bun, Drizzle on the shared Postgres and Authentik sign-in (app-stack ADR-0001). It is not Next.js: data loads in route loaders and server functions. Sign-in, logs, metrics, the pool, realtime and telemetry come from the `@viktorbarzin/*` packages; the repo holds only what is specific to the app.

### Server-only code stays in `*.server.ts`

Code that touches the database, secrets or Bun built-ins lives in `src/server/*.server.ts`. Only server handlers, other server modules, `start.ts` middleware and entrypoints import it. A client import pulls the Postgres driver into the browser bundle and breaks hydration, which only a real browser shows.

### Server functions for the UI, `/api` routes for everyone else

Server functions are private RPC for the app's own pages. Anything a CLI, agent or Home Assistant calls is a server route under `/api` with a zod schema and `appAuth.handleApi`.

### Every change is additive across one deploy

Migrations expand in one release and contract in a later one, so the previous image stays a working rollback. Server functions follow the same rule, because a tab opened before the deploy keeps calling the old name and reading the old shape.

### Writes notify inside their transaction

A write that other tabs should see publishes inside its own transaction, so a rolled-back write tells no one. Payloads name query keys from `src/lib/query-keys.ts`, never data. Shared data publishes to `null`; a person's own data publishes to their `sub`.

### One codebase for Cloud and the infra path

Only `src/server/env.server.ts` reads `process.env`; it maps Cloud's `CLOUD_*` contract or the infra module's env onto the package configs. State lives in Postgres or a Bucket, never in memory or on disk, and each pod stays within its database connection budget.

Working rules for agents live in AGENTS.md; this file holds only what a plan for this repo must respect.

**Version**: 1.0.0 | **Ratified**: 2026-12-12 | **Last Amended**: 2026-12-12
