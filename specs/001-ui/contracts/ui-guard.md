# Contract: `ui-guard`

Run in an app's `check` script: `ui-guard [--theme <path>] [src]`. Exit 0 when clean, 1 with
one line per finding: `<file>:<line>: <rule>: <detail>`.

| Rule | Fails on | Message names |
|---|---|---|
| `no-local-copies` (guard.no-local-copies) | a file under `src/` that defines an export with the same name as a library component (for example `export function Button` in `src/components/ui/button.tsx`) | the library import to use |
| `no-raw-colours` (guard.no-raw-colours) | Tailwind palette colour classes (`bg-red-500`, `text-zinc-400/50`), arbitrary colour values (`bg-[#fff]`, `text-[rgb(0,0,0)]`), and hex, `rgb()`, `hsl()`, `oklch()` literals in `.tsx`, `.ts`, `.css`, except in the theme override file given by `--theme` (default `src/theme.css`) | the line and the theme token to use when one is obvious |

Allowed: `transparent`, `currentColor`, `inherit`, `white`/`black` only inside the theme
override file; colours in image assets and SVG files under `public/`.
