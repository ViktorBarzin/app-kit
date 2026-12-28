# Data model: Component library

The library holds no server data. These are the shapes an app passes in or the browser keeps.

## Theme

- Light set on `:root`, dark set on `:root[data-theme="dark"]` and on `:root` under
  `prefers-color-scheme: dark` when `data-theme` is unset.
- Tokens: shadcn's full set (`background`, `foreground`, `card`, `card-foreground`, `popover`,
  `popover-foreground`, `primary`, `primary-foreground`, `secondary`, `secondary-foreground`,
  `muted`, `muted-foreground`, `accent`, `accent-foreground`, `destructive`, `border`, `input`,
  `ring`, `chart-1`..`chart-5`, `sidebar*`), plus `radius`, `font-sans`, `font-heading`,
  `font-mono`.
- Rule: an app overrides any token after the library's CSS; it adds no new colour literals
  elsewhere (guard.no-raw-colours).
- Default text pairs meet WCAG AA (theme.contrast-defaults).

## Navigation item

| Field | Type | Rule |
|---|---|---|
| `label` | string | shown in the sidebar and the tab bar |
| `icon` | component | lucide or app icon |
| `to` | string | passed to the app's link component |
| `active` | boolean, optional | the app decides; the library does not read the URL |
| `phone` | boolean, default true | false keeps an item out of the tab bar (sidebar only); at most 5 phone items |

One array feeds both views (shell.one-nav-list).

## Colour mode choice

- Values: `light`, `dark`, `system`. Default `system`.
- Stored in `localStorage` under one fixed key per origin; unreadable storage means `system`.
- Applied before first paint by the inline script (mode.no-flash).

## Page pattern inputs

- All patterns take `LinkComponent` (the app's router link) where they render links.
- Dashboard: `stats[]` (label, value, change, note), a chart slot, table columns and rows.
- List and detail: items, filter options, selected id, `renderItem`, `renderDetail`, back link
  for phone.
- Settings: sections of fields (as children), `onSave` (returns a promise; toast on resolve or
  reject), delete area (label, confirm text, `onDelete`).
- Account pages: app name, one-line description, action handler or href; request access takes
  `onRequest(note)`; waiting takes optional `requestedAt`.
- Empty state and not found: title, text, action.
