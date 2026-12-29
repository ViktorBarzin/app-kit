# Contract: `ui-guard`

Run in an app's `check` script: `ui-guard [--theme <path>] [src]`. Exit 0 when clean, 1 with
one line per finding: `<file>:<line>: <rule>: <detail>`.

| Rule | Fails on | Message names |
|---|---|---|
| `no-local-copies` (guard.no-local-copies) | a file under `src/` that defines an export with the same name as a library component (for example `export function Button` in `src/components/ui/button.tsx`) | the library import to use |
| `no-raw-colours` (guard.no-raw-colours) | Tailwind palette colour classes (`bg-red-500`, `text-zinc-400/50`), arbitrary colour values (`bg-[#fff]`, `text-[rgb(0,0,0)]`), and hex, `rgb()`, `hsl()`, `oklch()` literals in `.tsx`, `.ts`, `.css`, except in the theme override file given by `--theme` (default `src/theme.css`) | the line and the theme token to use when one is obvious |

A file the theme cannot reach opts out of `no-raw-colours` with a comment naming why:
`// ui-guard: allow-colours <reason>` (or the `/* */` form in CSS). Examples: a
browser-extension overlay drawn in another site's shadow root, a canvas or 3D scene, a
test fixture's image. The marker without a reason is a finding. `no-local-copies` still
applies to the file.

Allowed: `transparent`, `currentColor`, `inherit`, `white`/`black` only inside the theme
override file; colours in image assets and SVG files under `public/`.
