import type { ReactNode } from "react";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarHeader,
	SidebarInset,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarProvider,
	SidebarRail,
	SidebarTrigger,
} from "../components/ui/sidebar.js";
import { Toaster } from "../components/ui/sonner.js";
import type { LinkComponent, NavItem } from "./nav.js";
import { TabBar } from "./tab-bar.js";

/**
 * The tab bar's height (shell.toast-clears-tabbar): 4rem plus the home
 * indicator's safe area below md, 0 from md up, where there is no tab bar.
 * Written out in full so Tailwind finds the classes.
 */
const TABBAR_HEIGHT =
	"[--ui-tabbar-height:calc(4rem+env(safe-area-inset-bottom))] md:[--ui-tabbar-height:0px]";

/**
 * The page box's classes. The bottom padding clears the tab bar; the top
 * padding clears the notch on phones (shell.safe-areas). Both are padding
 * inside the box, which the min-h-svh wrapper stretches, so a short page
 * stays one screen tall; apps must not pad <body> for the insets. min-w-0 lets wide content, such as a
 * table, scroll inside the page instead of widening it
 * (shell.no-sideways-scroll).
 */
const INSET =
	"min-w-0 pb-(--ui-tabbar-height) max-md:pt-[env(safe-area-inset-top)]";

/**
 * The app's frame. One nav list feeds a sidebar that collapses to icons on
 * desktop and a bottom tab bar on phones; CSS breakpoints pick the view, so
 * the first frame is right on every device (shell.no-layout-flash). It
 * renders the Toaster with its bottom offset above the tab bar; do not
 * render another Toaster inside it.
 *
 * The root carries `data-app-root`, which the theme isolates for Base UI on
 * iOS. The Toaster sits outside it: Sonner does not portal, so inside the
 * isolated root it would paint under dialogs and sheets, which Base UI
 * portals to <body>. A `display: contents` frame around both sets the tab
 * bar variable without adding a box or a stacking context.
 */
export function AppShell({
	appName,
	nav,
	LinkComponent,
	sidebarFooter,
	moreLabel,
	defaultOpen = true,
	children,
}: {
	/** Shown at the top of the sidebar; hidden when it is collapsed. */
	appName: ReactNode;
	nav: NavItem[];
	LinkComponent: LinkComponent;
	/**
	 * The bottom of the sidebar, for example the account menu or ModeSwitch.
	 * On phones it sits at the end of the More tab's sheet (shell.more-tab).
	 */
	sidebarFooter?: ReactNode;
	/** The phone tab bar's More tab label and sheet title. Default "More". */
	moreLabel?: string;
	/** Whether the desktop sidebar starts expanded. */
	defaultOpen?: boolean;
	children: ReactNode;
}) {
	return (
		<div className={`contents ${TABBAR_HEIGHT}`}>
			<SidebarProvider data-app-root="" defaultOpen={defaultOpen}>
				<Sidebar collapsible="icon">
					<SidebarHeader className="flex-row items-center justify-between">
						<span className="truncate px-2 font-heading font-semibold group-data-[collapsible=icon]:hidden">
							{appName}
						</span>
						<SidebarTrigger />
					</SidebarHeader>
					<SidebarContent>
						<SidebarGroup>
							<SidebarMenu>
								{nav.map((item) => (
									<SidebarMenuItem key={item.to}>
										<SidebarMenuButton
											isActive={item.active === true}
											tooltip={item.label}
											render={
												<LinkComponent
													to={item.to}
													aria-current={item.active ? "page" : undefined}
												/>
											}
										>
											<item.icon aria-hidden="true" />
											<span>{item.label}</span>
										</SidebarMenuButton>
									</SidebarMenuItem>
								))}
							</SidebarMenu>
						</SidebarGroup>
					</SidebarContent>
					{sidebarFooter ? (
						<SidebarFooter>{sidebarFooter}</SidebarFooter>
					) : null}
					<SidebarRail />
				</Sidebar>
				<SidebarInset className={INSET}>{children}</SidebarInset>
				<TabBar
					items={nav}
					LinkComponent={LinkComponent}
					footer={sidebarFooter}
					moreLabel={moreLabel}
				/>
			</SidebarProvider>
			<Toaster
				offset={{ bottom: "calc(var(--ui-tabbar-height) + 24px)" }}
				mobileOffset={{ bottom: "calc(var(--ui-tabbar-height) + 16px)" }}
			/>
		</div>
	);
}
