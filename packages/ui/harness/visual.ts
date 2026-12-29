/**
 * `bun run test:visual [-- playwright args]`: builds the harness and runs the
 * screenshot suite (test/visual) inside the official Playwright image pinned
 * to the installed @playwright/test, so every machine draws the same pixels
 * (library.visual-checks). `test:visual:update` passes --update-snapshots to
 * write new baselines; commit them to accept the difference.
 *
 * Needs Docker and a built package (`bun run build` at the repo root): the
 * harness imports dist/, the way an app does.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const pkg = resolve(import.meta.dir, "..");
const repo = resolve(pkg, "../..");

if (!existsSync(join(pkg, "dist/patterns/index.js"))) {
	console.error("packages/ui/dist is missing: run `bun run build` first.");
	process.exit(1);
}

/**
 * The Playwright image, pinned to a digest like every image in CI
 * (scripts/workflows.test.ts). Its tag must name the installed
 * @playwright/test: the browser build and the test runner ship together.
 * To upgrade, bump @playwright/test, then take the new tag's digest from
 * `docker pull mcr.microsoft.com/playwright:v<version>-noble`.
 */
const PLAYWRIGHT_IMAGE =
	"mcr.microsoft.com/playwright:v1.65.0-noble@sha256:9beb546099e11f52d62e505537914870e01a67e0e6b00ae41da4775324e73dbe";

const { version } = JSON.parse(
	readFileSync(join(pkg, "node_modules/@playwright/test/package.json"), "utf8"),
) as { version: string };
if (!PLAYWRIGHT_IMAGE.includes(`:v${version}-noble@`)) {
	console.error(
		`harness/visual.ts: PLAYWRIGHT_IMAGE does not match @playwright/test ${version}; pin the v${version}-noble image by its digest.`,
	);
	process.exit(1);
}
const image = PLAYWRIGHT_IMAGE;

// The repo is mounted at its own path: node_modules holds relative links.
const script = [
	"node node_modules/vite/bin/vite.js build -c harness/vite.config.ts --logLevel warn",
	'node node_modules/@playwright/test/cli.js test -c test/visual/playwright.config.ts "$@"',
].join(" && ");

const uid = process.getuid?.() ?? 0;
const gid = process.getgid?.() ?? 0;
const run = Bun.spawnSync(
	[
		"docker",
		"run",
		"--rm",
		"--init",
		"--ipc=host",
		`--user=${uid}:${gid}`,
		"--env=HOME=/tmp",
		...(process.env.CI ? ["--env=CI"] : []),
		`--volume=${repo}:${repo}`,
		`--workdir=${pkg}`,
		image,
		"sh",
		"-c",
		script,
		"visual",
		...process.argv.slice(2),
	],
	{ stdio: ["inherit", "inherit", "inherit"] },
);
process.exit(run.exitCode ?? 1);
