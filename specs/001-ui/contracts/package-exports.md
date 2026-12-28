# Contract: `@viktorbarzin/ui` exports

| Subpath | Contents |
|---|---|
| `@viktorbarzin/ui` | stock components (button, input, textarea, label, card, badge, alert, separator, skeleton, spinner, avatar, switch, checkbox, tabs, tooltip, select, dropdown-menu, dialog, alert-dialog, sheet, drawer, field, empty, table, sidebar, breadcrumb), `Toaster` and `toast`, `cn` |
| `@viktorbarzin/ui/shell` | `AppShell`, `TabBar`, `PageHeader`, `NavItem` type |
| `@viktorbarzin/ui/patterns` | `Dashboard`, `StatCard`, `ListDetail`, `SettingsPage`, `SettingsSection`, `DeleteArea`, `SignInPage`, `RequestAccessPage`, `WaitingPage`, `EmptyState`, `NotFound` |
| `@viktorbarzin/ui/mode` | `colorModeScript` (string for an inline `<script>` in `<head>`), `useColorMode`, `ModeSwitch` |
| `@viktorbarzin/ui/chart` | shadcn `chart` (Recharts); optional peer |
| `@viktorbarzin/ui/data-table` | `DataTable` with sorting and pagination (TanStack Table v9); optional peer |
| `@viktorbarzin/ui/theme.css` | tokens, `@theme inline`, dark variant, base layer, Geist, `@source` |
| bin `ui-guard` | see [ui-guard.md](ui-guard.md) |

Rules:

- Component names and props match shadcn's base-nova files; a prop change is a minor bump
  while 0.x.
- Links: patterns and shell take `LinkComponent`; stock components take Base UI `render`.
- No export imports `@tanstack/react-start` or `@tanstack/react-router`.

App wiring (template `__root.tsx` and `styles.css`):

```css
@import "tailwindcss";
@import "@viktorbarzin/ui/theme.css";
/* app overrides, if any */
:root { --primary: oklch(0.55 0.2 30); }
```
