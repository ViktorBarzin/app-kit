import { Alert, AlertDescription } from "@viktorbarzin/ui";
import { PageHeader } from "@viktorbarzin/ui/shell";

/** A route's error page: its title and the error's message. */
export function RouteError({
	title,
	error,
}: {
	title: string;
	error: unknown;
}) {
	return (
		<div className="mx-auto flex w-full max-w-2xl flex-col">
			<PageHeader title={title} />
			<div className="p-4 md:p-6">
				<Alert variant="destructive">
					<AlertDescription>
						{error instanceof Error ? error.message : String(error)}
					</AlertDescription>
				</Alert>
			</div>
		</div>
	);
}
