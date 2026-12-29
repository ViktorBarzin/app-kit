import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { Button, Spinner } from "@viktorbarzin/ui";
import { SignInPage, WaitingPage } from "@viktorbarzin/ui/patterns";
import { useState } from "react";

import { app } from "#/app.config";
import { formatUtc } from "#/lib/format-time";
import { getAccessStatus, recheckAccess } from "#/server/access.functions";

/**
 * A signed-in person who is not a member yet. In request mode their sign-in
 * filed an access request, which waits for an admin; in invite mode (a new
 * Cloud App's default) there is nothing to request: they ask the owner to
 * invite them. "Check again" asks Authentik once an admin acted. A member
 * has nothing to wait for and goes home, as does everyone behind Cloud's
 * edge (the edge decides who gets in).
 */
export const Route = createFileRoute("/pending")({
	loader: async () => {
		const status = await getAccessStatus({ data: { returnTo: "/pending" } });
		if (status.edge || status.member) throw redirect({ to: "/" });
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
		// The session can no longer be re-checked (no refresh token, or a
		// refused one): signing in again reads the groups afresh.
		if (!next.signedIn) {
			window.location.assign(status.signInUrl);
			return;
		}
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

	const inviteOnly = status.signup !== "request";
	return (
		<WaitingPage
			appName={app.displayName}
			text={
				inviteOnly ? (
					<span data-testid="access-invite-only">
						You are signed in as <strong>{status.username}</strong>, who is not
						a member of {app.displayName}. Ask the owner to invite you.
					</span>
				) : (
					<span data-testid="access-pending">
						You are signed in as <strong>{status.username}</strong>. Your
						request to use {app.displayName} is waiting for an admin to approve
						it.
						{status.requestedAt
							? ` Requested ${formatUtc(status.requestedAt)}.`
							: null}
					</span>
				)
			}
			signOutHref={status.signOutUrl ?? undefined}
			action={
				<>
					{stillWaiting ? (
						<output className="text-sm text-muted-foreground">
							{inviteOnly ? "Not a member yet." : "Not approved yet."}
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
