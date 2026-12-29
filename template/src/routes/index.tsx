import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { CLIENT_ID_HEADER, clientId } from "@viktorbarzin/realtime/client";
import { useRealtimeInvalidation } from "@viktorbarzin/realtime/react";
import { Button, Card, CardContent, Input } from "@viktorbarzin/ui";
import { EmptyState, SignInPage } from "@viktorbarzin/ui/patterns";
import { PageHeader } from "@viktorbarzin/ui/shell";
import { ListIcon } from "lucide-react";
import { type FormEvent, useState } from "react";

import { app } from "#/app.config";
import { itemKeys } from "#/lib/query-keys";
import { getAccessStatus, type PageAccess } from "#/server/access.functions";
import { addItem, listItems } from "#/server/items.functions";

/**
 * The home page. Signed-out visitors see a landing page with a sign-in link
 * (the link comes from the auth object: the app's own on Authentik, the
 * edge's on Cloud), so a public App answers / with 200. People waiting for
 * approval go to /pending, members see their items.
 */
export const Route = createFileRoute("/")({
	loader: async () => {
		const status = await getAccessStatus({ data: { returnTo: "/" } });
		if (status.signedIn && !status.member) throw redirect({ to: "/pending" });
		return status;
	},
	component: Home,
});

function Home() {
	const status = Route.useLoaderData();
	return status.signedIn ? (
		<Items status={status} />
	) : (
		<Landing signInUrl={status.signInUrl} />
	);
}

function Landing({ signInUrl }: { signInUrl: string }) {
	return (
		<SignInPage
			appName={app.displayName}
			title={`Welcome to ${app.displayName}`}
			signInHref={signInUrl}
		/>
	);
}

function Items({ status }: { status: PageAccess }) {
	const queryClient = useQueryClient();
	const [title, setTitle] = useState("");
	// Other tabs' writes arrive over SSE; when the connection budget keeps
	// realtime off, the list refetches every app.pollMs instead.
	useRealtimeInvalidation({ queryClient, enabled: status.realtime });
	const items = useQuery({
		queryKey: itemKeys.all,
		queryFn: () => listItems(),
		refetchInterval: status.realtime ? false : app.pollMs,
	});
	const add = useMutation({
		mutationFn: (next: string) =>
			addItem({
				data: { title: next },
				headers: { [CLIENT_ID_HEADER]: clientId() },
			}),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: itemKeys.all }),
	});

	function submit(event: FormEvent) {
		event.preventDefault();
		const next = title.trim();
		if (!next) return;
		add.mutate(next, { onSuccess: () => setTitle("") });
	}

	return (
		<div className="mx-auto flex w-full max-w-2xl flex-col">
			<PageHeader
				title={app.displayName}
				actions={
					<span
						className="text-sm break-all text-muted-foreground"
						data-testid="username"
					>
						{status.username}
					</span>
				}
			/>
			<div className="flex flex-col gap-4 p-4 md:p-6">
				<form className="flex gap-2" onSubmit={submit}>
					<Input
						aria-label="New item"
						placeholder="New item"
						value={title}
						maxLength={200}
						onChange={(event) => setTitle(event.target.value)}
						className="max-md:min-h-11"
					/>
					<Button
						type="submit"
						disabled={add.isPending}
						className="max-md:min-h-11"
					>
						Add
					</Button>
				</form>
				{add.isError ? (
					<p role="alert" className="text-sm text-destructive">
						Could not add that item.
					</p>
				) : null}
				{items.isPending ? (
					<p className="text-muted-foreground">Loading...</p>
				) : items.isError ? (
					<p role="alert">Could not load items.</p>
				) : items.data.length === 0 ? (
					<div data-testid="no-items">
						<EmptyState
							icon={<ListIcon />}
							title="Nothing here yet"
							text="Add your first item above."
						/>
					</div>
				) : (
					<Card>
						<CardContent>
							<ul className="flex flex-col divide-y" data-testid="items">
								{items.data.map((item) => (
									<li key={item.id} className="py-2 break-words">
										{item.title}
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
