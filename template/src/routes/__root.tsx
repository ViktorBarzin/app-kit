import type { QueryClient } from "@tanstack/react-query";
import {
	createRootRouteWithContext,
	HeadContent,
	Outlet,
	Scripts,
	useLocation,
} from "@tanstack/react-router";
import { colorModeScript } from "@viktorbarzin/ui/mode";
import { NotFound } from "@viktorbarzin/ui/patterns";
import { AppShell, type NavItem } from "@viktorbarzin/ui/shell";
import { HomeIcon, ShieldIcon, UserIcon } from "lucide-react";
import type { ReactNode } from "react";

import { app } from "#/app.config";
import { AppLink } from "#/components/app-link";
import { Telemetry } from "#/components/telemetry";
import { getAccessStatus } from "#/server/access.functions";
import { getTelemetrySettings } from "#/server/telemetry.functions";
import appCss from "../styles.css?url";

interface RouterContext {
	queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{ name: "viewport", content: "width=device-width, initial-scale=1" },
			{ title: app.displayName },
		],
		links: [
			{ rel: "stylesheet", href: appCss },
			{ rel: "icon", href: "/favicon.ico" },
		],
	}),
	// Once per document load (sign-in and sign-out reload the page);
	// router.invalidate() reruns it, for example after an approval.
	loader: async () => {
		const [telemetry, access] = await Promise.all([
			getTelemetrySettings(),
			getAccessStatus({ data: { returnTo: "/" } }),
		]);
		return { telemetry, access };
	},
	staleTime: Number.POSITIVE_INFINITY,
	shellComponent: RootDocument,
	component: Root,
	notFoundComponent: () => <NotFound LinkComponent={AppLink} />,
});

/** The app's navigation: one list for the desktop sidebar and the phone tab bar. */
function navItems(pathname: string, admin: boolean): NavItem[] {
	const items: NavItem[] = [
		{ label: "Home", icon: HomeIcon, to: "/" },
		{ label: "Account", icon: UserIcon, to: "/account" },
		...(admin ? [{ label: "Admin", icon: ShieldIcon, to: "/admin" }] : []),
	];
	return items.map((item) => ({
		...item,
		active:
			item.to === "/"
				? pathname === "/"
				: pathname === item.to || pathname.startsWith(`${item.to}/`),
	}));
}

/**
 * Members get the App shell. Everyone else sees the account pages (sign-in
 * landing, waiting for approval), which draw their own frame.
 */
function Root() {
	const { telemetry, access } = Route.useLoaderData();
	const { pathname } = useLocation();
	return (
		<>
			<Telemetry settings={telemetry} />
			{access.signedIn && access.member ? (
				<AppShell
					appName={app.displayName}
					nav={navItems(pathname, access.admin)}
					LinkComponent={AppLink}
				>
					<Outlet />
				</AppShell>
			) : (
				<Outlet />
			)}
		</>
	);
}

/**
 * colorModeScript sets the remembered light or dark mode on <html> before
 * the first paint (mode.no-flash); suppressHydrationWarning is for that
 * attribute. AppShell renders the one Toaster.
 */
function RootDocument({ children }: { children: ReactNode }) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: the library's constant pre-paint script */}
				<script dangerouslySetInnerHTML={{ __html: colorModeScript }} />
				<HeadContent />
			</head>
			<body>
				{children}
				<Scripts />
			</body>
		</html>
	);
}
