/**
 * @viktorbarzin/ui/patterns: the Page patterns. They take the app's data,
 * copy and router link (`LinkComponent`) as props and import no router
 * (library.no-router-import). Dashboard takes its chart and table as slots,
 * so this entry loads neither Recharts nor TanStack Table.
 */
export {
	EmptyState,
	NotFound,
	RequestAccessPage,
	SignInPage,
	WaitingPage,
} from "./account.js";
export { Dashboard, type Stat, StatCard } from "./dashboard.js";
export {
	ListDetail,
	type ListDetailLabels,
	type ListFilter,
} from "./list-detail.js";
export { DeleteArea, SettingsPage, SettingsSection } from "./settings.js";
