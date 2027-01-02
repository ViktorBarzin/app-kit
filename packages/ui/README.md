# @viktorbarzin/ui

The shared component library for apps on the default stack
([specs/001-ui](../../specs/001-ui/spec.md)):

- the stock shadcn components, style `base-nova` on Base UI primitives,
  copied unmodified except for the changes listed below;
- `theme.css`: shadcn's neutral tokens for light and dark, the Geist font
  served by the app itself, and the variants and keyframes the components use;
- one colour-mode mechanism: light, dark or the device's mode, remembered
  per app and applied before the first paint;
- charts (Recharts) and a sorting, paging data table (TanStack Table v9) on
  their own entries, so pages without them do not load those libraries.

## Entries

| Import | Contents |
|---|---|
| `@viktorbarzin/ui` | the components, `Toaster` and `toast`, `cn`, `PHONE_TARGET`, `PHONE_ICON_TARGET` |
| `@viktorbarzin/ui/mode` | `colorModeScript`, `useColorMode`, `setColorMode`, `ModeSwitch`, `COLOR_MODE_STORAGE_KEY` |
| `@viktorbarzin/ui/patterns` | the Page patterns: `Dashboard`, `StatCard`, `ListDetail`, `SettingsPage`, `SettingsSection`, `DeleteArea`, `SignInPage`, `RequestAccessPage`, `WaitingPage`, `EmptyState`, `NotFound` |
| `@viktorbarzin/ui/chart` | shadcn `chart`; needs the `recharts` peer |
| `@viktorbarzin/ui/data-table` | `DataTable`, `DataTableColumnHeader`, `createDataTableColumnHelper`; needs the `@tanstack/react-table` peer |
| `@viktorbarzin/ui/theme.css` | tokens, `@theme inline`, the `dark` variant, base layer, Geist, `@source` |
| bin `ui-guard` | the app check for local component copies and raw colours |

Peers: `react` and `react-dom` ^19.2, `tailwindcss` ^4.1; `recharts` ^3 and
`@tanstack/react-table` ^9 are optional.

## App wiring

The app's stylesheet imports the theme after Tailwind, then sets any token it
overrides. `theme.css` holds `@source "./"`, so the app's Tailwind build also
scans this package's built files for their classes. Keep the overrides in
the app's `src/theme.css`, imported after the library's theme: it is the one
file where `ui-guard` allows colour values.
A file the theme cannot reach (another site's shadow root, a canvas or 3D
scene, a test fixture's image) may hold colours when it says why in a
comment: `// ui-guard: allow-colours <reason>`.

```css
@import "tailwindcss";
@import "@viktorbarzin/ui/theme.css";

/* overrides, if any */
:root {
	--primary: oklch(0.55 0.2 30);
	--radius: 0.5rem;
	--font-sans: "Inter Variable", sans-serif;
}
```

The root route puts `colorModeScript` in an inline `<script>` in `<head>`,
before the stylesheet paints, marks the app's root element with
`data-app-root`, and renders one `<Toaster />`:

```tsx
import { colorModeScript } from "@viktorbarzin/ui/mode";
import { Toaster } from "@viktorbarzin/ui";

<html lang="en" suppressHydrationWarning>
	<head>
		<script dangerouslySetInnerHTML={{ __html: colorModeScript }} />
	</head>
	<body>
		<div data-app-root>{children}</div>
		<Toaster />
	</body>
</html>;
```

`suppressHydrationWarning` on `<html>` is needed because the script sets
`data-theme` before React hydrates.

An app inside `AppShell` leaves out the wrapper and the Toaster: the shell
carries `data-app-root` and renders the one Toaster (the template's
`__root.tsx` shows this).

Each `NavItem` sets `active` on the current page's item. A page whose item
has `phone: false` (sidebar only) also sets `phoneActive: true` on the tab
that leads there, so the tab bar marks that tab and the sidebar marks only
the page's own item.

The tab bar holds five tabs. With more than five phone items, or a
`sidebarFooter`, it shows the first four and a More tab (label
`moreLabel`, default "More"). More opens a sheet with the other phone items
and then the sidebar footer, and it is the marked tab when one of those
items is current. A link followed in that sheet, or in the sidebar's own
phone sheet, closes it. Keep `phone: false` only for items that belong on
desktop alone.

The shell clears the phone's notch and home indicator itself: do not pad
`<body>`, the app root or the sidebar wrapper for the safe-area insets. The
document scrolls, so a sticky bar sticks at the top of the screen: keep its
`top-[env(safe-area-inset-top)]` offset. A page shorter than the screen
does not scroll, and the page box can shrink below its content's width, so
a wide table scrolls inside the page.

## Components

Every shadcn component in the core entry: alert, alert dialog, avatar,
badge, breadcrumb, button, card, checkbox, dialog, drawer, dropdown menu,
empty, field, input, label, native select, popover, progress, radio group,
select, separator, sheet, sidebar, skeleton, slider, sonner, spinner,
switch, table, tabs, textarea, toggle, toggle group and tooltip.

- On phones, below md, every button and form control the library draws is
  at least 44px tall, and icon buttons are 44px square. For a control the
  library does not draw, such as a plain link or a list row, add
  `PHONE_TARGET` (or `PHONE_ICON_TARGET` for a square icon) to its classes.
- `CardTitle` and `EmptyTitle` are `<h2>`. For a page's main title pass
  `aria-level={1}`; do not nest another heading inside.
- Use `NativeSelect` for a plain choice on phones: it opens the phone's own
  picker. `Select` draws its own list.
- A link styled as a button is the app's link with `buttonVariants()` as
  its class, for example
  `<LinkComponent to="/x" className={buttonVariants()}>`. Base UI's
  `<Button render={<a />} nativeButton={false}>` gives the `<a>`
  `role="button"`, so a screen reader and a test looking for a link do not
  find it.

## Colour mode

- No `data-theme` on `<html>`: the page follows the device through
  `prefers-color-scheme`.
- `data-theme="light"` or `"dark"`: the person's choice. `setColorMode` and
  `ModeSwitch` write it and store it in `localStorage` under
  `COLOR_MODE_STORAGE_KEY`; choosing the device mode removes both.
- Blocked storage: the choice holds for the page, and the next visit follows
  the device.
- The `dark:` variant matches both a dark choice and a dark device with no
  choice. `useColorMode()` returns `{ choice, resolved, setChoice }`; the
  `Toaster` takes `resolved`, so toasts follow the app's mode.

## Theme

Token values are shadcn's neutral base colour as `shadcn init` (CLI 4.24.1,
style `base-nova`) wrote them on 2026-12-28, identical to the registry's
`colors/neutral.json` key `cssVarsV4`. The dark values appear twice in
`theme.css`, for a dark choice and for a dark device; a test keeps the two
blocks equal. Colours and `--radius` are plain custom properties and
`--font-sans` is a non-inline theme variable, so an app overrides any of them
after the import with no rebuild of this package.

The base layer sets `body { position: relative }` and
`[data-app-root] { isolation: isolate }`, which Base UI needs for popups and
their backdrops on iOS 26 Safari.

## Page patterns

Each pattern takes the app's data, its copy as props with English defaults,
and the app's router link as `LinkComponent` where it links inside the app.

- `Dashboard` takes `stats` and the chart and table as slots, so the
  patterns entry loads neither Recharts nor TanStack Table.
- `ListDetail` keeps the selection in the app's URL: each item links to
  `itemTo(item)` and the app passes `selectedId`. Below md, CSS shows the list
  alone, or the detail alone with a back link to `backTo`.
- `SettingsPage` passes the form's `FormData` to `onSave` and shows a toast
  when the promise settles; it needs the Toaster that `AppShell` renders.
  `DeleteArea` confirms in an alert dialog and stays open with the reason
  when `onDelete` rejects.
- `SignInPage`, `RequestAccessPage` and `WaitingPage` sit outside the shell
  and carry `data-app-root`. Sign-in and sign-out are plain `href`s, because
  they are server routes that need a document load. `WaitingPage` prints
  `requestedAt` as a UTC date, so the server and the browser agree.
- Every control a pattern draws is at least 44px tall below md. Library
  components the app passes in already are; anything else the app draws
  takes `PHONE_TARGET`.

## Changes to stock

`src/components/ui/*.tsx` and `src/hooks/use-mobile.ts` are what
`shadcn add` (CLI 4.24.1, style `base-nova`) writes; Biome does not format
them, so `shadcn add --overwrite` can refresh them and the diff shows only
upstream changes. Every difference from that output, each marked in the
file with a comment naming its requirement, so a refresh keeps it:

| File | Change | Why |
|---|---|---|
| all | `@/components/ui/<name>` imports became `./<name>.js`; `@/hooks/use-mobile` became `../../hooks/use-mobile.js` | the package builds with `tsc` and NodeNext resolution, with no path alias |
| `button.tsx`, `input.tsx`, `select.tsx`, `native-select.tsx`, `toggle.tsx`, `checkbox.tsx`, `switch.tsx` | `max-md:min-h-11` on each button size and control, `max-md:min-w-11` on icon sizes; Checkbox and Switch grow their invisible tap area instead | library.phone-controls |
| `dialog.tsx`, `alert-dialog.tsx`, `sheet.tsx`, `drawer.tsx` | a maximum height inside the screen and the safe-area insets, with the content scrolling | library.overlay-fits |
| `card.tsx`, `empty.tsx` | `CardTitle` and `EmptyTitle` render `<h2>` | library.titles-are-headings |
| `sidebar.tsx` | the phone sheet closes on a click on a link in it, and drops `p-0`, which removed the sheet's safe-area padding | shell.phone-menu-closes, shell.safe-areas |
| `sonner.tsx` | `useTheme()` from `next-themes` replaced by `useColorMode()` from `../../mode/color-mode.js`, and `theme={resolved}` | stock reads next-themes, which no app here provides, so toasts followed the device instead of the app's choice (mode.toasts-follow) |

Not copied from stock: `shadcn/tailwind.css`. `theme.css` holds the parts
the components use (the `data-*` state variants and `no-scrollbar`) and
imports `tw-animate-css`; `src/theme.test.ts` fails when a component uses a
variant or animation that the theme does not define.

The stock files import `cn` from the `cn` package, shadcn's compiled
replacement for `clsx` with `tailwind-merge`; `src/lib/utils.ts` re-exports it.

## Development

```sh
bun run build                 # tsc -b, then copies src/theme.css to dist/
bun test packages/ui          # from the repo root
```

DOM tests import `src/testdata/dom.ts` for its side effect before anything
else: Base UI and React DOM look for `document` when they load.
