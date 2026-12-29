/**
 * AGENTS.md, "Replacing the example", names every test that drives the
 * example (`/api/items`, the "New item" label, the `items` and `no-items`
 * test ids, `/silent-item`). An agent that follows the section deletes the
 * example; a suite the section does not name then fails with nothing
 * pointing at it. Once the example is replaced, nothing matches and this
 * passes.
 */
import { describe, expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";

const APP_DIR = resolve(import.meta.dir, "..");
const ROOTS = ["src", "e2e"];
const IGNORED = new Set(["node_modules", ".output", ".nitro", ".tanstack"]);

/**
 * A use of the running example: `/api/items` at the start of a path (after
 * a quote or an origin placeholder, so a made-up URL such as
 * `http://app.invalid/api/items` is not one), its label, its test ids, or
 * the resync test's back-door route.
 */
const USES_EXAMPLE =
	/["'`}]\/api\/items|"New item"|"no-items"|getByTestId\("items"\)|\/silent-item/;

/** The files that check the plumbing through the example. */
const isTestFile = (path: string) =>
	/\.(test|spec)\.tsx?$/.test(path) || path === "e2e/stack.ts";

async function listFiles(dir: string): Promise<string[]> {
	const out: string[] = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		if (IGNORED.has(entry.name)) continue;
		const path = join(dir, entry.name);
		if (entry.isDirectory()) out.push(...(await listFiles(path)));
		else out.push(path);
	}
	return out;
}

async function replacingSection(): Promise<string> {
	const text = await readFile(join(APP_DIR, "AGENTS.md"), "utf8");
	const start = text.indexOf("\n## Replacing the example");
	if (start < 0) return "";
	const end = text.indexOf("\n## ", start + 1);
	return text.slice(start, end < 0 ? undefined : end);
}

describe("AGENTS.md, Replacing the example", () => {
	test("names every test that drives the example", async () => {
		const users: string[] = [];
		for (const root of ROOTS) {
			for (const file of await listFiles(join(APP_DIR, root))) {
				const path = relative(APP_DIR, file);
				if (!isTestFile(path)) continue;
				if (USES_EXAMPLE.test(await readFile(file, "utf8"))) users.push(path);
			}
		}
		if (users.length === 0) return;
		const section = await replacingSection();
		const unnamed = users.filter(
			(path) => !section.includes(`${basename(path)}\``),
		);
		expect(unnamed).toEqual([]);
	});
});
