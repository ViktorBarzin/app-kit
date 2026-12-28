import { createHash } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against the BUILT server (`bun run build` first) with a
 * real Postgres (TEST_DATABASE_URL), in both modes:
 * - `desktop-chromium`: the mock Authentik, started by e2e/stack.ts;
 * - `cloud`: cloud mode behind a fake Cloud edge, started by
 *   e2e/cloud-stack.ts (e2e/cloud.spec.ts).
 * A real browser is the only check that catches a server-only module leaking
 * into the client bundle: build, tsc and curl all pass, and hydration fails
 * with "Buffer is not defined".
 */
async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			server.close(() =>
				typeof address === "object" && address
					? resolve(address.port)
					: reject(new Error("no port")),
			);
		});
	});
}

/**
 * Local runs keep every temp file in RAM: the profile Chromium makes on each
 * launch, the trace recorded for every test (kept only on failure), and the
 * specs' own scratch. On the devvm TMPDIR may point at the root disk, a
 * 7200rpm spindle shared with etcd. One directory per checkout, so parallel
 * worktrees never clear each other's results. Workers and browsers inherit
 * TMPDIR from this process.
 */
if (!process.env.CI && existsSync("/dev/shm")) {
	const checkout = createHash("sha1")
		.update(process.cwd())
		.digest("hex")
		.slice(0, 8);
	process.env.TMPDIR = `/dev/shm/app-e2e-${checkout}`;
	mkdirSync(process.env.TMPDIR, { recursive: true });
}

// Workers inherit the env, so they see the ports the main process chose.
process.env.E2E_PORT ??= String(await freePort());
process.env.E2E_CONTROL_PORT ??= String(await freePort());
process.env.E2E_CLOUD_PORT ??= String(await freePort());
process.env.E2E_CLOUD_CONTROL_PORT ??= String(await freePort());
const port = Number(process.env.E2E_PORT);
const cloudPort = Number(process.env.E2E_CLOUD_PORT);

export default defineConfig({
	testDir: "./e2e",
	// Locally under the RAM TMPDIR set above. CI keeps test-results/, which it
	// uploads on failure.
	outputDir: process.env.CI ? "test-results" : `${tmpdir()}/test-results`,
	// The specs share one mock provider session; run them one at a time.
	workers: 1,
	forbidOnly: Boolean(process.env.CI),
	retries: 0,
	reporter: "list",
	timeout: 30_000,
	use: {
		baseURL: `http://127.0.0.1:${port}`,
		trace: "retain-on-failure",
	},
	projects: [
		{
			name: "desktop-chromium",
			testIgnore: /cloud\.spec\.ts$/,
			use: { ...devices["Desktop Chrome"] },
		},
		{
			name: "cloud",
			testMatch: /cloud\.spec\.ts$/,
			use: {
				...devices["Desktop Chrome"],
				baseURL: `http://127.0.0.1:${cloudPort}`,
			},
		},
	],
	webServer: [
		{
			command: "bun e2e/stack.ts",
			url: `http://127.0.0.1:${port}/healthz`,
			reuseExistingServer: false,
			timeout: 60_000,
			gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
			env: {
				E2E_PORT: String(port),
				E2E_CONTROL_PORT: String(process.env.E2E_CONTROL_PORT),
				TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
			},
		},
		{
			command: "bun e2e/cloud-stack.ts",
			url: `http://127.0.0.1:${cloudPort}/healthz`,
			reuseExistingServer: false,
			timeout: 60_000,
			gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
			env: {
				E2E_CLOUD_PORT: String(cloudPort),
				E2E_CLOUD_CONTROL_PORT: String(process.env.E2E_CLOUD_CONTROL_PORT),
				TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
			},
		},
	],
});
