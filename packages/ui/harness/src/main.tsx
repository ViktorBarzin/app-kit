/**
 * Renders one Page pattern with fixture data, picked by the query string:
 * `?pattern=<name>&theme=light|dark` (index.html sets data-theme). The names
 * are in PATTERNS; test/visual/patterns.visual.ts screenshots each one.
 * Every import is from the built package, as an app writes it.
 */
import "./styles.css";

import {
	Button,
	Field,
	FieldDescription,
	FieldLabel,
	Input,
	Label,
	NativeSelect,
	NativeSelectOption,
	Popover,
	PopoverContent,
	PopoverDescription,
	PopoverHeader,
	PopoverTitle,
	PopoverTrigger,
	Progress,
	ProgressLabel,
	ProgressValue,
	RadioGroup,
	RadioGroupItem,
	Slider,
	Switch,
	Textarea,
	ToggleGroup,
	ToggleGroupItem,
} from "@viktorbarzin/ui";
import {
	type ChartConfig,
	ChartContainer,
	ChartTooltip,
	ChartTooltipContent,
} from "@viktorbarzin/ui/chart";
import {
	createDataTableColumnHelper,
	DataTable,
	DataTableColumnHeader,
} from "@viktorbarzin/ui/data-table";
import { ModeSwitch } from "@viktorbarzin/ui/mode";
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
	WaitingPage,
} from "@viktorbarzin/ui/patterns";
import {
	AppShell,
	type LinkComponent,
	type NavItem,
	PageHeader,
} from "@viktorbarzin/ui/shell";
import {
	FolderIcon,
	InboxIcon,
	LayoutDashboardIcon,
	SettingsIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Area, AreaChart, CartesianGrid, XAxis } from "recharts";

/** The app's router link; the harness has no router, so a plain anchor. */
const Link: LinkComponent = ({ to, ...props }) => <a href={to} {...props} />;

const APP_NAME = "Harness";

function Shell({ active, children }: { active: string; children: ReactNode }) {
	const nav: NavItem[] = [
		{
			label: "Dashboard",
			icon: LayoutDashboardIcon,
			to: "/?pattern=dashboard",
		},
		{ label: "Projects", icon: FolderIcon, to: "/?pattern=list-detail" },
		{ label: "Inbox", icon: InboxIcon, to: "/?pattern=empty" },
		{ label: "Settings", icon: SettingsIcon, to: "/?pattern=settings" },
	].map((item) => ({ ...item, active: item.label === active }));
	return (
		<AppShell
			appName={APP_NAME}
			nav={nav}
			LinkComponent={Link}
			sidebarFooter={<ModeSwitch />}
		>
			{children}
		</AppShell>
	);
}

// Fixed fixture data: no clock, no randomness, *.example names only.

type Project = {
	id: string;
	name: string;
	owner: string;
	status: "active" | "paused";
	budget: number;
};

const PROJECTS: Project[] = [
	["p1", "Garden planner", "ana@team.example", "active", 1200],
	["p2", "Invoice archive", "boris@team.example", "paused", 300],
	["p3", "Photo backup", "chen@team.example", "active", 850],
	["p4", "Recipe book", "dana@team.example", "active", 90],
	["p5", "Travel log", "emil@team.example", "paused", 410],
	["p6", "Reading list", "fay@team.example", "active", 60],
	["p7", "Home inventory", "gus@team.example", "active", 2300],
	["p8", "Bike repairs", "hana@team.example", "paused", 150],
].map(([id, name, owner, status, budget]) => ({
	id: id as string,
	name: name as string,
	owner: owner as string,
	status: status as Project["status"],
	budget: budget as number,
}));

const VISITS = [
	["Jul", 186, 80],
	["Aug", 305, 200],
	["Sep", 237, 120],
	["Oct", 273, 190],
	["Nov", 209, 130],
	["Dec", 314, 240],
].map(([month, desktop, phone]) => ({ month, desktop, phone }));

const chartConfig = {
	desktop: { label: "Desktop", color: "var(--chart-1)" },
	phone: { label: "Phone", color: "var(--chart-2)" },
} satisfies ChartConfig;

const column = createDataTableColumnHelper<Project>();
const columns = column.columns([
	column.accessor("name", {
		header: ({ column }) => (
			<DataTableColumnHeader column={column} title="Project" />
		),
	}),
	column.accessor("owner", { header: "Owner" }),
	column.accessor("budget", {
		header: ({ column }) => (
			<DataTableColumnHeader column={column} title="Budget" />
		),
		cell: ({ getValue }) => `€${getValue()}`,
	}),
]);

function DashboardPage() {
	return (
		<Shell active="Dashboard">
			<Dashboard
				title="Dashboard"
				description="This month at a glance."
				stats={[
					{
						label: "Revenue",
						value: "€12,450",
						change: "+12.5%",
						trend: "up",
						note: "Up on last month",
					},
					{
						label: "New people",
						value: "1,234",
						change: "-20%",
						trend: "down",
						note: "Down 20% this period",
					},
					{ label: "Active projects", value: "45", note: "Across 8 teams" },
					{ label: "Growth", value: "4.5%", change: "+4.5%", trend: "up" },
				]}
				chart={
					<ChartContainer config={chartConfig} className="h-64 w-full">
						<AreaChart data={VISITS} margin={{ left: 12, right: 12 }}>
							<CartesianGrid vertical={false} />
							<XAxis dataKey="month" tickLine={false} axisLine={false} />
							<ChartTooltip content={<ChartTooltipContent />} />
							<Area
								dataKey="phone"
								type="natural"
								fill="var(--color-phone)"
								fillOpacity={0.4}
								stroke="var(--color-phone)"
								stackId="a"
								isAnimationActive={false}
							/>
							<Area
								dataKey="desktop"
								type="natural"
								fill="var(--color-desktop)"
								fillOpacity={0.4}
								stroke="var(--color-desktop)"
								stackId="a"
								isAnimationActive={false}
							/>
						</AreaChart>
					</ChartContainer>
				}
				table={
					<DataTable
						columns={columns}
						data={PROJECTS}
						getRowId={(p) => p.id}
						pageSize={5}
					/>
				}
			/>
		</Shell>
	);
}

function ProjectsPage({ selectedId }: { selectedId?: string }) {
	return (
		<Shell active="Projects">
			<ListDetail
				title="Projects"
				description="Everything the team is working on."
				items={PROJECTS}
				getId={(p) => p.id}
				itemTo={(p) => `/?pattern=list-detail-item&id=${p.id}`}
				selectedId={selectedId}
				searchText={(p) => `${p.name} ${p.owner}`}
				filters={[
					{ value: "all", label: "All" },
					{
						value: "active",
						label: "Active",
						match: (p) => p.status === "active",
					},
					{
						value: "paused",
						label: "Paused",
						match: (p) => p.status === "paused",
					},
				]}
				backTo="/?pattern=list-detail"
				LinkComponent={Link}
				renderItem={(p) => (
					<>
						<span className="font-medium">{p.name}</span>
						<span className="text-muted-foreground">{p.owner}</span>
					</>
				)}
				renderDetail={(p) => (
					<div className="flex flex-col gap-2">
						<h2 className="font-heading text-xl font-semibold">{p.name}</h2>
						<p className="text-sm text-muted-foreground">
							Owned by {p.owner}. Budget €{p.budget}, {p.status}.
						</p>
					</div>
				)}
			/>
		</Shell>
	);
}

function Settings() {
	return (
		<Shell active="Settings">
			<SettingsPage
				description="Your profile and how the app reaches you."
				onSave={async () => {}}
				deleteArea={
					<DeleteArea
						title="Delete account"
						description="Remove your account and every project in it."
						label="Delete account"
						onDelete={async () => {}}
					/>
				}
			>
				<SettingsSection
					title="Profile"
					description="How other people see you."
				>
					<Field>
						<FieldLabel htmlFor="name">Name</FieldLabel>
						<Input id="name" name="name" defaultValue="Ana Example" />
					</Field>
					<Field>
						<FieldLabel htmlFor="email">Email</FieldLabel>
						<Input
							id="email"
							name="email"
							type="email"
							defaultValue="ana@team.example"
						/>
						<FieldDescription>We send receipts here.</FieldDescription>
					</Field>
					<Field>
						<FieldLabel htmlFor="bio">About you</FieldLabel>
						<Textarea id="bio" name="bio" defaultValue="Gardener." />
					</Field>
				</SettingsSection>
				<SettingsSection title="Notifications">
					<Field orientation="horizontal">
						<Switch id="weekly" name="weekly" defaultChecked />
						<FieldLabel htmlFor="weekly">Weekly summary email</FieldLabel>
					</Field>
				</SettingsSection>
			</SettingsPage>
		</Shell>
	);
}

/** The form controls added in 0.2 (library.form-controls), in one section. */
function FormControls() {
	return (
		<Shell active="Settings">
			<PageHeader title="Form controls" />
			<div className="flex flex-col gap-6 p-4 md:p-6">
				<SettingsSection title="Preferences">
					<Field>
						<FieldLabel htmlFor="store">Store</FieldLabel>
						<NativeSelect id="store" defaultValue="north">
							<NativeSelectOption value="north">
								North market
							</NativeSelectOption>
							<NativeSelectOption value="south">
								South market
							</NativeSelectOption>
						</NativeSelect>
					</Field>
					<Field>
						<FieldLabel>Range</FieldLabel>
						<ToggleGroup
							aria-label="Range"
							defaultValue={["7"]}
							variant="outline"
						>
							<ToggleGroupItem value="7">7 days</ToggleGroupItem>
							<ToggleGroupItem value="30">30 days</ToggleGroupItem>
							<ToggleGroupItem value="90">90 days</ToggleGroupItem>
						</ToggleGroup>
					</Field>
					<Field>
						<FieldLabel>Volume</FieldLabel>
						<Slider aria-label="Volume" defaultValue={[40]} />
					</Field>
					<Field>
						<FieldLabel>Language</FieldLabel>
						<RadioGroup aria-label="Language" defaultValue="en">
							<Field orientation="horizontal">
								<RadioGroupItem id="lang-en" value="en" />
								<Label htmlFor="lang-en">English</Label>
							</Field>
							<Field orientation="horizontal">
								<RadioGroupItem id="lang-bg" value="bg" />
								<Label htmlFor="lang-bg">Bulgarian</Label>
							</Field>
						</RadioGroup>
					</Field>
					<Progress value={60}>
						<ProgressLabel>Upload</ProgressLabel>
						<ProgressValue />
					</Progress>
					<Popover>
						<PopoverTrigger render={<Button variant="outline" />}>
							About sync
						</PopoverTrigger>
						<PopoverContent>
							<PopoverHeader>
								<PopoverTitle>Sync</PopoverTitle>
								<PopoverDescription>
									Changes reach your other devices within a minute.
								</PopoverDescription>
							</PopoverHeader>
						</PopoverContent>
					</Popover>
				</SettingsSection>
			</div>
		</Shell>
	);
}

/** Every pattern the harness draws, by its ?pattern= name. */
const PATTERNS: Record<string, (params: URLSearchParams) => ReactNode> = {
	dashboard: () => <DashboardPage />,
	"list-detail": () => <ProjectsPage />,
	"list-detail-item": (params) => (
		<ProjectsPage selectedId={params.get("id") ?? "p1"} />
	),
	settings: () => <Settings />,
	"form-controls": () => <FormControls />,
	"sign-in": () => (
		<SignInPage
			appName={APP_NAME}
			description="Sign in with your team account."
			signInHref="/?pattern=sign-in"
		/>
	),
	"request-access": () => (
		<RequestAccessPage
			appName={APP_NAME}
			email="ana@team.example"
			signOutHref="/?pattern=sign-in"
			onRequest={async () => {}}
		/>
	),
	waiting: () => (
		<WaitingPage
			appName={APP_NAME}
			requestedAt={new Date("2026-12-27T10:00:00Z")}
			signOutHref="/?pattern=sign-in"
		/>
	),
	empty: () => (
		<Shell active="Inbox">
			<PageHeader title="Inbox" />
			<div className="p-4 md:p-6">
				<EmptyState
					icon={<InboxIcon />}
					title="No messages yet"
					text="Messages from your team show up here."
					action={<Button>Invite a teammate</Button>}
				/>
			</div>
		</Shell>
	),
	"not-found": () => (
		<Shell active="">
			<NotFound LinkComponent={Link} homeTo="/?pattern=dashboard" />
		</Shell>
	),
};

const params = new URLSearchParams(location.search);
const pattern = PATTERNS[params.get("pattern") ?? ""];
const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");
createRoot(root).render(
	<StrictMode>
		{pattern ? (
			pattern(params)
		) : (
			<ul>
				{Object.keys(PATTERNS).map((name) => (
					<li key={name}>
						<a href={`/?pattern=${name}`}>{name}</a>
					</li>
				))}
			</ul>
		)}
	</StrictMode>,
);
