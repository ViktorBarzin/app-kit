import { createFileRoute, redirect } from "@tanstack/react-router";
import { buttonVariants, cn, Field, FieldLabel } from "@viktorbarzin/ui";
import { ModeSwitch } from "@viktorbarzin/ui/mode";
import { SettingsSection } from "@viktorbarzin/ui/patterns";
import { PageHeader } from "@viktorbarzin/ui/shell";

import { getAccessStatus } from "#/server/access.functions";

/**
 * The person's account: who is signed in, sign-out and the colour mode
 * (light, dark or the device's, remembered in this browser).
 */
export const Route = createFileRoute("/account")({
	loader: async () => {
		const status = await getAccessStatus({ data: { returnTo: "/" } });
		if (!status.signedIn)
			throw redirect({ href: status.signInUrl, reloadDocument: true });
		return status;
	},
	component: AccountPage,
});

function AccountPage() {
	const status = Route.useLoaderData();
	return (
		<div className="mx-auto flex w-full max-w-2xl flex-col">
			<PageHeader title="Account" />
			<div className="flex flex-col gap-6 p-4 md:p-6">
				<SettingsSection title="Signed in" description={status.username}>
					{status.signOutUrl ? (
						<a
							href={status.signOutUrl}
							className={cn(
								buttonVariants({ variant: "outline" }),
								"self-start max-md:min-h-11",
							)}
						>
							Sign out
						</a>
					) : null}
				</SettingsSection>
				<SettingsSection title="Appearance">
					<Field orientation="horizontal">
						<FieldLabel>Colour mode</FieldLabel>
						<ModeSwitch />
					</Field>
				</SettingsSection>
			</div>
		</div>
	);
}
