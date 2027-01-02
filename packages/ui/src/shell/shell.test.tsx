import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { compile } from "@tailwindcss/node";
import {
	act,
	fireEvent,
	render,
	waitFor,
	within,
} from "@testing-library/react";
import {
	BellIcon,
	HomeIcon,
	InboxIcon,
	SettingsIcon,
	StarIcon,
	UserIcon,
} from "lucide-react";
import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { toast } from "sonner";
import { SidebarTrigger } from "../components/ui/sidebar.js";
import { withDom } from "../testdata/dom.js";
import {
	AppShell,
	type LinkComponent,
	type NavItem,
	PageHeader,
} from "./index.js";

withDom();

/** Stands in for the app's router link: a plain anchor that forwards props. */
const Link: LinkComponent = ({ to, ...props }) => <a href={to} {...props} />;

const nav: NavItem[] = [
	{ label: "Home", icon: HomeIcon, to: "/", active: true },
	{ label: "Inbox", icon: InboxIcon, to: "/inbox" },
	{ label: "Account", icon: UserIcon, to: "/account" },
	{ label: "Settings", icon: SettingsIcon, to: "/settings", phone: false },
];

function shell(props: Partial<ComponentProps<typeof AppShell>> = {}) {
	return (
		<AppShell appName="Example" nav={nav} LinkComponent={Link} {...props}>
			<PageHeader title="Home" description="Everything at a glance" />
		</AppShell>
	);
}

const sidebar = (root: HTMLElement) =>
	root.querySelector<HTMLElement>('[data-slot="sidebar"]');
const tabBar = (root: HTMLElement) =>
	root.querySelector<HTMLElement>('[data-slot="tab-bar"]');
const links = (el: HTMLElement | null) =>
	[...(el?.querySelectorAll("a") ?? [])].map((a) => ({
		label: a.textContent,
		href: a.getAttribute("href"),
	}));

/** The CSS Tailwind generates for the given classes, with the theme loaded. */
async function cssFor(classes: string[]): Promise<string> {
	const tw = await compile(
		'@import "tailwindcss";\n@import "../theme.css";\n',
		{ base: join(import.meta.dir), onDependency() {} },
	);
	return tw.build(classes);
}

describe("app shell", () => {
	test("shell.sidebar-desktop: the sidebar holds the nav items, collapses to icons and expands again", () => {
		const view = render(shell());
		const side = sidebar(view.container);
		expect(side).not.toBeNull();
		expect(side?.className).toContain("md:block");
		expect(side?.getAttribute("data-state")).toBe("expanded");
		const home = within(side as HTMLElement).getByRole("link", {
			name: "Home",
		});
		expect(home.getAttribute("aria-current")).toBe("page");
		expect(home.hasAttribute("data-active")).toBe(true);
		const toggle = view.container.querySelector(
			'[data-slot="sidebar-trigger"]',
		) as HTMLElement;
		fireEvent.click(toggle);
		expect(side?.getAttribute("data-state")).toBe("collapsed");
		expect(side?.getAttribute("data-collapsible")).toBe("icon");
		fireEvent.click(toggle);
		expect(side?.getAttribute("data-state")).toBe("expanded");
	});

	test("shell.tabbar-phone: the tab bar shows phone items with 44px targets, clear of the home indicator", () => {
		const view = render(shell());
		const bar = tabBar(view.container) as HTMLElement;
		expect(bar.tagName).toBe("NAV");
		expect(bar.className).toContain("md:hidden");
		expect(bar.className).toContain("bottom-0");
		expect(bar.className).toContain("pb-[env(safe-area-inset-bottom)]");
		const items = within(bar).getAllByRole("link");
		expect(items.map((a) => a.textContent)).toEqual([
			"Home",
			"Inbox",
			"Account",
		]);
		for (const a of items) expect(a.className).toContain("min-h-11");
		expect(items[0]?.getAttribute("aria-current")).toBe("page");
		expect(items[1]?.hasAttribute("aria-current")).toBe(false);
	});

	test("shell.phone-tab-marks-page: a page reached only from the sidebar marks its own item there and its phone tab in the tab bar", () => {
		const onSettings: NavItem[] = [
			{ label: "Home", icon: HomeIcon, to: "/" },
			{ label: "Account", icon: UserIcon, to: "/account", phoneActive: true },
			{
				label: "Settings",
				icon: SettingsIcon,
				to: "/settings",
				active: true,
				phone: false,
			},
		];
		const view = render(shell({ nav: onSettings }));
		const current = (el: HTMLElement | null) =>
			[...(el?.querySelectorAll('[aria-current="page"]') ?? [])].map(
				(a) => a.textContent,
			);
		expect(current(sidebar(view.container))).toEqual(["Settings"]);
		expect(current(tabBar(view.container))).toEqual(["Account"]);
	});

	test("shell.more-tab: more than five phone items puts the rest in a More sheet, phone: false items stay out", async () => {
		const many: NavItem[] = [
			...Array.from({ length: 6 }, (_, i) => ({
				label: `Item ${i}`,
				icon: HomeIcon,
				to: `/${i}`,
			})),
			{ label: "Hidden", icon: StarIcon, to: "/hidden", phone: false },
		];
		const view = render(shell({ nav: many }));
		const bar = tabBar(view.container) as HTMLElement;
		expect(
			within(bar)
				.getAllByRole("link")
				.map((a) => a.textContent),
		).toEqual(["Item 0", "Item 1", "Item 2", "Item 3"]);
		const more = within(bar).getByRole("button", { name: "More" });
		expect(more.className).toContain("min-h-11");
		expect(more.querySelector("svg")).not.toBeNull();
		fireEvent.click(more);
		const sheet = await view.findByRole("dialog");
		const rows = within(sheet).getAllByRole("link");
		expect(rows.map((a) => a.textContent)).toEqual(["Item 4", "Item 5"]);
		for (const a of rows) expect(a.className).toContain("min-h-11");
		expect(within(sheet).queryByText("Hidden")).toBeNull();
	});

	test("shell.more-tab: a sidebar footer puts More in the tab bar with the footer in its sheet, under a custom label", async () => {
		const view = render(
			shell({
				sidebarFooter: <button type="button">Sign out</button>,
				moreLabel: "Menu",
			}),
		);
		const bar = tabBar(view.container) as HTMLElement;
		expect(
			within(bar)
				.getAllByRole("link")
				.map((a) => a.textContent),
		).toEqual(["Home", "Inbox", "Account"]);
		fireEvent.click(within(bar).getByRole("button", { name: "Menu" }));
		const sheet = await view.findByRole("dialog");
		expect(
			within(sheet).getByRole("button", { name: "Sign out" }),
		).toBeDefined();
		expect(within(sheet).queryAllByRole("link")).toEqual([]);
	});

	test("shell.more-tab: without overflow or footer the tab bar has no More tab", () => {
		const view = render(shell());
		const bar = tabBar(view.container) as HTMLElement;
		expect(within(bar).queryByRole("button")).toBeNull();
		expect(within(bar).getAllByRole("link").length).toBe(3);
	});

	test("shell.more-tab: More is the marked tab when an item in its sheet is current", async () => {
		const onLast: NavItem[] = Array.from({ length: 6 }, (_, i) => ({
			label: `Item ${i}`,
			icon: BellIcon,
			to: `/${i}`,
			// Item 0 carries phoneActive too; More must win and be the only mark.
			active: i === 5,
			phoneActive: i === 0 ? true : undefined,
		}));
		const view = render(shell({ nav: onLast }));
		const bar = tabBar(view.container) as HTMLElement;
		const marked = [...bar.querySelectorAll('[aria-current="page"]')];
		expect(marked.map((el) => el.textContent)).toEqual(["More"]);
		const more = within(bar).getByRole("button", { name: "More" });
		expect(more.hasAttribute("data-active")).toBe(true);
		expect(bar.querySelectorAll("[data-active]").length).toBe(1);
		fireEvent.click(more);
		const sheet = await view.findByRole("dialog");
		const row = within(sheet).getByRole("link", { name: "Item 5" });
		expect(row.getAttribute("aria-current")).toBe("page");
	});

	test("shell.phone-menu-closes: following a link in the More sheet closes it", async () => {
		const many: NavItem[] = Array.from({ length: 6 }, (_, i) => ({
			label: `Item ${i}`,
			icon: HomeIcon,
			to: `/${i}`,
		}));
		const view = render(
			shell({ nav: many, sidebarFooter: <a href="/account">Account</a> }),
		);
		const bar = tabBar(view.container) as HTMLElement;
		for (const name of ["Item 5", "Account"]) {
			fireEvent.click(within(bar).getByRole("button", { name: "More" }));
			const sheet = await view.findByRole("dialog");
			fireEvent.click(within(sheet).getByRole("link", { name }));
			await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
		}
	});

	test("shell.phone-menu-closes: the sidebar's own phone sheet closes when a nav link in it is followed", async () => {
		const width = window.innerWidth;
		Object.defineProperty(window, "innerWidth", {
			value: 400,
			configurable: true,
		});
		try {
			const view = render(
				<AppShell appName="Example" nav={nav} LinkComponent={Link}>
					<SidebarTrigger data-testid="menu" />
				</AppShell>,
			);
			fireEvent.click(await view.findByTestId("menu"));
			const sheet = await view.findByRole("dialog");
			expect(sheet.getAttribute("data-mobile")).toBe("true");
			fireEvent.click(within(sheet).getByRole("link", { name: "Settings" }));
			await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
		} finally {
			Object.defineProperty(window, "innerWidth", {
				value: width,
				configurable: true,
			});
		}
	});

	test("shell.safe-areas: the sidebar's phone sheet keeps the sheet's safe-area padding", async () => {
		const width = window.innerWidth;
		Object.defineProperty(window, "innerWidth", {
			value: 400,
			configurable: true,
		});
		try {
			const view = render(
				<AppShell appName="Example" nav={nav} LinkComponent={Link}>
					<SidebarTrigger data-testid="menu" />
				</AppShell>,
			);
			fireEvent.click(await view.findByTestId("menu"));
			const sheet = await view.findByRole("dialog");
			const classes = sheet.className.split(" ");
			for (const edge of ["pt", "pr", "pb", "pl"]) {
				expect(
					classes.some((c) => c.startsWith(`${edge}-(--sheet-safe-`)),
				).toBe(true);
			}
		} finally {
			Object.defineProperty(window, "innerWidth", {
				value: width,
				configurable: true,
			});
		}
	});

	test("shell.safe-areas: the page clears the notch on phones and a short page fits the screen", async () => {
		const view = render(shell());
		const wrapper = view.container.querySelector<HTMLElement>(
			'[data-slot="sidebar-wrapper"]',
		) as HTMLElement;
		const main = view.container.querySelector<HTMLElement>(
			'[data-slot="sidebar-inset"]',
		) as HTMLElement;
		const mainClasses = main.className.split(" ");
		expect(mainClasses).toContain("max-md:pt-[env(safe-area-inset-top)]");
		const css = await cssFor(mainClasses);
		const phoneTop =
			/@media \(width < 48rem\)\s*\{\s*[^{}]+\{\s*padding-top: env\(safe-area-inset-top\);/;
		expect(phoneTop.test(css)).toBe(true);
		// The wrapper is the only box holding the screen height; the insets are
		// padding inside the page box (border-box from preflight), which the
		// wrapper stretches, so they never add to 100svh.
		expect(wrapper.className.split(" ")).toContain("min-h-svh");
		expect(main.parentElement).toBe(wrapper);
		expect(mainClasses.some((c) => /^(max-md:|md:)?(min-)?h-/.test(c))).toBe(
			false,
		);
		const preflight = await cssFor([]);
		expect(preflight).toMatch(
			/\*,\s*::after,\s*::before[^{]*\{[^}]*box-sizing: border-box/,
		);
		// No margin on the page box either: margins would add to the height.
		expect(mainClasses.some((c) => /^(max-md:)?m[ty]?-/.test(c))).toBe(false);
	});

	test("shell.safe-areas: the More sheet clears the home indicator", async () => {
		const view = render(shell({ sidebarFooter: <span>Footer</span> }));
		fireEvent.click(
			within(tabBar(view.container) as HTMLElement).getByRole("button", {
				name: "More",
			}),
		);
		const sheet = await view.findByRole("dialog");
		// A bottom Sheet pads the bottom inset itself; no other bottom padding
		// may replace it.
		const classes = sheet.className.split(/\s+/);
		expect(sheet.getAttribute("data-side")).toBe("bottom");
		expect(classes).toContain(
			"[--sheet-safe-bottom:env(safe-area-inset-bottom)]",
		);
		expect(classes.filter((c) => /^pb-/.test(c))).toEqual([
			"pb-(--sheet-safe-bottom)",
		]);
	});

	test("shell.no-sideways-scroll: the page box can shrink below its content's width", () => {
		const view = render(shell());
		const main = view.container.querySelector<HTMLElement>(
			'[data-slot="sidebar-inset"]',
		) as HTMLElement;
		expect(main.className.split(" ")).toContain("min-w-0");
	});

	test("shell.no-sideways-scroll: PageHeader wraps its title and actions on narrow screens", () => {
		const view = render(
			<PageHeader
				title="Averyveryverylongtitlewithnospaces"
				actions={<button type="button">New</button>}
			/>,
		);
		const header = view.container.querySelector(
			'[data-slot="page-header"]',
		) as HTMLElement;
		expect(header.className.split(" ")).toContain("flex-wrap");
		const h1 = view.getByRole("heading", { level: 1 });
		expect(h1.className.split(" ")).toContain("wrap-break-word");
		const titleBox = h1.parentElement as HTMLElement;
		expect(titleBox.className.split(" ")).toEqual(
			expect.arrayContaining(["min-w-0", "basis-3xs", "grow"]),
		);
		const actions = view.getByRole("button", { name: "New" })
			.parentElement as HTMLElement;
		expect(actions.className.split(" ")).toEqual(
			expect.arrayContaining(["flex-wrap", "min-w-0", "max-w-full"]),
		);
	});

	test("shell.tabbar-phone: tab labels stay on one line, cut with an ellipsis", () => {
		const view = render(shell({ sidebarFooter: <span>Footer</span> }));
		const bar = tabBar(view.container) as HTMLElement;
		const tabs = [
			...within(bar).getAllByRole("link"),
			within(bar).getByRole("button", { name: "More" }),
		];
		for (const tab of tabs) {
			expect(tab.className.split(" ")).toContain("min-w-0");
			expect(tab.parentElement?.className.split(" ")).toContain("min-w-0");
			const label = tab.querySelector("span") as HTMLElement;
			expect(label.className.split(" ")).toEqual(
				expect.arrayContaining(["truncate", "max-w-full"]),
			);
		}
	});

	test("shell.one-nav-list: sidebar and tab bar show the same items from one list", () => {
		const view = render(shell());
		const inSidebar = links(sidebar(view.container));
		const inTabBar = links(tabBar(view.container));
		expect(inSidebar).toEqual(nav.map((n) => ({ label: n.label, href: n.to })));
		expect(inTabBar).toEqual(
			nav
				.filter((n) => n.phone !== false)
				.map((n) => ({ label: n.label, href: n.to })),
		);
	});

	test("shell.no-layout-flash: server markup holds both views, switched by md: classes", async () => {
		const html = renderToString(shell());
		const doc = new DOMParser().parseFromString(html, "text/html");
		const side = sidebar(doc.body);
		const bar = tabBar(doc.body);
		expect(side?.className.split(" ")).toEqual(
			expect.arrayContaining(["hidden", "md:block"]),
		);
		expect(bar?.className.split(" ")).toContain("md:hidden");
		expect(links(side).length).toBe(4);
		expect(links(bar).length).toBe(3);
		// No sheet or other phone-only markup that needs JS to appear.
		expect(doc.querySelector('[data-mobile="true"]')).toBeNull();
		const css = await cssFor([...(bar?.classList ?? [])]);
		const mdHidden =
			/@media \(width >= 48rem\)\s*\{\s*\.md\\:hidden\s*\{\s*display: none;/;
		expect(mdHidden.test(css)).toBe(true);
	});

	test("shell.toast-clears-tabbar: toasts sit the tab bar's height above the bottom on phones", async () => {
		const view = render(shell());
		const root = view.container.querySelector<HTMLElement>("[data-app-root]");
		expect(root).not.toBeNull();
		act(() => {
			toast("Saved");
		});
		const toaster = await waitFor(() => {
			const list = view.container.querySelector<HTMLElement>(
				"[data-sonner-toaster]",
			);
			if (!list) throw new Error("no toaster list yet");
			return list;
		});
		// The app root is isolated (its own stacking context), and dialogs are
		// portalled to <body>; a toaster inside the root would paint under an
		// open dialog. It must sit outside it, under the element that sets the
		// tab bar variable.
		expect(toaster.closest("[data-app-root]")).toBeNull();
		const frame = toaster.closest<HTMLElement>(
			'[class*="--ui-tabbar-height:"]',
		);
		expect(frame).not.toBeNull();
		expect(frame?.contains(root)).toBe(true);
		for (const name of ["--offset-bottom", "--mobile-offset-bottom"]) {
			expect(toaster?.style.getPropertyValue(name)).toContain(
				"var(--ui-tabbar-height)",
			);
		}
		const bar = tabBar(view.container) as HTMLElement;
		expect(bar.className).toContain("h-(--ui-tabbar-height)");
		// The variable is the tab bar's height below md and 0 from md up.
		const css = await cssFor([...(frame as HTMLElement).classList]);
		expect(
			css.includes(
				"--ui-tabbar-height: calc(4rem + env(safe-area-inset-bottom));",
			),
		).toBe(true);
		const mdZero =
			/@media \(width >= 48rem\)\s*\{\s*[^{}]+\{\s*--ui-tabbar-height: 0px;/;
		expect(mdZero.test(css)).toBe(true);
	});

	test("shell.tabbar-phone: the page content clears the tab bar", () => {
		const view = render(shell());
		const main = view.container.querySelector<HTMLElement>(
			'[data-slot="sidebar-inset"]',
		);
		expect(main?.className).toContain("pb-(--ui-tabbar-height)");
	});

	test("PageHeader shows the title, description and actions", () => {
		const view = render(
			<PageHeader
				title="Inbox"
				description="New mail"
				actions={<button type="button">New</button>}
			/>,
		);
		expect(view.getByRole("heading", { level: 1 }).textContent).toBe("Inbox");
		expect(view.getByText("New mail")).toBeDefined();
		expect(view.getByRole("button", { name: "New" })).toBeDefined();
	});
});
