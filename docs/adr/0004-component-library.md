---
status: accepted
date: 2026-12-28
---

# ADR-0004: One component library on stock shadcn, not a custom theme

Every app on the default stack copied shadcn components into its own tree and picked its
own look, so 16 apps drifted: 5 dark-mode mechanisms, 8 hand-written headers, about 230
hard-coded colours, and fixes that never left the app they were made in. We first tried to
design one original shared theme. Seven candidate looks over two rounds were made and
rejected by Viktor. So we ship `@viktorbarzin/ui`, a built package of stock shadcn
components on Base UI with the neutral grey and Geist, plus a shared App shell and Page
patterns. Every app takes it as a dependency, overrides colours only, and keeps no local
copies (specs/001-ui: `library.*`, `theme.*`, `guard.*`, `adopt.*`).

## Considered Options

- **An original house theme.** Rejected after two rounds of mocks: none was liked. A
  look can come later as a different `theme.css`, without touching components or apps.
- **A hosted shadcn registry.** Apps would pull copies with `shadcn add`. Renovate cannot
  update a registry item, and `--overwrite` erases local edits, so drift returns.
- **Radix primitives.** About 30 KB gz lighter on a page with six popups, and what the apps
  used. Rejected for Base UI, shadcn's default since 2026-07, because the Radix phone drawer
  depends on vaul, which is unmaintained.
- **A whole kit (Mantine, HeroUI, Radix Themes, Park UI).** Each brings its own styling
  system, so every app's markup would change, and none ships shadcn's tokens on Tailwind v4.
- **Moving only new apps.** Rejected: the drift is in the existing apps, so all of them move
  in the first version, except tatkovagradina, which its owner, Ivan, develops.

## Consequences

- A visual change reaches all apps on the next dependency update, so every Page pattern has
  screenshot tests that must be accepted before a release.
- Apps with a look of their own (salsa, tasks, cloud, realestate-crawler) keep it only
  through token overrides; a need beyond tokens is a library change.
- realestate-crawler is outside Renovate and gets library updates by hand.
