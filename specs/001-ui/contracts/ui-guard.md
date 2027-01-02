# Contract: `ui-guard`

Run in an app's `check` script: `ui-guard [--theme <path>] [src]`. Exit 0 when clean, 1 with
one line per finding: `<file>:<line>: <rule>: <detail>`.

| Rule | Fails on | Message names |
|---|---|---|
| `no-local-copies` (guard.no-local-copies) | a file under `src/` that defines and exports a React component with the same name as a library component (for example `export function Button` in `src/components/ui/button.tsx`). A component is a function declaration, or a `const`/`let`/`var` whose value is a function or arrow, in a `.tsx` file (in a `.ts` file, only when the file calls `createElement`), or a `forwardRef`, `memo` or `lazy` call in either. Classes (`class NotFound extends Error`), enums, types, interfaces and other values pass | the library import to use |
| `no-raw-colours` (guard.no-raw-colours) | Tailwind palette colour classes (`bg-red-500`, `text-zinc-400/50`), arbitrary values holding a colour anywhere inside, with `_` for spaces (`bg-[#fff]`, `text-[rgb(0,0,0)]`, `bg-[rgb(0_0_0/0.5)]`, `shadow-[0_0_0_1px_rgb(0_0_0/0.1)]`, `shadow-[0_1px_2px_#0003]`), and hex, `rgb()`, `hsl()`, `oklch()` literals in `.tsx`, `.ts`, `.css`, except in the theme override file given by `--theme` (default `src/theme.css`) | the line and the theme token to use when one is obvious |

A file the theme cannot reach opts out of `no-raw-colours` with a comment naming why:
`// ui-guard: allow-colours <reason>` (or the `/* */` form in CSS). Examples: a
browser-extension overlay drawn in another site's shadow root, a canvas or 3D scene, a
test fixture's image. The marker without a reason is a finding. `no-local-copies` still
applies to the file.

Allowed: `transparent`, `currentColor`, `inherit`, `white`/`black` only inside the theme
override file; colours in image assets and SVG files under `public/`.
