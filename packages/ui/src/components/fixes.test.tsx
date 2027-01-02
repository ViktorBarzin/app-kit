/**
 * The listed fixes to the stock shadcn components (specs/001-ui: the
 * library.* requirements). Each test reads the classes a component renders
 * and, where the class is an arbitrary value, the CSS Tailwind makes of it.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { compile } from "@tailwindcss/node";
import { render } from "@testing-library/react";
import { withDom } from "../testdata/dom.js";
import { AlertDialog, AlertDialogContent } from "./ui/alert-dialog.js";
import { Button } from "./ui/button.js";
import { Card, CardTitle } from "./ui/card.js";
import { Checkbox } from "./ui/checkbox.js";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog.js";
import { Drawer, DrawerContent } from "./ui/drawer.js";
import { Empty, EmptyTitle } from "./ui/empty.js";
import { Input } from "./ui/input.js";
import { NativeSelect } from "./ui/native-select.js";
import { Select, SelectTrigger, SelectValue } from "./ui/select.js";
import { Sheet, SheetContent, SheetTitle } from "./ui/sheet.js";
import { Switch } from "./ui/switch.js";
import { Textarea } from "./ui/textarea.js";
import { Toggle } from "./ui/toggle.js";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group.js";

withDom();

const classesOf = (el: Element | null) =>
	(el?.getAttribute("class") ?? "").split(/\s+/);

const slot = (name: string) =>
	document.body.querySelector(`[data-slot="${name}"]`);

/** The CSS Tailwind generates for the given classes, with the theme loaded. */
async function cssFor(classes: string[]): Promise<string> {
	const tw = await compile(
		'@import "tailwindcss";\n@import "../theme.css";\n',
		{ base: join(import.meta.dir), onDependency() {} },
	);
	return tw.build(classes);
}

const sizes = ["default", "xs", "sm", "lg"] as const;
const iconSizes = ["icon", "icon-xs", "icon-sm", "icon-lg"] as const;

describe("library.phone-controls", () => {
	test("library.phone-controls: every Button size is 44px tall on phones and keeps its stock height", () => {
		const stock = { default: "h-8", xs: "h-6", sm: "h-7", lg: "h-9" };
		for (const size of sizes) {
			const { getByRole, unmount } = render(<Button size={size}>Go</Button>);
			const c = classesOf(getByRole("button"));
			expect(c).toContain("max-md:min-h-11");
			expect(c).toContain(stock[size]);
			unmount();
		}
	});

	test("library.phone-controls: icon buttons are 44px square on phones and keep their stock size", () => {
		const stock = {
			icon: "size-8",
			"icon-xs": "size-6",
			"icon-sm": "size-7",
			"icon-lg": "size-9",
		};
		for (const size of iconSizes) {
			const { getByRole, unmount } = render(
				<Button size={size} aria-label="Go" />,
			);
			const c = classesOf(getByRole("button"));
			expect(c).toContain("max-md:min-h-11");
			expect(c).toContain("max-md:min-w-11");
			expect(c).toContain(stock[size]);
			unmount();
		}
	});

	test("library.phone-controls: every Toggle size is 44px square at least on phones and keeps its stock size", () => {
		const stock = { default: "h-8", sm: "h-7", lg: "h-9" } as const;
		for (const size of ["default", "sm", "lg"] as const) {
			const { getByRole, unmount } = render(
				<Toggle size={size} aria-label="Bold" />,
			);
			const c = classesOf(getByRole("button"));
			expect(c).toContain("max-md:min-h-11");
			expect(c).toContain("max-md:min-w-11");
			expect(c).toContain(stock[size]);
			unmount();
		}
	});

	test("library.phone-controls: Input and SelectTrigger are 44px tall on phones, Textarea already is", () => {
		render(
			<>
				<Input aria-label="Name" />
				<Select>
					<SelectTrigger aria-label="Pick">
						<SelectValue />
					</SelectTrigger>
				</Select>
				<Select>
					<SelectTrigger size="sm" aria-label="Pick small">
						<SelectValue />
					</SelectTrigger>
				</Select>
				<Textarea aria-label="Notes" />
			</>,
		);
		const input = classesOf(slot("input"));
		expect(input).toContain("max-md:min-h-11");
		expect(input).toContain("h-8");
		for (const trigger of document.body.querySelectorAll(
			'[data-slot="select-trigger"]',
		)) {
			expect(classesOf(trigger)).toContain("max-md:min-h-11");
		}
		// min-h-16 is 64px on every screen: a phone target would lower it.
		const textarea = classesOf(slot("textarea"));
		expect(textarea).toContain("min-h-16");
		expect(textarea).not.toContain("max-md:min-h-11");
	});

	test("library.phone-controls: Input and NativeSelect keep 16px text on phones so iOS Safari does not zoom on focus", () => {
		render(
			<>
				<Input aria-label="Name" />
				<NativeSelect aria-label="Kind" />
			</>,
		);
		for (const name of ["input", "native-select"]) {
			const c = classesOf(slot(name));
			expect(c).toContain("text-base");
			expect(c).toContain("md:text-sm");
			expect(c).not.toContain("text-sm");
		}
	});

	test("library.phone-controls: Checkbox and Switch keep their drawn size and get a 44px hit area on phones", async () => {
		render(
			<>
				<Checkbox aria-label="Agree" />
				<Switch aria-label="On" />
				<Switch size="sm" aria-label="Small" />
			</>,
		);
		const box = classesOf(slot("checkbox"));
		expect(box).toContain("size-4");
		expect(box).toContain("max-md:after:inset-[calc(50%-22px)]");
		for (const sw of document.body.querySelectorAll('[data-slot="switch"]')) {
			const c = classesOf(sw);
			expect(c).toContain("data-[size=default]:h-[18.4px]");
			expect(c).toContain("max-md:after:inset-y-[calc(50%-22px)]");
		}
		const css = await cssFor([
			"max-md:after:inset-[calc(50%-22px)]",
			"max-md:after:inset-y-[calc(50%-22px)]",
		]);
		expect(css).toContain("inset: calc(50% - 22px)");
		expect(css).toContain("inset-block: calc(50% - 22px)");
		expect(css).toContain("@media (width < 48rem)");
	});
});

describe("library.overlay-fits", () => {
	const SCREEN_DIALOG =
		"max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))]";

	test("library.overlay-fits: DialogContent is no taller than the screen and scrolls inside", () => {
		render(
			<Dialog open>
				<DialogContent>
					<DialogTitle>Tall</DialogTitle>
				</DialogContent>
			</Dialog>,
		);
		const c = classesOf(slot("dialog-content"));
		expect(c).toContain(SCREEN_DIALOG);
		expect(c).toContain("overflow-y-auto");
	});

	test("library.overlay-fits: AlertDialogContent is no taller than the screen and scrolls inside", () => {
		render(
			<AlertDialog open>
				<AlertDialogContent>Sure?</AlertDialogContent>
			</AlertDialog>,
		);
		const c = classesOf(slot("alert-dialog-content"));
		expect(c).toContain(SCREEN_DIALOG);
		expect(c).toContain("overflow-y-auto");
	});

	test("library.overlay-fits: SheetContent scrolls inside the screen, fits its width and clears the insets", () => {
		render(
			<Sheet open>
				<SheetContent side="bottom">
					<SheetTitle>Sheet</SheetTitle>
				</SheetContent>
			</Sheet>,
		);
		const c = classesOf(slot("sheet-content"));
		expect(c).toContain("overflow-y-auto");
		expect(c).toContain("max-w-full");
		expect(c).toContain(
			"data-[side=bottom]:max-h-[calc(100dvh-env(safe-area-inset-top))]",
		);
		expect(c).toContain(
			"data-[side=top]:max-h-[calc(100dvh-env(safe-area-inset-bottom))]",
		);
		for (const edge of ["top", "right", "bottom", "left"]) {
			expect(c).toContain(`p${edge[0]}-(--sheet-safe-${edge})`);
		}
		const close = classesOf(
			document.body.querySelector('[data-slot="sheet-close"]'),
		);
		expect(close).toContain("top-[calc(0.75rem+var(--sheet-safe-top))]");
		expect(close).toContain("right-[calc(0.75rem+var(--sheet-safe-right))]");
	});

	test("library.overlay-fits: a Sheet pads only the screen edges it touches", async () => {
		const css = await cssFor([
			"[--sheet-safe-top:env(safe-area-inset-top)]",
			"data-[side=bottom]:[--sheet-safe-top:0px]",
			"pt-(--sheet-safe-top)",
			"max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))]",
		]);
		expect(css).toContain("--sheet-safe-top: env(safe-area-inset-top)");
		expect(css).toContain('[data-side="bottom"]');
		expect(css).toContain("--sheet-safe-top: 0px");
		expect(css).toContain("padding-top: var(--sheet-safe-top)");
		expect(css).toContain(
			"max-height: calc(100dvh - 2rem - env(safe-area-inset-top) - env(safe-area-inset-bottom))",
		);
	});

	test("library.overlay-fits: DrawerContent scrolls its body and clears the home indicator", () => {
		render(
			<Drawer open>
				<DrawerContent>Body</DrawerContent>
			</Drawer>,
		);
		const c = classesOf(slot("drawer-content"));
		expect(c).toContain("overflow-y-auto");
		expect(c).not.toContain("overflow-hidden");
		expect(c).toContain(
			"group-data-[swipe-direction=down]/drawer-popup:pb-[env(safe-area-inset-bottom)]",
		);
	});
});

describe("library.titles-are-headings", () => {
	test("library.titles-are-headings: CardTitle and EmptyTitle are level-2 headings with the stock classes", () => {
		const view = render(
			<>
				<Card>
					<CardTitle>Plan</CardTitle>
				</Card>
				<Empty>
					<EmptyTitle>Nothing yet</EmptyTitle>
				</Empty>
			</>,
		);
		const headings = view.getAllByRole("heading", { level: 2 });
		expect(headings.map((h) => h.textContent)).toEqual(["Plan", "Nothing yet"]);
		expect(classesOf(slot("card-title"))).toEqual(
			expect.arrayContaining(["font-heading", "text-base", "font-medium"]),
		);
		expect(classesOf(slot("empty-title"))).toEqual(
			expect.arrayContaining(["font-heading", "text-sm", "font-medium"]),
		);
	});

	test("library.titles-are-headings: Tailwind's preflight resets h2 so the heading looks like the old div", async () => {
		const tw = await compile('@import "tailwindcss";\n', {
			base: join(import.meta.dir),
			onDependency() {},
		});
		const css = tw.build([]);
		expect(css).toMatch(
			/h1,\s*h2,[^{]*\{\s*font-size: inherit;\s*font-weight: inherit;/,
		);
		expect(css).toMatch(/\*, ::after, ::before[^{]*\{[^}]*margin: 0;/);
	});
});

describe("library.toggle-shows-choice", () => {
	test("library.toggle-shows-choice: the pressed item of a toggle group is filled like a primary button and hover on an unpressed item stays muted", async () => {
		for (const variant of ["default", "outline"] as const) {
			const { getByRole, unmount } = render(
				<ToggleGroup variant={variant} defaultValue={["uk"]}>
					<ToggleGroupItem value="uk">UK</ToggleGroupItem>
					<ToggleGroupItem value="bg">Bulgaria</ToggleGroupItem>
				</ToggleGroup>,
			);
			const pressed = getByRole("button", { name: "UK" });
			const other = getByRole("button", { name: "Bulgaria" });
			expect(pressed.getAttribute("aria-pressed")).toBe("true");
			expect(other.getAttribute("aria-pressed")).toBe("false");
			const c = classesOf(pressed);
			expect(c).toContain("aria-pressed:bg-primary");
			expect(c).toContain("aria-pressed:text-primary-foreground");
			expect(c).toContain("aria-pressed:hover:bg-primary/90");
			expect(c).not.toContain("aria-pressed:bg-muted");
			expect(c).toContain("hover:bg-muted");
			unmount();
		}
		// Pressed and hovered beats plain hover, so a pressed item keeps its fill.
		const css = await cssFor([
			"hover:bg-muted",
			"aria-pressed:bg-primary",
			"aria-pressed:hover:bg-primary/90",
		]);
		expect(css).toMatch(/aria-pressed[^{]*:hover|:hover[^{]*aria-pressed/);
	});

	test("library.toggle-shows-choice: a lone pressed Toggle is filled the same way", () => {
		const { getByRole } = render(<Toggle defaultPressed aria-label="Bold" />);
		const c = classesOf(getByRole("button"));
		expect(c).toContain("aria-pressed:bg-primary");
		expect(c).toContain("aria-pressed:text-primary-foreground");
	});
});
