import { describe, expect, test } from "bun:test";
import { fireEvent, render, within } from "@testing-library/react";
import {
	createDataTableColumnHelper,
	DataTable,
	DataTableColumnHeader,
} from "./data-table.js";
import { withDom } from "./testdata/dom.js";

withDom();

interface Row {
	id: string;
	name: string;
	amount: number;
}

const rows: Row[] = Array.from({ length: 25 }, (_, i) => ({
	id: `row-${i + 1}`,
	name: `Item ${String(i + 1).padStart(2, "0")}`,
	amount: (i * 7) % 25,
}));

const column = createDataTableColumnHelper<Row>();
const columns = column.columns([
	column.accessor("name", {
		header: ({ column }) => (
			<DataTableColumnHeader column={column} title="Name" />
		),
	}),
	column.accessor("amount", {
		header: ({ column }) => (
			<DataTableColumnHeader column={column} title="Amount" />
		),
	}),
]);

const bodyNames = (view: ReturnType<typeof render>) =>
	within(view.container.querySelector("tbody") as HTMLElement)
		.getAllByRole("row")
		.map((row) => row.querySelector("td")?.textContent);

describe("DataTable", () => {
	test("pattern.dashboard: the table pages its rows", () => {
		const view = render(
			<DataTable columns={columns} data={rows} pageSize={10} />,
		);
		expect(bodyNames(view)).toHaveLength(10);
		expect(view.getByText("Page 1 of 3")).toBeTruthy();
		fireEvent.click(view.getByRole("button", { name: "Go to next page" }));
		expect(view.getByText("Page 2 of 3")).toBeTruthy();
		expect(bodyNames(view)[0]).toBe("Item 11");
		fireEvent.click(view.getByRole("button", { name: "Go to last page" }));
		expect(bodyNames(view)).toHaveLength(5);
		expect(
			(
				view.getByRole("button", {
					name: "Go to next page",
				}) as HTMLButtonElement
			).disabled,
		).toBe(true);
	});

	test("pattern.dashboard: a column header sorts the rows, ascending then descending", () => {
		const view = render(
			<DataTable columns={columns} data={rows} pageSize={30} />,
		);
		fireEvent.click(view.getByRole("button", { name: /Amount/ }));
		const amounts = () =>
			within(view.container.querySelector("tbody") as HTMLElement)
				.getAllByRole("row")
				.map((row) => Number(row.querySelectorAll("td")[1]?.textContent));
		const ascending = [...rows.map((r) => r.amount)].sort((a, b) => a - b);
		expect(amounts()).toEqual(ascending);
		fireEvent.click(view.getByRole("button", { name: /Amount/ }));
		expect(amounts()).toEqual([...ascending].reverse());
	});

	test("pattern.dashboard: no rows shows the empty text", () => {
		const view = render(
			<DataTable columns={columns} data={[]} empty="Nothing yet" />,
		);
		expect(view.getByText("Nothing yet")).toBeTruthy();
	});
});
