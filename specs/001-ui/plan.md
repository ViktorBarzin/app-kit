# Implementation Plan: Component library

**Branch**: `wizard/shared-ui` | **Date**: 2026-12-28 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-ui/spec.md`

## Summary

A new package, `@viktorbarzin/ui`, in `packages/ui`: stock shadcn components (style
`base-nova`, Base UI primitives) copied unmodified, plus the App shell, the Page patterns, a
colour-mode module and `theme.css` (neutral, Geist self-hosted). It ships built `dist` with
`@source` so an app's Tailwind sees its classes. A small `ui-guard` command in the package
fails an app's checks on local copies of library components and on raw colours. Screenshot
tests of every Page pattern run in a harness inside the package. The template moves first,
then the 15 apps, then issues for tatkovagradina and a before/after gallery. Facts behind
each choice are in [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript 5.x, React 19.2+, ESM only; Bun 1.5.0 (`/usr/local/bin/bun`)

**Primary Dependencies**: `@base-ui/react` ^1.10, `class-variance-authority`, `clsx`,
`tailwind-merge`, `lucide-react`, `sonner` ^2, `tw-animate-css`,
`@fontsource-variable/geist`. Peers: `react`, `react-dom` ^19.2, `tailwindcss` ^4.1.
Optional peers: `recharts` ^3 (`/chart`), `@tanstack/react-table` ^9 (`/data-table`).

**Storage**: the colour-mode choice in `localStorage` (key per app origin); nothing else

**Testing**: `bun test` with happy-dom and Testing Library for behaviour; Playwright
`toHaveScreenshot` against a Vite harness for Page patterns, in the pinned Playwright
Docker image so fonts and anti-aliasing are stable

**Target Platform**: browsers the apps support (current Chrome, Firefox, Safari incl. iOS 26);
server rendering under TanStack Start (Nitro, Bun preset)

**Project Type**: library (npm package in the app-stack workspace) plus app migrations

**Performance Goals**: a page with no chart and no data table pays nothing for Recharts or
TanStack Table; the core entry adds no request to a third-party host

**Constraints**: package rules in AGENTS.md (public, no router import, `dist` only, peers
between `@viktorbarzin/*`); first frame correct for layout and colour mode (no JS-decided
layout); 44 px phone targets

**Scale/Scope**: 25 stock components, 1 App shell, 4 Page pattern groups, ~850 custom lines;
16 consumers (template + 15 apps)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| Packages are public | no hostnames, app names or URLs in `packages/ui/src`; fixture data uses `*.example` | pass |
| Nothing instance-specific is hard-coded | app name, nav items, links, copy and handlers are props; theme values are overridable variables | pass |
| Packages do not depend on the framework | no `@tanstack/react-start` or `@tanstack/react-router` import; links arrive as a `LinkComponent` prop and through Base UI `render` | pass |
| Process state is a singleton | the package holds no process state; colour mode lives in the browser | pass (n/a) |
| The template proves the packages | the template switches to the package in the same change that adds it | pass |
| Package versions tell apps what broke | new package at 0.1.0; any change to a component's props or a token name is a minor bump while 0.x | pass |

Re-check after Phase 1: unchanged, pass.

## Project Structure

### Documentation (this feature)

```text
specs/001-ui/
├── spec.md
├── plan.md              # this file
├── research.md          # facts and decisions behind the plan
├── data-model.md        # theme tokens, nav items, colour mode, pattern inputs
├── quickstart.md        # how to prove each requirement end to end
├── contracts/
│   ├── package-exports.md   # subpaths and public components
│   └── ui-guard.md          # the guard command's rules and output
└── tasks.md             # /speckit-tasks output
```

### Source Code (repository root)

```text
packages/ui/
├── components.json          # shadcn config, style base-nova; `shadcn add --overwrite` refreshes copies
├── src/
│   ├── components/ui/*.tsx  # stock shadcn copies, unmodified except listed fixes
│   ├── shell/               # AppShell, TabBar, PageHeader, nav types
│   ├── patterns/            # Dashboard, ListDetail, Settings, account pages, NotFound
│   ├── mode/                # colour mode: pre-paint script, useColorMode, ModeSwitch, Toaster wrapper
│   ├── chart.ts             # /chart entry (Recharts)
│   ├── data-table.tsx       # /data-table entry (TanStack Table v9)
│   ├── guard/               # ui-guard CLI (bin)
│   ├── lib/utils.ts         # cn
│   └── index.ts
├── theme.css                # tokens (neutral light and dark), @theme inline, dark variant, base layer, @source, Geist
├── harness/                 # Vite app rendering every pattern with fixture data
└── test/                    # bun tests + Playwright screenshot specs and baselines
template/                    # switches to @viktorbarzin/ui (adopt.template)
scripts/workflows.test.ts    # extended for the screenshot job
docs/adr/0004-component-library.md
GLOSSARY.md
```

**Structure Decision**: one new workspace package `packages/ui`, following the existing
package layout; screenshot tests live with the package because the harness is the only place
that renders every pattern with fixed data. App migrations happen in each app's own repo.

## Delivery order

1. ADR-0004, GLOSSARY.md, this spec (this change).
2. `packages/ui`: theme, stock components, mode, shell, patterns, guard, harness, tests; release 0.1.0 to Forgejo's registry.
3. Template on the package; port app-template's direct commits into `template/` first (memory #23261), then export.
4. The 15 apps, one change each: before screenshots, move, guard in checks, deploy, after screenshots.
5. Issues for tatkovagradina assigned to Ivan.
6. Gallery in the thread; spec updated with what the build taught.

## Complexity Tracking

No constitution violations.
