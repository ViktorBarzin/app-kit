import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

/*
 * library.visual-checks: every Page pattern at desktop (1280 px) and phone
 * (390 px) width, in light and dark. Baselines are in __screenshots__ next
 * to this file; run inside the pinned Playwright image (harness/visual.ts).
 */

/*
 * Tall viewports hold the longest pattern whole. A full-page capture would
 * draw the fixed sidebar, tab bar and toasts mid-page.
 */
const WIDTHS = [
	{ width: 1280, height: 960 },
	{ width: 390, height: 1440 },
] as const;
const THEMES = ["light", "dark"] as const;

/** A state to capture: a harness page, plus what a person does on it first. */
type Shot = {
	name: string;
	pattern: string;
	query?: string;
	act?: (page: Page) => Promise<void>;
	/** Only at these widths; default every width. */
	widths?: number[];
};

const SHOTS: Shot[] = [
	{
		name: "dashboard",
		pattern: "dashboard",
		act: async (page) => {
			await expect(page.locator(".recharts-area-area").first()).toBeVisible();
		},
	},
	{ name: "list-detail", pattern: "list-detail" },
	{ name: "list-detail-item", pattern: "list-detail-item", query: "id=p3" },
	{ name: "settings", pattern: "settings" },
	{
		name: "settings-delete-dialog",
		pattern: "settings",
		act: async (page) => {
			await page.getByRole("button", { name: "Delete account" }).click();
			await expect(page.getByRole("alertdialog")).toBeVisible();
		},
	},
	{
		name: "settings-toast",
		pattern: "settings",
		act: async (page) => {
			await page.getByRole("button", { name: "Save changes" }).click();
			await expect(page.getByText("Settings saved")).toBeVisible();
		},
	},
	{ name: "sign-in", pattern: "sign-in" },
	{ name: "request-access", pattern: "request-access" },
	{ name: "waiting", pattern: "waiting" },
	{ name: "empty", pattern: "empty" },
	{ name: "not-found", pattern: "not-found" },
	{
		// shell.more-tab: the phone tab bar's More sheet, open.
		name: "more-sheet",
		pattern: "dashboard",
		widths: [390],
		act: async (page) => {
			await page.getByRole("button", { name: "More" }).click();
			await expect(page.getByRole("dialog", { name: "More" })).toBeVisible();
		},
	},
	{ name: "form-controls", pattern: "form-controls" },
	{
		name: "form-controls-popover",
		pattern: "form-controls",
		act: async (page) => {
			await page.getByRole("button", { name: "About sync" }).click();
			await expect(page.getByRole("dialog", { name: "Sync" })).toBeVisible();
		},
	},
];

for (const size of WIDTHS) {
	for (const theme of THEMES) {
		test.describe(`${size.width} px ${theme}`, () => {
			test.use({ viewport: size, colorScheme: theme });

			for (const shot of SHOTS.filter(
				(s) => !s.widths || s.widths.includes(size.width),
			)) {
				test(`library.visual-checks: ${shot.name} at ${size.width} px, ${theme}`, async ({
					page,
				}) => {
					const query = shot.query ? `&${shot.query}` : "";
					await page.goto(`/?pattern=${shot.pattern}&theme=${theme}${query}`);
					// AppShell and the sign-in pages both draw a data-app-root.
					await expect(page.locator("[data-app-root]")).toBeVisible();
					await shot.act?.(page);
					// No hover state left on the control the action clicked.
					await page.mouse.move(0, 0);
					// Geist, served by the harness itself, before the capture.
					const geistFaces = await page.evaluate(async () => {
						await document.fonts.ready;
						return [...document.fonts].filter(
							(face) =>
								face.family.includes("Geist") && face.status === "loaded",
						).length;
					});
					expect(geistFaces).toBeGreaterThan(0);
					await expect(page).toHaveScreenshot(
						`${shot.name}-${size.width}-${theme}.png`,
					);
				});
			}
		});
	}
}

test("library.visual-checks: the app's Tailwind build scans the package's dist", () => {
	// A class the package's built patterns use and the harness does not.
	const className = "data-active:bg-muted";
	const harnessSrc = join(import.meta.dirname, "../../harness/src");
	for (const file of readdirSync(harnessSrc)) {
		expect(readFileSync(join(harnessSrc, file), "utf8")).not.toContain(
			className,
		);
	}
	expect(
		readFileSync(
			join(import.meta.dirname, "../../dist/patterns/list-detail.js"),
			"utf8",
		),
	).toContain(className);
	const assets = join(import.meta.dirname, "../../harness/dist/assets");
	const css = readdirSync(assets)
		.filter((file) => file.endsWith(".css"))
		.map((file) => readFileSync(join(assets, file), "utf8"))
		.join("\n");
	expect(css).toContain(".data-active\\:bg-muted");
});
