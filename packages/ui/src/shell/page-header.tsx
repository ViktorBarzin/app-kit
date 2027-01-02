import type { ReactNode } from "react";
import { cn } from "../lib/utils.js";

/**
 * The top of a page: its title, an optional line of text and actions. The
 * title takes at least 16rem (shrinking below that on tiny screens), so on a
 * phone the actions wrap under it; long words in the title break instead of
 * widening the page (shell.no-sideways-scroll).
 */
export function PageHeader({
	title,
	description,
	actions,
	className,
}: {
	title: ReactNode;
	description?: ReactNode;
	actions?: ReactNode;
	className?: string;
}) {
	return (
		<header
			data-slot="page-header"
			className={cn(
				"flex flex-wrap items-start justify-between gap-4 px-4 pt-4 pb-2 md:px-6 md:pt-6",
				className,
			)}
		>
			<div className="min-w-0 grow basis-3xs">
				<h1 className="font-heading text-2xl font-semibold tracking-tight wrap-break-word">
					{title}
				</h1>
				{description ? (
					<p className="mt-1 text-sm text-muted-foreground wrap-break-word">
						{description}
					</p>
				) : null}
			</div>
			{actions ? (
				<div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
					{actions}
				</div>
			) : null}
		</header>
	);
}
