import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import {
	Alert,
	AlertDescription,
	Button,
	Card,
	CardContent,
	Spinner,
} from "@viktorbarzin/ui";
import { EmptyState } from "@viktorbarzin/ui/patterns";
import { PageHeader } from "@viktorbarzin/ui/shell";
import { UsersIcon } from "lucide-react";
import { useState } from "react";

import { RouteError } from "#/components/route-error";
import { formatUtc } from "#/lib/format-time";
import {
	approveAccessRequest,
	getAccessStatus,
	listAccessRequests,
} from "#/server/access.functions";

/**
 * Pending access requests, for admins. The admin check runs inside the
 * server functions; this page only shows what they return. Only request
 * mode has requests; in invite and open mode it goes to /admin.
 */
export const Route = createFileRoute("/admin/requests")({
	loader: async () => {
		const status = await getAccessStatus({
			data: { returnTo: "/admin/requests" },
		});
		if (status.edge || status.signup !== "request")
			throw redirect({ to: "/admin" });
		return listAccessRequests();
	},
	component: RequestsPage,
	errorComponent: ({ error }) => (
		<RouteError title="Access requests" error={error} />
	),
});

function RequestsPage() {
	const requests = Route.useLoaderData();
	const router = useRouter();
	const [busy, setBusy] = useState<string | null>(null);
	const [failure, setFailure] = useState<string | null>(null);

	async function approve(sub: string) {
		setBusy(sub);
		setFailure(null);
		try {
			await approveAccessRequest({ data: { sub } });
		} catch (err) {
			setFailure(err instanceof Error ? err.message : String(err));
		} finally {
			setBusy(null);
			await router.invalidate();
		}
	}

	return (
		<div className="mx-auto flex w-full max-w-2xl flex-col">
			<PageHeader title="Access requests" />
			<div className="flex flex-col gap-4 p-4 md:p-6">
				{failure ? (
					<Alert variant="destructive">
						<AlertDescription role="alert">{failure}</AlertDescription>
					</Alert>
				) : null}
				{requests.length === 0 ? (
					<div data-testid="no-requests">
						<EmptyState
							icon={<UsersIcon />}
							title="No one is waiting"
							text="New access requests show up here."
						/>
					</div>
				) : (
					<Card>
						<CardContent>
							<ul className="flex flex-col divide-y">
								{requests.map((request) => (
									<li
										key={request.sub}
										data-testid="access-request"
										className="flex items-center justify-between gap-3 py-3"
									>
										<div className="min-w-0">
											<p className="truncate font-medium">
												{request.name ?? request.username}
											</p>
											<p className="truncate text-sm text-muted-foreground">
												{request.username}
												{request.email && request.email !== request.username
													? ` · ${request.email}`
													: ""}
											</p>
											<p className="text-xs text-muted-foreground">
												{formatUtc(request.requestedAt)}
											</p>
										</div>
										<Button
											onClick={() => approve(request.sub)}
											disabled={busy !== null}
											className="max-md:min-h-11"
										>
											{busy === request.sub ? <Spinner /> : null}
											Approve
										</Button>
									</li>
								))}
							</ul>
						</CardContent>
					</Card>
				)}
			</div>
		</div>
	);
}
