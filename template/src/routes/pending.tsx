import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { Button, Spinner } from "@viktorbarzin/ui";
import { SignInPage, WaitingPage } from "@viktorbarzin/ui/patterns";
import { useState } from "react";

import { app } from "#/app.config";
import { formatUtc } from "#/lib/format-time";
import { getAccessStatus, recheckAccess } from "#/server/access.functions";

/**
 * Waiting for approval. A member has nothing to wait for and goes home, as
 * does everyone on Cloud (the edge decides who gets in).
 */
export const Route = createFileRoute("/pending")({
	loader: async () => {
		const status = await getAccessStatus({ data: { returnTo: "/pending" } });
		if (status.cloud || status.member) throw redirect({ to: "/" });
		return status;
	},
	component: PendingPage,
});

function PendingPage() {
	const status = Route.useLoaderData();
	const router = useRouter();
	const [checking, setChecking] = useState(false);
	const [stillWaiting, setStillWaiting] = useState(false);

	async function checkAgain() {
		setChecking(true);
		const next = await recheckAccess();
		setChecking(false);
		setStillWaiting(!next.member);
		// Reruns the loaders: a new member goes home, inside the App shell.
		await router.invalidate();
	}

	if (!status.signedIn)
		return (
			<SignInPage
				appName={app.displayName}
				title={`Welcome to ${app.displayName}`}
				signInHref={status.signInUrl}
			/>
		);

	return (
		<WaitingPage
			appName={app.displayName}
			text={
				<span data-testid="access-pending">
					You are signed in as <strong>{status.username}</strong>. Your request
					to use {app.displayName} is waiting for an admin to approve it.
					{status.requestedAt
						? ` Requested ${formatUtc(status.requestedAt)}.`
						: null}
				</span>
			}
			signOutHref={status.signOutUrl ?? undefined}
			action={
				<>
					{stillWaiting ? (
						<output className="text-sm text-muted-foreground">
							Not approved yet.
						</output>
					) : null}
					<Button
						onClick={checkAgain}
						disabled={checking}
						className="w-full max-md:min-h-11"
					>
						{checking ? <Spinner /> : null}
						Check again
					</Button>
				</>
			}
		/>
	);
}
