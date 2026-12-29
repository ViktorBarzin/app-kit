# @viktorbarzin/ui

## 0.1.1

- `ui-guard`: a file the theme cannot reach opts out of `no-raw-colours`
  with a comment that names why, `// ui-guard: allow-colours <reason>`
  (a browser-extension overlay in another site's shadow root, a canvas or 3D
  scene, a test fixture's image). The marker without a reason is itself a
  finding.

## 0.1.0

- First release (specs/001-ui, ADR-0004): the stock shadcn components
  (style base-nova, Base UI), theme.css with shadcn's neutral tokens and
  self-hosted Geist, one colour-mode mechanism (`/mode`), and the `/chart`
  and `/data-table` entries.
