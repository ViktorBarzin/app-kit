import type { AnchorHTMLAttributes, ComponentType, SVGProps } from "react";

/**
 * One navigation item. The app passes one array of these to AppShell; the
 * sidebar shows every item and the tab bar shows those with `phone` unset
 * or true (shell.one-nav-list).
 */
export type NavItem = {
	/** Shown in the sidebar and the tab bar. */
	label: string;
	/** A lucide or app icon. */
	icon: ComponentType<SVGProps<SVGSVGElement>>;
	/** The destination, passed to the app's LinkComponent. */
	to: string;
	/** The app decides which item is current; the library does not read the URL. */
	active?: boolean;
	/**
	 * The tab bar's current item, when it differs from the sidebar's: on a
	 * page whose own item has `phone: false`, set it on the phone tab that
	 * leads there (shell.phone-tab-marks-page). Default: `active`.
	 */
	phoneActive?: boolean;
	/** false keeps the item out of the tab bar. Default true; at most 5 phone items. */
	phone?: boolean;
};

/**
 * The app's router link, for example TanStack Router's `Link`. It must render
 * an anchor and pass on the props it gets (className, children, aria and
 * data attributes, ref), so the library never imports the router.
 */
export type LinkComponent = ComponentType<
	{ to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">
>;

/** The most items the phone tab bar holds. */
export const MAX_PHONE_ITEMS = 5;

/**
 * The CSS variable holding the tab bar's height: the bar plus the home
 * indicator's safe area below md, 0 from md up. The page content and the
 * toasts use it to stay clear of the bar (shell.toast-clears-tabbar).
 */
export const TABBAR_HEIGHT_VAR = "--ui-tabbar-height";
