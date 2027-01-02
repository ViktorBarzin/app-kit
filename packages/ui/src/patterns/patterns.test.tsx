import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { compile } from "@tailwindcss/node";
import {
	act,
	fireEvent,
	render,
	waitFor,
	within,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { toast } from "sonner";
import { Badge } from "../components/ui/badge.js";
import { Input } from "../components/ui/input.js";
import { Toaster } from "../components/ui/sonner.js";
import {
	createDataTableColumnHelper,
	DataTable,
	DataTableColumnHeader,
} from "../data-table.js";
import { ModeSwitch } from "../mode/index.js";
import type { LinkComponent } from "../shell/nav.js";
import { withDom } from "../testdata/dom.js";
import {
	Dashboard,
	DeleteArea,
	EmptyState,
	ListDetail,
	NotFound,
	RequestAccessPage,
	SettingsPage,
	SettingsSection,
	SignInPage,
	StatCard,
	WaitingPage,
} from "./index.js";

withDom();

/**
 * Queries on the whole page, for portals (dialogs, toasts). Testing
 * Library's `screen` binds to the document when it loads, which in this run
 * is before happy-dom registers, so it is not used here.
 */
const body = () => within(document.body);

/*
 * Sonner adds toasts from a timer and TanStack Table resets its page from a
 * microtask, so React has work queued after a test's last assertion. Let it
 * run inside act while the DOM is still there; otherwise it runs after
 * withDom() removes the window and fails the file with "window is not
 * defined".
 */
afterEach(async () => {
	await act(async () => {
		// Sonner keeps its toasts across Toasters; start each test with none.
		toast.dismiss();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
});

/** Stands in for the app's router link: a plain anchor that forwards props. */
const Link: LinkComponent = ({ to, ...props }) => <a href={to} {...props} />;

/** The CSS Tailwind generates for the given classes, with the theme loaded. */
async function cssFor(classes: string[]): Promise<string> {
	const tw = await compile(
		'@import "tailwindcss";\n@import "../theme.css";\n',
		{ base: join(import.meta.dir), onDependency() {} },
	);
	return tw.build(classes);
}

/** A promise the test settles by hand. */
function deferred<T = void>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

// --- Dashboard -------------------------------------------------------------

type Invoice = { id: string; customer: string; amount: number; status: string };
const invoices: Invoice[] = Array.from({ length: 12 }, (_, i) => ({
	id: `INV-${String(i + 1).padStart(3, "0")}`,
	customer: `Customer ${String.fromCharCode(76 - i)}`,
	amount: (i + 1) * 100,
	status: i % 3 === 0 ? "Failed" : "Paid",
}));
const col = createDataTableColumnHelper<Invoice>();
const invoiceColumns = col.columns([
	col.accessor("customer", {
		header: ({ column }) => (
			<DataTableColumnHeader column={column} title="Customer" />
		),
	}),
	col.accessor("status", {
		header: "Status",
		cell: ({ getValue }) => (
			<Badge variant={getValue() === "Failed" ? "destructive" : "outline"}>
				{getValue()}
			</Badge>
		),
	}),
]);

function dashboard() {
	return (
		<Dashboard
			title="Overview"
			description="This month"
			stats={[
				{
					label: "Revenue",
					value: "$1,250.00",
					change: "+12.5%",
					trend: "up",
					note: "Up on last month",
				},
				{ label: "Customers", value: "1,234", change: "-20%", trend: "down" },
				{ label: "Accounts", value: "45,678" },
			]}
			chart={<figure data-testid="chart">chart</figure>}
			table={
				<DataTable
					columns={invoiceColumns}
					data={invoices}
					getRowId={(r) => r.id}
					pageSize={5}
				/>
			}
		/>
	);
}

const customers = (root: HTMLElement) =>
	[...root.querySelectorAll("tbody tr")].map(
		(tr) => tr.querySelector("td")?.textContent,
	);

describe("dashboard", () => {
	test("pattern.dashboard: stat cards show label, value, change and note", () => {
		const view = render(dashboard());
		expect(view.getByRole("heading", { level: 1 }).textContent).toBe(
			"Overview",
		);
		const cards = view.container.querySelectorAll('[data-slot="stat-card"]');
		expect(cards.length).toBe(3);
		const revenue = within(cards[0] as HTMLElement);
		expect(revenue.getByText("Revenue")).toBeDefined();
		expect(revenue.getByText("$1,250.00")).toBeDefined();
		expect(revenue.getByText("+12.5%")).toBeDefined();
		expect(revenue.getByText("Up on last month")).toBeDefined();
		expect(cards[0]?.getAttribute("data-trend")).toBe("up");
		expect(cards[1]?.getAttribute("data-trend")).toBe("down");
		// No change given: no change badge.
		expect(
			cards[2]?.querySelector('[data-slot="stat-card-change"]'),
		).toBeNull();
	});

	test("pattern.dashboard: the chart and a table that sorts, pages and shows status badges", async () => {
		const view = render(dashboard());
		const chart = view.getByTestId("chart");
		const table = view.container.querySelector("table") as HTMLElement;
		// The chart comes before the table.
		expect(
			chart.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(customers(table)).toEqual([
			"Customer L",
			"Customer K",
			"Customer J",
			"Customer I",
			"Customer H",
		]);
		// Sorting resets the page from a microtask, so let it run inside act.
		await act(async () => {
			fireEvent.click(view.getByRole("button", { name: "Customer" }));
		});
		expect(customers(table)[0]).toBe("Customer A");
		fireEvent.click(view.getByRole("button", { name: "Go to next page" }));
		expect(view.getByText("Page 2 of 3")).toBeDefined();
		const badges = table.querySelectorAll('[data-slot="badge"]');
		expect(badges.length).toBe(5);
		expect(
			[...badges].some((b) => b.getAttribute("data-variant") === "destructive"),
		).toBe(true);
	});

	test("StatCard renders on its own", () => {
		const view = render(<StatCard label="Uptime" value="99.9%" />);
		expect(view.getByText("Uptime")).toBeDefined();
		expect(view.getByText("99.9%")).toBeDefined();
	});
});

// --- List and detail ---------------------------------------------------------

type Request = { id: string; title: string; state: "Open" | "Closed" };
const requests: Request[] = [
	{ id: "1", title: "Invoice export fails", state: "Open" },
	{ id: "2", title: "Add a second admin", state: "Closed" },
	{ id: "3", title: "Webhook retries out of order", state: "Open" },
];

function listDetail(selectedId: string | null) {
	return (
		<ListDetail
			title="Requests"
			items={requests}
			getId={(r) => r.id}
			itemTo={(r) => `/requests/${r.id}`}
			selectedId={selectedId}
			searchText={(r) => r.title}
			filters={[
				{ value: "all", label: "All" },
				{ value: "open", label: "Open", match: (r) => r.state === "Open" },
				{
					value: "closed",
					label: "Closed",
					match: (r) => r.state === "Closed",
				},
			]}
			renderItem={(r) => <span>{r.title}</span>}
			renderDetail={(r) => <article data-testid="detail">{r.title}</article>}
			backTo="/requests"
			LinkComponent={Link}
		/>
	);
}

const listPane = (root: HTMLElement) =>
	root.querySelector<HTMLElement>('[data-slot="list-detail-list"]');
const detailPane = (root: HTMLElement) =>
	root.querySelector<HTMLElement>('[data-slot="list-detail-detail"]');
const itemLinks = (root: HTMLElement) =>
	[
		...(listPane(root)?.querySelectorAll<HTMLAnchorElement>(
			'[data-slot="list-detail-item"]',
		) ?? []),
	].map((a) => a.textContent);

describe("list and detail", () => {
	test("pattern.list-detail: the search box and filter tabs narrow the list", () => {
		const view = render(listDetail(null));
		expect(itemLinks(view.container)).toEqual(requests.map((r) => r.title));
		fireEvent.input(view.getByRole("searchbox", { name: "Search" }), {
			target: { value: "WEBHOOK" },
		});
		expect(itemLinks(view.container)).toEqual(["Webhook retries out of order"]);
		fireEvent.input(view.getByRole("searchbox", { name: "Search" }), {
			target: { value: "" },
		});
		fireEvent.click(view.getByRole("tab", { name: "Closed" }));
		expect(itemLinks(view.container)).toEqual(["Add a second admin"]);
		fireEvent.input(view.getByRole("searchbox", { name: "Search" }), {
			target: { value: "webhook" },
		});
		expect(itemLinks(view.container)).toEqual([]);
		expect(view.getByText("Nothing matches.")).toBeDefined();
	});

	test("pattern.list-detail: items link to their detail, and the selected one fills the detail pane", () => {
		const view = render(listDetail("3"));
		const links = within(listPane(view.container) as HTMLElement).getAllByRole(
			"link",
		);
		expect(links.map((a) => a.getAttribute("href"))).toEqual([
			"/requests/1",
			"/requests/2",
			"/requests/3",
		]);
		expect(links[2]?.getAttribute("aria-current")).toBe("page");
		expect(links[0]?.hasAttribute("aria-current")).toBe(false);
		expect(
			within(detailPane(view.container) as HTMLElement).getByTestId("detail")
				.textContent,
		).toBe("Webhook retries out of order");
	});

	test("pattern.list-detail: with nothing selected, the detail pane says so", () => {
		const view = render(listDetail(null));
		expect(view.queryByTestId("detail")).toBeNull();
		expect(
			within(detailPane(view.container) as HTMLElement).getByText(
				"Select an item to see it here.",
			),
		).toBeDefined();
	});

	test("pattern.list-detail: on phones the detail is its own screen with a back link, by CSS", async () => {
		// Server markup, so this is the first frame before any JS runs.
		const parse = (html: string) =>
			new DOMParser().parseFromString(html, "text/html").body;
		const none = parse(renderToString(listDetail(null)));
		const one = parse(renderToString(listDetail("2")));
		const classes = (el: HTMLElement | null) => el?.className.split(" ") ?? [];

		// Nothing selected: the phone shows the list only.
		expect(classes(listPane(none))).not.toContain("max-md:hidden");
		expect(classes(detailPane(none))).toContain("max-md:hidden");
		// Selected: the phone shows the detail only, with a way back.
		expect(classes(listPane(one))).toContain("max-md:hidden");
		expect(classes(detailPane(one))).not.toContain("max-md:hidden");
		const back = one.querySelector<HTMLAnchorElement>(
			'[data-slot="list-detail-back"]',
		);
		expect(back?.getAttribute("href")).toBe("/requests");
		expect(back?.textContent).toContain("Back");
		expect(classes(back)).toContain("md:hidden");
		// Desktop shows both panes side by side.
		expect(one.querySelector('[data-slot="list-detail"]')?.className).toContain(
			"md:grid-cols-",
		);

		const css = await cssFor(["max-md:hidden", "md:hidden"]);
		expect(
			/@media \(width < 48rem\)\s*\{\s*display: none;/.test(css) ||
				/@media \(width < 48rem\)\s*\{\s*\.max-md\\:hidden\s*\{\s*display: none;/.test(
					css,
				),
		).toBe(true);
	});
});

// --- Settings ----------------------------------------------------------------

function settings(onSave: (data: FormData) => Promise<unknown>) {
	return (
		<>
			<SettingsPage title="Settings" onSave={onSave}>
				<SettingsSection title="Workspace" description="Shown to everyone.">
					<Input name="name" aria-label="Name" defaultValue="Example" />
				</SettingsSection>
				<SettingsSection title="Preferences">
					<p>Nothing here yet.</p>
				</SettingsSection>
			</SettingsPage>
			<Toaster />
		</>
	);
}

describe("settings", () => {
	test("pattern.settings: sections are grouped under their titles", () => {
		const view = render(settings(async () => {}));
		const sections = view.container.querySelectorAll(
			'[data-slot="settings-section"]',
		);
		expect(
			[...sections].map((s) => s.querySelector("h2")?.textContent),
		).toEqual(["Workspace", "Preferences"]);
		expect(
			within(sections[0] as HTMLElement).getByText("Shown to everyone."),
		).toBeDefined();
	});

	test("pattern.settings: Save sends the form and confirms with a toast", async () => {
		const save = deferred();
		let sent: FormData | undefined;
		const view = render(
			settings((data) => {
				sent = data;
				return save.promise;
			}),
		);
		const button = view.getByRole("button", { name: "Save changes" });
		fireEvent.click(button);
		expect(sent?.get("name")).toBe("Example");
		// Pending: no second save.
		await waitFor(() => expect(button.hasAttribute("disabled")).toBe(true));
		await act(async () => save.resolve());
		await waitFor(() =>
			expect(body().getByText("Settings saved")).toBeDefined(),
		);
		expect(button.hasAttribute("disabled")).toBe(false);
	});

	test("pattern.settings: a failed save shows an error toast with the reason", async () => {
		const view = render(
			settings(() => Promise.reject(new Error("Name is taken"))),
		);
		const saved = () => body().queryAllByText("Settings saved").length;
		const before = saved();
		fireEvent.click(view.getByRole("button", { name: "Save changes" }));
		await waitFor(() =>
			expect(body().getByText("Could not save the settings")).toBeDefined(),
		);
		expect(body().getByText("Name is taken")).toBeDefined();
		expect(saved()).toBe(before);
	});

	test("pattern.settings: the delete area asks for confirmation before deleting", async () => {
		let deletes = 0;
		const view = render(
			<DeleteArea
				title="Delete workspace"
				description="Deletes everything."
				label="Delete workspace"
				confirmText="This deletes the workspace for everyone."
				onDelete={async () => {
					deletes++;
				}}
			/>,
		);
		fireEvent.click(view.getByRole("button", { name: "Delete workspace" }));
		const dialog = await body().findByRole("alertdialog");
		expect(
			within(dialog).getByText("This deletes the workspace for everyone."),
		).toBeDefined();
		fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(body().queryByRole("alertdialog")).toBeNull());
		expect(deletes).toBe(0);

		fireEvent.click(view.getByRole("button", { name: "Delete workspace" }));
		const again = await body().findByRole("alertdialog");
		await act(async () => {
			fireEvent.click(within(again).getByRole("button", { name: "Delete" }));
		});
		expect(deletes).toBe(1);
		await waitFor(() => expect(body().queryByRole("alertdialog")).toBeNull());
	});

	test("pattern.settings: a failed delete keeps the dialog open and says why", async () => {
		const view = render(
			<DeleteArea
				title="Delete workspace"
				onDelete={() => Promise.reject(new Error("Still has members"))}
			/>,
		);
		fireEvent.click(view.getByRole("button", { name: "Delete" }));
		const dialog = await body().findByRole("alertdialog");
		await act(async () => {
			fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
		});
		const alert = await within(dialog).findByRole("alert");
		expect(alert.textContent).toContain("Could not delete");
		expect(alert.textContent).toContain("Still has members");
		expect(body().getByRole("alertdialog")).toBeDefined();
	});
});

// --- Account pages -----------------------------------------------------------

describe("account pages", () => {
	test("pattern.account: the sign-in landing shows the app and a sign-in link", () => {
		const view = render(
			<SignInPage
				appName="Example"
				description="Plans for the week."
				signInHref="/api/auth/sign-in"
			/>,
		);
		expect(view.getByText("Example")).toBeDefined();
		expect(view.getByText("Plans for the week.")).toBeDefined();
		const link = view.getByRole("link", { name: "Sign in" });
		// A document navigation: sign-in is a server route, not a router page.
		expect(link.getAttribute("href")).toBe("/api/auth/sign-in");
		expect(view.container.querySelector("[data-app-root]")).not.toBeNull();
	});

	test("pattern.account: the sign-in landing takes a handler and its own copy", () => {
		let clicks = 0;
		const view = render(
			<SignInPage
				appName="Example"
				title="Willkommen"
				signInLabel="Anmelden"
				onSignIn={() => {
					clicks++;
				}}
			/>,
		);
		expect(view.getByText("Willkommen")).toBeDefined();
		fireEvent.click(view.getByRole("button", { name: "Anmelden" }));
		expect(clicks).toBe(1);
	});

	test("pattern.account: request access sends the note, and shows an error when it fails", async () => {
		const notes: string[] = [];
		let fail = true;
		const view = render(
			<RequestAccessPage
				appName="Example"
				email="person@example.invalid"
				signOutHref="/api/auth/sign-out"
				onRequest={async (note) => {
					notes.push(note);
					if (fail) throw new Error("Try later");
				}}
			/>,
		);
		expect(view.getByText(/person@example\.invalid/)).toBeDefined();
		expect(
			view.getByRole("link", { name: "Sign out" }).getAttribute("href"),
		).toBe("/api/auth/sign-out");
		fireEvent.change(view.getByLabelText("Note for the admin"), {
			target: { value: "For the trip" },
		});
		await act(async () => {
			fireEvent.click(view.getByRole("button", { name: "Request access" }));
		});
		expect(notes).toEqual(["For the trip"]);
		const alert = await view.findByRole("alert");
		expect(alert.textContent).toContain("Could not send the request");
		expect(alert.textContent).toContain("Try later");

		fail = false;
		await act(async () => {
			fireEvent.click(view.getByRole("button", { name: "Request access" }));
		});
		expect(notes).toEqual(["For the trip", "For the trip"]);
		expect(view.queryByRole("alert")).toBeNull();
	});

	test("pattern.account: waiting shows the request date in UTC, the same on server and browser", () => {
		// 23:30 UTC on 27 Dec is already 28 Dec east of UTC; the page says 27.
		const requestedAt = new Date("2026-12-27T23:30:00Z");
		const page = (
			<WaitingPage
				appName="Example"
				requestedAt={requestedAt}
				signOutHref="/api/auth/sign-out"
			/>
		);
		const html = renderToString(page);
		expect(html).toContain("27 December 2026");
		const view = render(page);
		expect(view.getByText("Waiting for approval")).toBeDefined();
		expect(view.getByText(/27 December 2026/)).toBeDefined();
		expect(
			view.getByRole("link", { name: "Sign out" }).getAttribute("href"),
		).toBe("/api/auth/sign-out");
	});

	test("pattern.account: each page names itself in its one h1 by default", () => {
		const pages: [ReactElement, string][] = [
			[<SignInPage key="s" appName="Example" signInHref="/in" />, "Welcome"],
			[
				<RequestAccessPage
					key="r"
					appName="Example"
					onRequest={async () => {}}
				/>,
				"Request access",
			],
			[<WaitingPage key="w" appName="Example" />, "Waiting for approval"],
			[<NotFound key="n" LinkComponent={Link} />, "Page not found"],
		];
		for (const [page, title] of pages) {
			const view = render(page);
			const headings = view.getAllByRole("heading", { level: 1 });
			expect(headings.map((h) => h.textContent)).toEqual([title]);
			view.unmount();
		}
	});

	test("library.titles-are-headings: an account page's title is one heading, not a heading inside the heading CardTitle or EmptyTitle draws", () => {
		const pages: ReactElement[] = [
			<SignInPage key="s" appName="Example" signInHref="/in" />,
			<RequestAccessPage
				key="r"
				appName="Example"
				onRequest={async () => {}}
			/>,
			<WaitingPage key="w" appName="Example" />,
			<NotFound key="n" LinkComponent={Link} />,
		];
		for (const page of pages) {
			const view = render(page);
			const headings = view.getAllByRole("heading");
			expect(headings).toHaveLength(1);
			expect(
				headings[0]?.getAttribute("aria-level") ?? headings[0]?.tagName,
			).toMatch(/^(1|H1)$/);
			view.unmount();
		}
	});

	test("pattern.account: the empty state shows its title, text and action", () => {
		const view = render(
			<EmptyState
				title="No projects yet"
				text="Create your first project."
				action={<button type="button">Create project</button>}
			/>,
		);
		expect(view.getByText("No projects yet")).toBeDefined();
		expect(view.getByText("Create your first project.")).toBeDefined();
		expect(view.getByRole("button", { name: "Create project" })).toBeDefined();
	});

	test("pattern.account: not found links home through the app's link", () => {
		const view = render(<NotFound LinkComponent={Link} />);
		expect(view.getByText("Page not found")).toBeDefined();
		expect(
			view.getByRole("link", { name: "Go home" }).getAttribute("href"),
		).toBe("/");
		const custom = render(
			<NotFound
				LinkComponent={Link}
				title="Nicht gefunden"
				homeTo="/start"
				homeLabel="Zur Startseite"
			/>,
		);
		expect(custom.getByText("Nicht gefunden")).toBeDefined();
		expect(
			custom.getByRole("link", { name: "Zur Startseite" }).getAttribute("href"),
		).toBe("/start");
	});
});

// --- Tap targets -------------------------------------------------------------

const INTERACTIVE =
	'a[href], button, input, textarea, select, [role="tab"], [role="switch"], [role="button"]';
/** Classes that make an element at least 44px (spacing 11) tall below md. */
const TALL = /^(max-md:)?(min-)?h-(11|12|14|16|20)$/;

function targetsIn(root: ParentNode, skip: (el: Element) => boolean) {
	return [...root.querySelectorAll(INTERACTIVE)].filter((el) => !skip(el));
}

describe("tap targets", () => {
	test("pattern.phone-targets: every control the library draws is at least 44px tall on phones", async () => {
		// Dashboard draws no controls of its own: its chart and table are slots.
		// The library's DataTable and ModeSwitch are checked on their own.
		// App content passed in is the app's; the fixtures mark it to skip.
		const app = (el: Element) => el.closest("[data-app-content]") !== null;
		const pages: [string, ReactElement][] = [
			["ListDetail (list)", listDetail(null)],
			["ListDetail (detail)", listDetail("1")],
			[
				"SettingsPage",
				<SettingsPage key="s" onSave={async () => {}}>
					<SettingsSection title="One">
						<div data-app-content>
							<Input aria-label="x" />
						</div>
					</SettingsSection>
				</SettingsPage>,
			],
			[
				"SignInPage",
				<SignInPage key="si" appName="Example" signInHref="/in" />,
			],
			[
				"RequestAccessPage",
				<RequestAccessPage
					key="r"
					appName="Example"
					signOutHref="/out"
					onRequest={async () => {}}
				/>,
			],
			[
				"WaitingPage",
				<WaitingPage key="w" appName="Example" signOutHref="/out" />,
			],
			["NotFound", <NotFound key="n" LinkComponent={Link} />],
			[
				"DataTable",
				<DataTable
					key="t"
					columns={invoiceColumns}
					data={invoices}
					pageSize={5}
				/>,
			],
			["ModeSwitch", <ModeSwitch key="m" />],
		];
		const short: string[] = [];
		const used = new Set<string>();
		for (const [name, page] of pages) {
			const view = render(page);
			const targets = targetsIn(view.container, app);
			expect({ name, count: targets.length > 0 }).toEqual({
				name,
				count: true,
			});
			for (const el of targets) {
				const tall = [...el.classList].filter((c) => TALL.test(c));
				for (const c of tall) used.add(c);
				if (tall.length === 0)
					short.push(
						`${name}: <${el.tagName.toLowerCase()}> ${el.textContent}`,
					);
			}
			view.unmount();
		}

		// The delete area's trigger and its dialog's buttons.
		const view = render(
			<DeleteArea title="Delete" onDelete={async () => {}} />,
		);
		fireEvent.click(view.getByRole("button", { name: "Delete" }));
		const dialog = await body().findByRole("alertdialog");
		for (const el of [
			...targetsIn(view.container, () => false),
			...targetsIn(dialog, () => false),
		]) {
			const tall = [...el.classList].filter((c) => TALL.test(c));
			for (const c of tall) used.add(c);
			if (tall.length === 0) short.push(`DeleteArea: ${el.textContent}`);
		}
		expect(short).toEqual([]);

		// And those classes really give 44px or more below md.
		const css = await cssFor([...used]);
		for (const c of used) {
			const rule = new RegExp(
				`\\.${c.replace(":", "\\\\:")}\\s*\\{[^}]*(min-)?height: calc\\(var\\(--spacing\\) \\* (\\d+)\\)`,
			);
			const m = css.match(rule);
			expect({ c, ok: m !== null && Number(m[2]) >= 11 }).toEqual({
				c,
				ok: true,
			});
		}
	});
});
