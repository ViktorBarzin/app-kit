import { describe, expect, test } from "bun:test";
import { compile } from "@tailwindcss/node";
import { fireEvent, render, screen } from "@testing-library/react";
import { withDom } from "../testdata/dom.js";
import {
	NativeSelect,
	NativeSelectOptGroup,
	NativeSelectOption,
} from "./ui/native-select.js";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover.js";
import { Progress } from "./ui/progress.js";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group.js";
import { Slider } from "./ui/slider.js";
import { Toggle } from "./ui/toggle.js";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group.js";

withDom();

describe("form controls", () => {
	test("library.form-controls: NativeSelect is a native select with options and groups", () => {
		render(
			<NativeSelect aria-label="Store" defaultValue="b">
				<NativeSelectOption value="a">A</NativeSelectOption>
				<NativeSelectOptGroup label="More">
					<NativeSelectOption value="b">B</NativeSelectOption>
				</NativeSelectOptGroup>
			</NativeSelect>,
		);
		const select = screen.getByRole("combobox", { name: "Store" });
		expect(select.tagName).toBe("SELECT");
		expect((select as HTMLSelectElement).value).toBe("b");
		fireEvent.change(select, { target: { value: "a" } });
		expect((select as HTMLSelectElement).value).toBe("a");
	});

	test("library.form-controls: Slider is a slider with its value", () => {
		const view = render(<Slider aria-label="Volume" defaultValue={[30]} />);
		// Base UI hides the thumb until it has measured the track, which
		// happy-dom never does, so the range input is found by its type.
		const slider = view.container.querySelector('input[type="range"]');
		expect(slider).not.toBeNull();
		expect(slider?.getAttribute("aria-valuenow")).toBe("30");
	});

	test("library.form-controls: ToggleGroup presses one item at a time", () => {
		render(
			<ToggleGroup aria-label="Range" defaultValue={["7"]}>
				<ToggleGroupItem value="7">7 days</ToggleGroupItem>
				<ToggleGroupItem value="30">30 days</ToggleGroupItem>
			</ToggleGroup>,
		);
		const week = screen.getByRole("button", { name: "7 days" });
		const month = screen.getByRole("button", { name: "30 days" });
		expect(week.getAttribute("aria-pressed")).toBe("true");
		fireEvent.click(month);
		expect(month.getAttribute("aria-pressed")).toBe("true");
		expect(week.getAttribute("aria-pressed")).toBe("false");
	});

	test("library.form-controls: Progress is a progress bar with its value", () => {
		render(<Progress aria-label="Upload" value={40} />);
		const bar = screen.getByRole("progressbar");
		expect(bar.getAttribute("aria-valuenow")).toBe("40");
	});

	test("library.form-controls: Popover opens its content from the trigger", async () => {
		render(
			<Popover>
				<PopoverTrigger>Fresh</PopoverTrigger>
				<PopoverContent>Updated today</PopoverContent>
			</Popover>,
		);
		expect(screen.queryByText("Updated today")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Fresh" }));
		expect(await screen.findByText("Updated today")).toBeTruthy();
	});

	test("library.form-controls: RadioGroup checks one radio at a time", () => {
		render(
			<RadioGroup aria-label="Language" defaultValue="en">
				<RadioGroupItem value="en" aria-label="English" />
				<RadioGroupItem value="bg" aria-label="Bulgarian" />
			</RadioGroup>,
		);
		expect(screen.getByRole("radiogroup")).toBeTruthy();
		const en = screen.getByRole("radio", { name: "English" });
		const bg = screen.getByRole("radio", { name: "Bulgarian" });
		expect(en.getAttribute("aria-checked")).toBe("true");
		fireEvent.click(bg);
		expect(bg.getAttribute("aria-checked")).toBe("true");
		expect(en.getAttribute("aria-checked")).toBe("false");
	});
});

/** The smallest min-height, in spacing units, an element's classes give below md. */
async function phoneMinHeight(el: Element): Promise<number> {
	const tw = await compile(
		'@import "tailwindcss";\n@import "../theme.css";\n',
		{
			base: import.meta.dir,
			onDependency() {},
		},
	);
	let best = 0;
	for (const c of el.classList) {
		if (!c.startsWith("max-md:")) continue;
		const css = tw.build([c]);
		const m =
			/@media \(width < 48rem\)\s*\{[^}]*min-height: calc\(var\(--spacing\) \* (\d+)\)/.exec(
				css,
			);
		if (m) best = Math.max(best, Number(m[1]));
	}
	return best;
}

describe("phone controls", () => {
	test("library.phone-controls: the new buttons and form controls are at least 44px tall on phones", async () => {
		render(
			<>
				<NativeSelect aria-label="Store">
					<NativeSelectOption value="a">A</NativeSelectOption>
				</NativeSelect>
				<NativeSelect aria-label="Small" size="sm">
					<NativeSelectOption value="a">A</NativeSelectOption>
				</NativeSelect>
				<Toggle size="sm">Bold</Toggle>
				<ToggleGroup aria-label="Range">
					<ToggleGroupItem value="7">7 days</ToggleGroupItem>
				</ToggleGroup>
			</>,
		);
		const controls = [
			screen.getByRole("combobox", { name: "Store" }),
			screen.getByRole("combobox", { name: "Small" }),
			screen.getByRole("button", { name: "Bold" }),
			screen.getByRole("button", { name: "7 days" }),
		];
		const short: string[] = [];
		for (const el of controls) {
			// 11 spacing units of 0.25rem is 44px.
			if ((await phoneMinHeight(el)) < 11)
				short.push(el.outerHTML.slice(0, 60));
		}
		expect(short).toEqual([]);
	});
});
