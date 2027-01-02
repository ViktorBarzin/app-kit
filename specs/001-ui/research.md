# Research: Component library

Sources gathered on 2026-12-28, kept outside the repo:
`~/code/scratch/2026-12-28-shared-ui/findings.md` (app drift, Renovate coverage),
`foundations.md` (libraries, sizes, shipping test) and `stock/NOTES.md` (a stock shadcn build
under Bun). Numbers below come from those files.

## Primitives: Base UI

- Decision: shadcn's Base UI variant (`@base-ui/react` 1.10, style `base-nova`).
- Rationale: shadcn's default since 2026-07; one dependency covers dialog, sheet, phone
  drawer, menus, select and toast. The Radix path needs vaul for the drawer, which is
  unmaintained (last release 2024-12).
- Alternatives: Radix (about 30 KB gz lighter on a six-popup page, 55.9 vs 85.7 KB);
  React Aria (best touch and i18n, furthest from the apps' shadcn code). Viktor chose Base UI.
- Cost: 104 `asChild` uses in the apps change to `render`; a codemod does it. Base UI link
  buttons are the app's link with `buttonVariants()` as its class: `render={<a />}` with
  `nativeButton={false}` gives the `<a>` `role="button"`, so it is no longer found as a link.

## Whole kits: none fits

- Decision: compose shadcn copies rather than adopt a kit.
- Rationale: Mantine, Radix Themes, HeroUI, Park UI, Untitled UI, coss ui, Kibo and Tremor
  each use another styling system, are slowing, or are copy-paste kits; Tailwind Plus is paid.
  No free kit gives shadcn's tokens, Tailwind v4 and a built npm package together.

## Shipping: built dist with `@source`

- Decision: publish `dist` plus `theme.css` containing `@source "./"`.
- Rationale: apps are separate repos, so shadcn's monorepo `packages/ui` source export does
  not apply. Tailwind 4.3.5 emitted classes found only in a package's `dist/*.js` when the
  package CSS had `@source` (CLI test). The template build under `@tailwindcss/vite` is the
  remaining proof and is the first check of the package work.
- Do not import `shadcn/tailwind.css`: it pulls the shadcn CLI and 32 dependencies; copy the
  variants and keyframes the components use, with a test that fails on a missing one.

## Theme: neutral and Geist

- Decision: shadcn neutral tokens (oklch) from the live registry; Geist via
  `@fontsource-variable/geist` imported in `theme.css`, so the font is served by the app.
- Rationale: Viktor picked neutral and Geist from the stock render; neutral, zinc and stone
  are the only greys the current init offers; slate and gray are legacy.
- Override: `@theme inline` maps utilities to `var(--token)`, so an app sets any token after
  the import with no package rebuild (verified in the Tailwind test).
- iOS: `isolation: isolate` on the app root and `body { position: relative }` ship in the
  theme's base layer (Base UI backdrops on iOS 26 Safari).

## Colour mode: one mechanism

- Decision: an inline pre-paint script sets `data-theme` on `<html>` from `localStorage`
  (`light`, `dark`) or leaves it unset for device; CSS uses `prefers-color-scheme` when
  unset; a `dark:` custom variant matches both. `useColorMode` and `ModeSwitch` read and
  write it. The sonner wrapper takes the resolved mode from `useColorMode`, replacing
  `next-themes` (stock sonner.tsx reads next-themes, so toasts ignored the app's toggle).
- Rationale: five mechanisms exist today; next-themes has not released since 2025-03.
- Alternative: CSS `light-dark()` for one token block; kept for later, after a Safari check.

## App shell: CSS decides the layout

- Decision: shadcn `sidebar` in icon-collapse mode for desktop; a custom `TabBar` for phones;
  both rendered, shown or hidden by `md:` breakpoint classes.
- Rationale: the stock sidebar's `useIsMobile` reads `matchMedia`, so server rendering draws
  the desktop layout first and phones see a jump. CSS breakpoints give the right first frame.
  Stock shadcn has no phone tab bar (its phone nav slides the sidebar in from a button).
- Toasts on phones get a bottom offset of the tab bar height plus the safe area
  (stock render showed the toast covering the tab bar).

## Charts and tables on their own entries

- Decision: `@viktorbarzin/ui/chart` (Recharts 3, 122 KB gz) and
  `@viktorbarzin/ui/data-table` (TanStack Table 9.3, 11.6 KB gz), both optional peers; plain
  `table` markup stays in the core entry.
- Rationale: apps that do not chart or sort do not pay for it. shadcn's data-table guide uses
  v9 `useTable`; v8 code does not build on v9.

## Guards: a CLI in the package

- Decision: `ui-guard`, a bin in `@viktorbarzin/ui`, run by each app's `check` script. It
  fails on (1) a file in the app whose name and exports match a library component, and
  (2) raw colours: Tailwind palette classes (`bg-red-500`), arbitrary colour values
  (`text-[#c00]`), and hex, `rgb()`, `hsl()` or `oklch()` literals in markup and in CSS outside
  the app's theme override file.
- Rationale: one versioned rule set for all apps, updated by Renovate with the library;
  Biome has no rule for Tailwind palette classes. Mechanical checks beat review.
- Alternative: Biome GritQL plugins shipped in a shared config; rejected for now because the
  colour rule needs class-string parsing and file-path context that a script states plainly.

## Screenshot tests

- Decision: a Vite harness in `packages/ui/harness` renders each Page pattern with fixture
  data; Playwright `toHaveScreenshot` at 1280 and 390 px, light and dark; baselines committed;
  CI runs in the Playwright Docker image pinned to the repo's Playwright version.
- Rationale: library.visual-checks. Pinning the browser image keeps fonts and rendering stable;
  a changed baseline in a commit is the accepted diff.

## Distribution and updates

- Forgejo's npm registry, through the existing release.yml. Renovate-apps covers 8 of the
  apps; the Cloud apps carry `renovate.json` for Cloud's weekly pull request;
  realestate-crawler is updated by hand.
- npm mirror: a brand-new package needs a first manual publish with Viktor's passkey
  (memory #15908). Apps install from Forgejo, so this does not block them; the mirror for
  `@viktorbarzin/ui` waits for that step.

## Migration facts

- 16 apps import `@viktorbarzin/*`; all carry `components.json` identical to the template's.
- Raw colours: about 230 in markup (tatkovagradina 117, bite-to-watch 70, ha-fleet-manager 41;
  tatkovagradina is out of scope).
- Own looks: salsa (dark amber, dark only), tasks (iOS palette in `tasks.css`), cloud (own
  `themes.css` with three themes), realestate-crawler ("Quiet edition" tokens).
- Custom shells to replace: jobs 172 lines, datenight 118, basket 194, trip-reel 71, wealth 532,
  realestate-crawler 180, cloud console 675.
- app-template has drifted from `template/` (memory #23261): its direct commits are ported into
  `template/` before any export.
