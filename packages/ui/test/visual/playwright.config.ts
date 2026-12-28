import { defineConfig } from "@playwright/test";

/**
 * Screenshot checks of every Page pattern (library.visual-checks). Run them
 * with `bun run test:visual` (or `test:visual:update` to accept a change):
 * harness/visual.ts builds the harness and runs this suite inside the
 * Playwright Docker image pinned to this package's @playwright/test, so CI
 * and a laptop draw the same pixels. A changed baseline in a commit is the
 * accepted visual difference.
 */
const port = 4179;

export default defineConfig({
	testDir: ".",
	testMatch: /\.visual\.ts$/,
	snapshotPathTemplate: "{testDir}/__screenshots__/{arg}{ext}",
	forbidOnly: Boolean(process.env.CI),
	retries: 0,
	reporter: "list",
	timeout: 30_000,
	outputDir: "../../test-results/visual",
	expect: {
		toHaveScreenshot: { animations: "disabled", caret: "hide", scale: "css" },
	},
	use: {
		baseURL: `http://127.0.0.1:${port}`,
		browserName: "chromium",
		locale: "en-GB",
		timezoneId: "UTC",
	},
	webServer: {
		// The harness is built by harness/visual.ts before this runs.
		command: `node node_modules/vite/bin/vite.js preview -c harness/vite.config.ts --port ${port}`,
		cwd: "../..",
		url: `http://127.0.0.1:${port}/`,
		reuseExistingServer: false,
		timeout: 60_000,
	},
});
