import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import {
	Badge,
	buttonVariants,
	Card,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
	cn,
} from "@viktorbarzin/ui";
import { PageHeader } from "@viktorbarzin/ui/shell";

import { app } from "#/app.config";
import { RouteError } from "#/components/route-error";
import { getAccessStatus, getAdminOverview } from "#/server/access.functions";

/**
 * The admin home: admins only (the app's admins group; on Cloud the owner is
 * in it, and behind Cloud's edge only the owner is an admin). The admin check runs inside getAdminOverview; a non-admin sees its
 * "admins only" error. Put the app's admin-only tools here.
 */
export const Route = createFileRoute("/admin/")({
	loader: async () => {
		const status = await getAccessStatus({ data: { returnTo: "/admin" } });
		if (!status.signedIn)
			throw redirect({ href: status.signInUrl, reloadDocument: true });
		return { status, overview: await getAdminOverview() };
	},
	component: AdminPage,
	errorComponent: ({ error }) => <RouteError title="Admin" error={error} />,
});

function AdminPage() {
	const { status, overview } = Route.useLoaderData();
	return (
		<div
			className="mx-auto flex w-full max-w-2xl flex-col"
			data-testid="admin-home"
		>
			<PageHeader
				title="Admin"
				description={`Signed in to ${app.displayName} as ${overview.username}.`}
			/>
			<div className="flex flex-col gap-4 p-4 md:p-6">
				{status.edge ? (
					<Card>
						<CardHeader>
							<CardDescription data-testid="cloud-access">
								Who may use this app is set in Cloud, with the app's access
								setting.
							</CardDescription>
						</CardHeader>
					</Card>
				) : status.signup !== "request" ? (
					<Card>
						<CardHeader>
							<CardDescription data-testid="invite-access">
								People get in when they are invited: on Cloud with{" "}
								<code>cloud invite</code> or the App's Members tab.
							</CardDescription>
						</CardHeader>
					</Card>
				) : (
					<Card>
						<CardHeader>
							<CardTitle className="flex items-center gap-2">
								Access requests
								<Badge variant="secondary">
									{overview.pendingRequests ?? 0}
								</Badge>
							</CardTitle>
							<CardDescription>
								People waiting to use {app.displayName}.
							</CardDescription>
						</CardHeader>
						<CardFooter>
							<Link
								to="/admin/requests"
								className={cn(buttonVariants(), "max-md:min-h-11")}
							>
								Review requests
							</Link>
						</CardFooter>
					</Card>
				)}
			</div>
		</div>
	);
}
