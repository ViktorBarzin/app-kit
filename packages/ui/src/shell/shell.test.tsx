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
import { HomeIcon, InboxIcon, SettingsIcon, UserIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { toast } from "sonner";
import { withDom } from "../testdata/dom.js";
import {
	AppShell,
	type LinkComponent,
	type NavItem,
	PageHeader,
	TabBar,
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

	test("shell.tabbar-phone: more than five phone items is refused", () => {
		const six: NavItem[] = Array.from({ length: 6 }, (_, i) => ({
			label: `Item ${i}`,
			icon: HomeIcon,
			to: `/${i}`,
		}));
		const hide = console.error;
		console.error = () => {};
		try {
			expect(() => render(<TabBar items={six} LinkComponent={Link} />)).toThrow(
				/at most 5/,
			);
		} finally {
			console.error = hide;
		}
		// phone: false items do not count toward the five.
		const seven = [...six.slice(0, 5), { ...nav[3], phone: false } as NavItem];
		expect(() =>
			render(<TabBar items={seven} LinkComponent={Link} />),
		).not.toThrow();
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
