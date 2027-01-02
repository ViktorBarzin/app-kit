# @viktorbarzin/ui

## 0.2.1

- A pressed Toggle or ToggleGroup item is filled like a primary button, in
  light and dark (library.toggle-shows-choice). The stock look used the
  same faint grey for pressed and hover, so the chosen option was hard to
  see. An app that painted its own pressed state on these items removes it.

## 0.2.0

The fixes for the gaps found moving the apps onto the library.

New:

- Seven stock shadcn components (library.form-controls): `NativeSelect`,
  `Slider`, `Toggle`, `ToggleGroup`, `Progress`, `Popover` and
  `RadioGroup`, from the core entry.
- `PHONE_TARGET` and `PHONE_ICON_TARGET` from the core entry, for a control
  the library does not draw, such as a plain link or a list row.
- The phone tab bar ends with a More tab when the app has more than five
  phone items or a `sidebarFooter` (shell.more-tab). More opens a bottom
  sheet with the other phone items, then the sidebar footer, and it is the
  marked tab when one of those items is current. `AppShell` takes
  `moreLabel` (default "More"); `TabBar` takes `footer` and `moreLabel`.
  More than five phone items no longer throws.

Changed behaviour:

- On phones every Button size, Input, SelectTrigger, NativeSelect and
  Toggle is at least 44px tall, and icon buttons and Toggles are at least
  44px wide; Checkbox, Switch, RadioGroup items and the Slider thumb keep
  their drawn size with a 44px tap area. NativeSelect and Input keep 16px
  text on phones, so iOS Safari does not zoom on focus
  (library.phone-controls). Desktop sizes are unchanged.
- Dialog and AlertDialog content is never taller than the screen and
  scrolls inside it; Sheet pads the safe-area insets on the edges it
  touches and scrolls; the Drawer body scrolls instead of cutting off
  (library.overlay-fits).
- `CardTitle` and `EmptyTitle` render `<h2>` with the same look
  (library.titles-are-headings). For a page's main title, pass
  `aria-level={1}`; do not put an `<h1>` inside.
- The More sheet and the sidebar's own phone sheet close when a link in
  them is followed (shell.phone-menu-closes).
- The page box pads the top safe-area inset on phones, and a page shorter
  than the screen does not scroll (shell.safe-areas). The page box can
  shrink below its content's width, and `PageHeader` wraps its actions under
  the title on narrow screens (shell.no-sideways-scroll).
- `ui-guard` finds colours inside arbitrary values with underscores, such as
  `shadow-[0_1px_2px_rgb(0_0_0/0.1)]`, and its local-copy check counts only
  React components, so a class, enum or type with a library name passes.
  A `url(#id)` reference, such as `fill-[url(#grad)]`, is not a colour.

What an app removes when it takes 0.2 (adopt.no-workarounds):

- Its own More page or menu for navigation that did not fit the tab bar:
  list every item in `nav`, and keep `phone: false` only for items that
  belong on desktop alone.
- Safe-area padding on `<body>`, the app root or the sidebar wrapper. Sticky
  bars keep their `top-[env(safe-area-inset-top)]` offset: the document
  scrolls, so the page's top padding does not move where they stick.
- `max-md:min-h-11`, `max-md:min-w-11` or `PHONE_TARGET` on library
  Buttons, Inputs, SelectTriggers and `buttonVariants` links.
- `role="heading"` or an inner `<h2>` on `CardTitle` and `EmptyTitle`.
- A hand-styled `<select>`: use `NativeSelect`.
- Raw colours the new guard finds: move them to theme variables.

## 0.1.2

- `NavItem.phoneActive`: the tab bar's current item when it differs from
  the sidebar's. On a page whose own item has `phone: false`, set it on the
  phone tab that leads there; the sidebar then marks only the page's item.
  Before, an app had to mark both items `active`, and the sidebar showed
  two current items (shell.phone-tab-marks-page).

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
