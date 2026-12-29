import { TrendingDownIcon, TrendingUpIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "../components/ui/badge.js";
import {
	Card,
	CardAction,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "../components/ui/card.js";
import { cn } from "../lib/utils.js";
import { PageHeader } from "../shell/page-header.js";

/** One number on the dashboard. */
export type Stat = {
	label: ReactNode;
	value: ReactNode;
	/** The change shown in a badge, for example "+12.5%". */
	change?: ReactNode;
	/** Which way the change goes; picks the badge's arrow. */
	trend?: "up" | "down";
	/** One line under the number. */
	note?: ReactNode;
};

/** A card with one number, after dashboard-01's SectionCards. */
export function StatCard({
	label,
	value,
	change,
	trend,
	note,
	className,
}: Stat & { className?: string }) {
	const Arrow = trend === "down" ? TrendingDownIcon : TrendingUpIcon;
	return (
		<Card
			data-slot="stat-card"
			data-trend={trend}
			className={cn(
				"@container/card bg-linear-to-t from-primary/5 to-card shadow-xs dark:bg-card",
				className,
			)}
		>
			<CardHeader>
				<CardDescription>{label}</CardDescription>
				<CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">
					{value}
				</CardTitle>
				{change !== undefined ? (
					<CardAction>
						<Badge variant="outline" data-slot="stat-card-change">
							{trend ? <Arrow aria-hidden="true" /> : null}
							{change}
						</Badge>
					</CardAction>
				) : null}
			</CardHeader>
			{note ? (
				<CardFooter className="text-sm text-muted-foreground">
					{note}
				</CardFooter>
			) : null}
		</Card>
	);
}

/**
 * The dashboard page, after shadcn's dashboard-01: stat cards, a chart and a
 * table. The chart and the table are slots, so this entry loads neither
 * Recharts nor TanStack Table; pass a chart from `@viktorbarzin/ui/chart`
 * and a DataTable from `@viktorbarzin/ui/data-table`.
 */
export function Dashboard({
	title,
	description,
	actions,
	stats,
	chart,
	table,
	children,
}: {
	title: ReactNode;
	description?: ReactNode;
	actions?: ReactNode;
	stats: Stat[];
	chart?: ReactNode;
	table?: ReactNode;
	/** More content below the table. */
	children?: ReactNode;
}) {
	return (
		<div data-slot="dashboard" className="@container/main flex flex-1 flex-col">
			<PageHeader title={title} description={description} actions={actions} />
			<div className="flex flex-col gap-4 py-4 md:gap-6">
				{stats.length ? (
					<div className="grid grid-cols-1 gap-4 px-4 md:px-6 @xl/main:grid-cols-2 @5xl/main:grid-cols-4">
						{stats.map((stat, i) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: stats have no id and keep their order
							<StatCard key={i} {...stat} />
						))}
					</div>
				) : null}
				{chart ? <div className="px-4 md:px-6">{chart}</div> : null}
				{table ? <div className="px-4 md:px-6">{table}</div> : null}
				{children ? <div className="px-4 md:px-6">{children}</div> : null}
			</div>
		</div>
	);
}
