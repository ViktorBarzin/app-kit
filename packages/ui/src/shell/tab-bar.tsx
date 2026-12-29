import { cn } from "../lib/utils.js";
import { type LinkComponent, MAX_PHONE_ITEMS, type NavItem } from "./nav.js";

/**
 * The phone navigation: a bottom bar of the nav items whose `phone` is not
 * false. CSS hides it from md up, so the server's markup is right on every
 * device (shell.no-layout-flash). Its height is var(--ui-tabbar-height),
 * which AppShell sets; it pads the home indicator's safe area.
 */
export function TabBar({
	items,
	LinkComponent,
	className,
}: {
	items: NavItem[];
	LinkComponent: LinkComponent;
	className?: string;
}) {
	const phoneItems = items.filter((item) => item.phone !== false);
	if (phoneItems.length > MAX_PHONE_ITEMS) {
		throw new Error(
			`TabBar: at most ${MAX_PHONE_ITEMS} phone items, got ${phoneItems.length}; set phone: false on the rest to keep them in the sidebar only`,
		);
	}
	return (
		<nav
			aria-label="Main"
			data-slot="tab-bar"
			className={cn(
				"fixed inset-x-0 bottom-0 z-40 h-(--ui-tabbar-height) border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden",
				className,
			)}
		>
			<ul className="flex h-full">
				{phoneItems.map(({ phoneActive, ...item }) => {
					const current = phoneActive ?? item.active;
					return (
						<li key={item.to} className="flex flex-1">
							<LinkComponent
								to={item.to}
								aria-current={current ? "page" : undefined}
								data-active={current ? "" : undefined}
								className="flex min-h-11 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring data-active:text-foreground"
							>
								<item.icon aria-hidden="true" className="size-5" />
								<span>{item.label}</span>
							</LinkComponent>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
