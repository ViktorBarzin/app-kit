# Quickstart: proving the component library

Prerequisites: Bun 1.5.0 at `/usr/local/bin/bun`, Docker for the screenshot job,
`TEST_DATABASE_URL` for the template's e2e (README.md).

## Package

```sh
bun install && bun run build && bun run check && bun run test   # behaviour tests name their IDs
cd packages/ui && bun run test:visual                             # harness screenshots, 4 patterns x 2 widths x 2 modes
bun scripts/check-public.ts --require-gitleaks
```

Expected: all pass; changing one token in `theme.css` makes `test:visual` fail with a diff
(library.visual-checks).

## Template

```sh
cd template && bun run build && bun run test && bun run test:e2e
```

Expected: the built CSS contains classes used only inside `@viktorbarzin/ui/dist`
(library.is-a-dependency); e2e opens the app at 1280 and 390 px and sees the sidebar and the
tab bar on first paint with no layout change (shell.*, mode.no-flash); `ui-guard` passes.

## Guards

Add `export function Button` under `template/src/components/ui/` and a `bg-red-500` class;
`bun run check` fails with both rule names (guard.*). Revert.

## Each moved app

1. Before: screenshots of its main screens on the live URL, 1280 and 390, light and dark.
2. Move; `bun run check` (with `ui-guard`) and tests pass; deploy.
3. After: the same screenshots; compare. Own-look apps match their colours.
4. Add the pair to the gallery (adopt.verified-live).
