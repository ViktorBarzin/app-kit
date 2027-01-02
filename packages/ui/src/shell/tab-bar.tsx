import { EllipsisIcon } from "lucide-react";
import { type MouseEvent, type ReactNode, useState } from "react";
import {
	Sheet,
	SheetContent,
	SheetHeader,
	SheetTitle,
} from "../components/ui/sheet.js";
import { cn } from "../lib/utils.js";
import { type LinkComponent, MAX_PHONE_ITEMS, type NavItem } from "./nav.js";

const TAB_CLASS =
	"flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring data-active:text-foreground";

/** A tab's label: one line, cut with an ellipsis when it does not fit. */
const LABEL_CLASS = "max-w-full truncate px-1";

const isCurrent = (item: NavItem) => (item.phoneActive ?? item.active) === true;

/**
 * Splits the phone items into the tabs and the More sheet's items
 * (shell.more-tab). With more than MAX_PHONE_ITEMS phone items, or a footer,
 * the bar holds the first MAX_PHONE_ITEMS - 1 and a More tab; otherwise every
 * phone item is a tab and there is no More tab (`more` is null).
 */
function splitPhoneItems(
	items: NavItem[],
	hasFooter: boolean,
): { tabs: NavItem[]; more: NavItem[] | null } {
	const phoneItems = items.filter((item) => item.phone !== false);
	if (phoneItems.length <= MAX_PHONE_ITEMS && !hasFooter) {
		return { tabs: phoneItems, more: null };
	}
	return {
		tabs: phoneItems.slice(0, MAX_PHONE_ITEMS - 1),
		more: phoneItems.slice(MAX_PHONE_ITEMS - 1),
	};
}

/**
 * The phone navigation: a bottom bar of the nav items whose `phone` is not
 * false. CSS hides it from md up, so the server's markup is right on every
 * device (shell.no-layout-flash). Its height is var(--ui-tabbar-height),
 * which AppShell sets; it pads the home indicator's safe area.
 *
 * When the phone items do not fit or there is a footer, the last tab is More:
 * a bottom sheet with the other phone items and then the footer
 * (shell.more-tab). Following a link in the sheet closes it
 * (shell.phone-menu-closes).
 */
export function TabBar({
	items,
	LinkComponent,
	footer,
	moreLabel = "More",
	className,
}: {
	items: NavItem[];
	LinkComponent: LinkComponent;
	/** Shown at the end of the More sheet, for example the sidebar footer. */
	footer?: ReactNode;
	/** The More tab's label and the sheet's title. */
	moreLabel?: string;
	className?: string;
}) {
	const [open, setOpen] = useState(false);
	const { tabs, more } = splitPhoneItems(items, footer != null);
	const moreCurrent = more?.some(isCurrent) === true;
	const closeOnLink = (event: MouseEvent) => {
		if (event.target instanceof Element && event.target.closest("a[href]")) {
			setOpen(false);
		}
	};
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
				{tabs.map((item) => {
					const current = isCurrent(item) && !moreCurrent;
					return (
						<li key={item.to} className="flex min-w-0 flex-1">
							<LinkComponent
								to={item.to}
								aria-current={current ? "page" : undefined}
								data-active={current ? "" : undefined}
								className={TAB_CLASS}
							>
								<item.icon aria-hidden="true" className="size-5 shrink-0" />
								<span className={LABEL_CLASS}>{item.label}</span>
							</LinkComponent>
						</li>
					);
				})}
				{more ? (
					<li className="flex min-w-0 flex-1">
						<button
							type="button"
							data-slot="tab-bar-more"
							aria-haspopup="dialog"
							aria-expanded={open}
							aria-current={moreCurrent ? "page" : undefined}
							data-active={moreCurrent ? "" : undefined}
							onClick={() => setOpen(true)}
							className={TAB_CLASS}
						>
							<EllipsisIcon aria-hidden="true" className="size-5 shrink-0" />
							<span className={LABEL_CLASS}>{moreLabel}</span>
						</button>
					</li>
				) : null}
			</ul>
			{more ? (
				<Sheet open={open} onOpenChange={setOpen}>
					<SheetContent
						side="bottom"
						data-slot="tab-bar-more-sheet"
						className="gap-0 pb-[env(safe-area-inset-bottom)]"
						onClick={closeOnLink}
					>
						<SheetHeader>
							<SheetTitle>{moreLabel}</SheetTitle>
						</SheetHeader>
						{more.length > 0 ? (
							<ul className="flex flex-col px-2 pb-2">
								{more.map((item) => {
									const current = isCurrent(item);
									return (
										<li key={item.to}>
											<LinkComponent
												to={item.to}
												aria-current={current ? "page" : undefined}
												data-active={current ? "" : undefined}
												className="flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-active:bg-accent data-active:text-accent-foreground"
											>
												<item.icon
													aria-hidden="true"
													className="size-5 shrink-0"
												/>
												<span className="min-w-0 truncate">{item.label}</span>
											</LinkComponent>
										</li>
									);
								})}
							</ul>
						) : null}
						{footer != null ? (
							<div data-slot="tab-bar-more-footer" className="border-t p-2">
								{footer}
							</div>
						) : null}
					</SheetContent>
				</Sheet>
			) : null}
		</nav>
	);
}
