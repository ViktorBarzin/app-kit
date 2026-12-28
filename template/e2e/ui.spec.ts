import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

import { app } from "../src/app.config";
import { addUser, signedInPage } from "./fixtures";

/*
 * The first frame, before any of the app's JavaScript runs: these tests
 * block every script file and reload, so the page is the server's HTML,
 * the stylesheet and the inline colour-mode script in <head>.
 */
async function blockScriptFiles(page: Page): Promise<() => number> {
	let blocked = 0;
	await page.route("**/*", (route) => {
		if (route.request().resourceType() !== "script") return route.continue();
		blocked += 1;
		return route.abort();
	});
	return () => blocked;
}

const sidebar = (page: Page) => page.locator('[data-slot="sidebar-container"]');
const tabBar = (page: Page) => page.getByRole("navigation", { name: "Main" });

for (const { width, shows } of [
	{ width: 1280, shows: "sidebar" },
	{ width: 390, shows: "tab bar" },
] as const) {
	test(`shell.no-layout-flash: at ${width} px the first frame shows the ${shows}`, async ({
		browser,
	}) => {
		const email = `layout-${width}@example.com`;
		await addUser(email, [app.usersGroup]);
		const page = await signedInPage(browser, email);
		await expect(page.getByTestId("username")).toHaveText(email);
		await page.setViewportSize({ width, height: 800 });
		const blocked = await blockScriptFiles(page);
		await page.reload();
		await expect(page.getByTestId("username")).toHaveText(email);
		expect(blocked()).toBeGreaterThan(0);
		if (shows === "sidebar") {
			await expect(sidebar(page)).toBeVisible();
			await expect(sidebar(page).getByText("Home")).toBeVisible();
			await expect(tabBar(page)).toBeHidden();
		} else {
			await expect(tabBar(page)).toBeVisible();
			await expect(
				tabBar(page).getByRole("link", { name: "Home" }),
			).toBeVisible();
			await expect(sidebar(page)).toBeHidden();
		}
	});
}

/** COLOR_MODE_STORAGE_KEY in @viktorbarzin/ui/mode. */
const MODE_KEY = "viktorbarzin-ui:color-mode";

for (const width of [1280, 390]) {
	test(`mode.no-flash: at ${width} px the first frame has the stored colour mode`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		await page.goto("/");
		const blocked = await blockScriptFiles(page);

		async function firstFrame(
			device: "light" | "dark",
			stored: "light" | "dark" | null,
		) {
			await page.emulateMedia({ colorScheme: device });
			await page.evaluate(
				({ key, value }) =>
					value === null
						? localStorage.removeItem(key)
						: localStorage.setItem(key, value),
				{ key: MODE_KEY, value: stored },
			);
			await page.reload();
			return page.evaluate(() => ({
				attribute: document.documentElement.getAttribute("data-theme"),
				background: getComputedStyle(document.body).backgroundColor,
			}));
		}

		const deviceLight = await firstFrame("light", null);
		const deviceDark = await firstFrame("dark", null);
		expect(deviceLight.background).not.toBe(deviceDark.background);

		// A stored choice wins over the device, from the first frame.
		expect(await firstFrame("light", "dark")).toEqual({
			attribute: "dark",
			background: deviceDark.background,
		});
		expect(await firstFrame("dark", "light")).toEqual({
			attribute: "light",
			background: deviceLight.background,
		});
		expect(blocked()).toBeGreaterThan(0);
	});
}

test("library.is-a-dependency: the app's CSS holds the library's classes from its dist", async ({
	page,
}) => {
	// A class the library's list-detail pattern uses and this app does not.
	const libraryOnly = "data-active\\:bg-muted";
	const dist = join(
		import.meta.dirname,
		"../node_modules/@viktorbarzin/ui/dist",
	);
	expect(readFileSync(join(dist, "patterns/list-detail.js"), "utf8")).toContain(
		"data-active:bg-muted",
	);
	const own = readdirSync(join(import.meta.dirname, "../src"), {
		recursive: true,
		withFileTypes: true,
	})
		.filter((entry) => entry.isFile() && /\.(tsx?|css)$/.test(entry.name))
		.map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8"));
	expect(own.some((text) => text.includes("data-active:bg-muted"))).toBe(false);

	await page.goto("/");
	const href = await page
		.locator('link[rel="stylesheet"]')
		.first()
		.getAttribute("href");
	if (!href) throw new Error("no stylesheet link");
	const css = await (await page.request.get(href)).text();
	expect(css).toContain(libraryOnly);
});
