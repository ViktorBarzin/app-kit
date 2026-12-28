import { ArrowLeftIcon, SearchIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { buttonVariants } from "../components/ui/button.js";
import { Input } from "../components/ui/input.js";
import { Tabs, TabsList, TabsTrigger } from "../components/ui/tabs.js";
import { cn } from "../lib/utils.js";
import type { LinkComponent } from "../shell/nav.js";
import { PageHeader } from "../shell/page-header.js";
import { PHONE_TARGET } from "./tap.js";

/** One filter tab. With no `match` it shows every item. */
export type ListFilter<T> = {
	value: string;
	label: ReactNode;
	match?: (item: T) => boolean;
};

export type ListDetailLabels = {
	/** The search box's label and placeholder. */
	search: string;
	/** The phone's link back from the detail to the list. */
	back: ReactNode;
	/** Shown when the search and filter leave no items. */
	noMatches: ReactNode;
	/** Shown in the detail pane when no item is selected. */
	nothingSelected: ReactNode;
};

const DEFAULT_LABELS: ListDetailLabels = {
	search: "Search",
	back: "Back",
	noMatches: "Nothing matches.",
	nothingSelected: "Select an item to see it here.",
};

/**
 * A filterable list beside the selected item's detail. The selection lives
 * in the app's URL: each item links to `itemTo(item)`, and the app passes
 * the selected id back. On desktop the two panes sit side by side; below md
 * CSS shows the list alone, or the detail alone with a back link to
 * `backTo` when an item is selected, so the first frame is right without JS.
 *
 * Each item is a link, so `renderItem` must not render links or buttons.
 */
export function ListDetail<T>({
	title,
	description,
	actions,
	items,
	getId,
	itemTo,
	selectedId,
	renderItem,
	renderDetail,
	searchText,
	filters,
	backTo,
	LinkComponent,
	labels,
}: {
	title?: ReactNode;
	description?: ReactNode;
	actions?: ReactNode;
	items: readonly T[];
	getId: (item: T) => string;
	/** Where an item's link goes; that page passes the item's id as `selectedId`. */
	itemTo: (item: T) => string;
	selectedId?: string | null;
	renderItem: (item: T) => ReactNode;
	renderDetail: (item: T) => ReactNode;
	/** The text the search box matches, case-insensitive. Omit for no search box. */
	searchText?: (item: T) => string;
	/** Filter tabs; the first is selected at first. Omit for no tabs. */
	filters?: ListFilter<T>[];
	/** The list's own URL, for the phone's back link. */
	backTo: string;
	LinkComponent: LinkComponent;
	labels?: Partial<ListDetailLabels>;
}) {
	const copy = { ...DEFAULT_LABELS, ...labels };
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState(filters?.[0]?.value);
	const match = filters?.find((f) => f.value === filter)?.match;
	const needle = query.trim().toLowerCase();
	const visible = items.filter(
		(item) =>
			(!match || match(item)) &&
			(!needle ||
				!searchText ||
				searchText(item).toLowerCase().includes(needle)),
	);
	const selected =
		selectedId == null
			? undefined
			: items.find((item) => getId(item) === selectedId);
	const showingDetail = selectedId != null;

	return (
		<div data-slot="list-detail-page" className="flex flex-1 flex-col">
			{title ? (
				<PageHeader
					title={title}
					description={description}
					actions={actions}
					className={showingDetail ? "max-md:hidden" : undefined}
				/>
			) : null}
			<div
				data-slot="list-detail"
				className="grid flex-1 items-start gap-4 p-4 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] md:p-6 lg:gap-6"
			>
				<div
					data-slot="list-detail-list"
					className={cn(
						"flex min-w-0 flex-col gap-3",
						showingDetail && "max-md:hidden",
					)}
				>
					{searchText ? (
						<div className="relative">
							<SearchIcon
								aria-hidden="true"
								className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
							/>
							<Input
								type="search"
								aria-label={copy.search}
								placeholder={copy.search}
								onInput={(event) => setQuery(event.currentTarget.value)}
								className={cn("pl-8", PHONE_TARGET)}
							/>
						</div>
					) : null}
					{filters?.length ? (
						<Tabs
							value={filter}
							onValueChange={(value) => setFilter(String(value))}
						>
							{/* h-auto! lets the 44px triggers set the list's height on phones. */}
							<TabsList className="w-full max-md:h-auto!">
								{filters.map((f) => (
									<TabsTrigger
										key={f.value}
										value={f.value}
										className={PHONE_TARGET}
									>
										{f.label}
									</TabsTrigger>
								))}
							</TabsList>
						</Tabs>
					) : null}
					{visible.length ? (
						<ul className="flex flex-col gap-2">
							{visible.map((item) => {
								const active = getId(item) === selectedId;
								return (
									<li key={getId(item)}>
										<LinkComponent
											to={itemTo(item)}
											data-slot="list-detail-item"
											aria-current={active ? "page" : undefined}
											data-active={active ? "" : undefined}
											className={cn(
												"flex flex-col items-start gap-2 rounded-lg border p-3 text-left text-sm transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 data-active:bg-muted",
												PHONE_TARGET,
											)}
										>
											{renderItem(item)}
										</LinkComponent>
									</li>
								);
							})}
						</ul>
					) : (
						<p className="py-6 text-center text-sm text-muted-foreground">
							{copy.noMatches}
						</p>
					)}
				</div>
				<div
					data-slot="list-detail-detail"
					className={cn(
						"flex min-w-0 flex-col gap-4",
						!showingDetail && "max-md:hidden",
					)}
				>
					<LinkComponent
						to={backTo}
						data-slot="list-detail-back"
						className={cn(
							buttonVariants({ variant: "ghost", size: "sm" }),
							"-ml-2 self-start md:hidden",
							PHONE_TARGET,
						)}
					>
						<ArrowLeftIcon aria-hidden="true" />
						{copy.back}
					</LinkComponent>
					{selected !== undefined ? (
						renderDetail(selected)
					) : (
						<p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
							{copy.nothingSelected}
						</p>
					)}
				</div>
			</div>
		</div>
	);
}
