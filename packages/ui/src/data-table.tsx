/**
 * @viktorbarzin/ui/data-table: a table that sorts and pages, on TanStack
 * Table v9 (an optional peer). The setup follows shadcn's data-table guide
 * and the dashboard-01 block: v9 `useTable` with registered features, ghost
 * Button sort headers, and "Page x of y" pagination with icon buttons.
 */
import {
	type CellData,
	type Column,
	type ColumnDef,
	columnVisibilityFeature,
	createColumnHelper,
	createPaginatedRowModel,
	createSortedRowModel,
	FlexRender,
	type RowData,
	rowPaginationFeature,
	rowSortingFeature,
	type SortingState,
	tableFeatures,
	useTable,
} from "@tanstack/react-table";
import {
	ArrowDownIcon,
	ArrowUpDownIcon,
	ArrowUpIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	ChevronsLeftIcon,
	ChevronsRightIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "./components/ui/button.js";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "./components/ui/table.js";
import { cn } from "./lib/utils.js";
import { PHONE_ICON_TARGET, PHONE_TARGET } from "./patterns/tap.js";

/** The table features DataTable registers; column definitions are typed by them. */
export const dataTableFeatures = tableFeatures({
	columnVisibilityFeature,
	rowPaginationFeature,
	rowSortingFeature,
	paginatedRowModel: createPaginatedRowModel(),
	sortedRowModel: createSortedRowModel(),
});

export type DataTableFeatures = typeof dataTableFeatures;

/** A column definition for DataTable. */
export type DataTableColumn<
	TData extends RowData,
	TValue extends CellData = CellData,
> = ColumnDef<DataTableFeatures, TData, TValue>;

/** TanStack's column helper, typed for DataTable's features. */
export function createDataTableColumnHelper<TData extends RowData>() {
	return createColumnHelper<DataTableFeatures, TData>();
}

export interface DataTableColumnHeaderProps<
	TData extends RowData,
	TValue extends CellData,
> {
	column: Column<DataTableFeatures, TData, TValue>;
	title: string;
	className?: string;
}

/** A header that sorts its column: ascending first, then descending. */
export function DataTableColumnHeader<
	TData extends RowData,
	TValue extends CellData,
>({ column, title, className }: DataTableColumnHeaderProps<TData, TValue>) {
	if (!column.getCanSort()) return <div className={className}>{title}</div>;
	const sorted = column.getIsSorted();
	return (
		<Button
			variant="ghost"
			size="sm"
			className={cn("-ml-2.5", PHONE_TARGET, className)}
			onClick={() => column.toggleSorting(sorted === "asc")}
		>
			{title}
			{sorted === "asc" ? (
				<ArrowUpIcon />
			) : sorted === "desc" ? (
				<ArrowDownIcon />
			) : (
				<ArrowUpDownIcon />
			)}
		</Button>
	);
}

export interface DataTableProps<TData extends RowData> {
	// biome-ignore lint/suspicious/noExplicitAny: each column has its own value type, as in TanStack's own column arrays
	columns: ReadonlyArray<ColumnDef<DataTableFeatures, TData, any>>;
	data: ReadonlyArray<TData>;
	/** A stable row id; defaults to the row index. */
	getRowId?: (row: TData, index: number) => string;
	initialSorting?: SortingState;
	/** Rows per page; default 10. */
	pageSize?: number;
	/** Shown in the body when there are no rows. */
	empty?: ReactNode;
	className?: string;
}

/** A table that sorts by its headers and pages its rows. */
export function DataTable<TData extends RowData>({
	columns,
	data,
	getRowId,
	initialSorting = [],
	pageSize = 10,
	empty = "No results.",
	className,
}: DataTableProps<TData>) {
	const [sorting, setSorting] = useState<SortingState>(initialSorting);
	const [pagination, setPagination] = useState({ pageIndex: 0, pageSize });
	const table = useTable({
		features: dataTableFeatures,
		data: data as TData[],
		// biome-ignore lint/suspicious/noExplicitAny: see DataTableProps.columns
		columns: columns as ColumnDef<DataTableFeatures, TData, any>[],
		state: { sorting, pagination },
		...(getRowId ? { getRowId } : {}),
		onSortingChange: setSorting,
		onPaginationChange: setPagination,
	});
	const rows = table.getRowModel().rows;
	const pageCount = Math.max(table.getPageCount(), 1);

	return (
		<div className={cn("flex flex-col gap-4", className)}>
			<div className="overflow-hidden rounded-lg border">
				<Table>
					<TableHeader className="bg-muted">
						{table.getHeaderGroups().map((headerGroup) => (
							<TableRow key={headerGroup.id}>
								{headerGroup.headers.map((header) => (
									<TableHead key={header.id} colSpan={header.colSpan}>
										{header.isPlaceholder ? null : (
											<FlexRender header={header} />
										)}
									</TableHead>
								))}
							</TableRow>
						))}
					</TableHeader>
					<TableBody>
						{rows.length ? (
							rows.map((row) => (
								<TableRow key={row.id}>
									{row.getVisibleCells().map((cell) => (
										<TableCell key={cell.id}>
											<FlexRender cell={cell} />
										</TableCell>
									))}
								</TableRow>
							))
						) : (
							<TableRow>
								<TableCell
									colSpan={table.getVisibleLeafColumns().length}
									className="h-24 text-center text-muted-foreground"
								>
									{empty}
								</TableCell>
							</TableRow>
						)}
					</TableBody>
				</Table>
			</div>
			<div className="flex items-center justify-end gap-4">
				<div className="text-sm font-medium">
					Page {table.state.pagination.pageIndex + 1} of {pageCount}
				</div>
				<div className="flex items-center gap-2">
					<Button
						variant="outline"
						size="icon"
						className={cn("hidden size-8 lg:flex", PHONE_ICON_TARGET)}
						onClick={() => table.setPageIndex(0)}
						disabled={!table.getCanPreviousPage()}
					>
						<span className="sr-only">Go to first page</span>
						<ChevronsLeftIcon />
					</Button>
					<Button
						variant="outline"
						size="icon"
						className={cn("size-8", PHONE_ICON_TARGET)}
						onClick={() => table.previousPage()}
						disabled={!table.getCanPreviousPage()}
					>
						<span className="sr-only">Go to previous page</span>
						<ChevronLeftIcon />
					</Button>
					<Button
						variant="outline"
						size="icon"
						className={cn("size-8", PHONE_ICON_TARGET)}
						onClick={() => table.nextPage()}
						disabled={!table.getCanNextPage()}
					>
						<span className="sr-only">Go to next page</span>
						<ChevronRightIcon />
					</Button>
					<Button
						variant="outline"
						size="icon"
						className={cn("hidden size-8 lg:flex", PHONE_ICON_TARGET)}
						onClick={() => table.setPageIndex(table.getPageCount() - 1)}
						disabled={!table.getCanNextPage()}
					>
						<span className="sr-only">Go to last page</span>
						<ChevronsRightIcon />
					</Button>
				</div>
			</div>
		</div>
	);
}
