/**
 * What each entry loads. The core entry must not reach Recharts or TanStack
 * Table, so a page without a chart or a data table does not pay for them;
 * no entry may reach the app's router or server framework.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const SRC = import.meta.dir;
const transpiler = new Bun.Transpiler({ loader: "tsx" });

/** The bare package names an entry reaches through its relative imports. */
function packagesReachedFrom(entry: string): Set<string> {
	const seen = new Set<string>();
	const packages = new Set<string>();
	const visit = (file: string) => {
		if (seen.has(file)) return;
		seen.add(file);
		for (const { path, kind } of transpiler.scanImports(
			readFileSync(file, "utf8"),
		)) {
			if (kind === "require-call" && path === "") continue;
			if (path.startsWith(".")) {
				const base = join(dirname(file), path).replace(/\.js$/, "");
				const next = [".ts", ".tsx"].map((ext) => base + ext).find(existsSync);
				if (!next) throw new Error(`${file}: cannot resolve ${path}`);
				visit(next);
			} else {
				const parts = path.split("/");
				packages.add(
					path.startsWith("@")
						? parts.slice(0, 2).join("/")
						: (parts[0] ?? path),
				);
			}
		}
	};
	visit(join(SRC, entry));
	return packages;
}

const ENTRIES = [
	"index.ts",
	"mode/index.ts",
	"shell/index.ts",
	"patterns/index.ts",
	"chart.ts",
	"data-table.tsx",
];

describe("entries", () => {
	test("the core entry does not load recharts or @tanstack/react-table", () => {
		const core = packagesReachedFrom("index.ts");
		expect(core.has("@base-ui/react")).toBe(true);
		expect(core.has("recharts")).toBe(false);
		expect(core.has("@tanstack/react-table")).toBe(false);
	});

	test("pattern.dashboard: the patterns entry takes the chart and table as slots and loads neither", () => {
		const patterns = packagesReachedFrom("patterns/index.ts");
		expect(patterns.has("recharts")).toBe(false);
		expect(patterns.has("@tanstack/react-table")).toBe(false);
	});

	test("the chart and data-table entries carry their optional peers", () => {
		expect(packagesReachedFrom("chart.ts").has("recharts")).toBe(true);
		expect(
			packagesReachedFrom("data-table.tsx").has("@tanstack/react-table"),
		).toBe(true);
	});

	test("library.no-router-import: no entry loads the app's router or server framework", () => {
		for (const entry of ENTRIES) {
			const reached = packagesReachedFrom(entry);
			expect(
				[...reached].filter(
					(p) =>
						p.startsWith("@tanstack/react-start") ||
						p.startsWith("@tanstack/react-router"),
				),
			).toEqual([]);
		}
	});

	test("library.is-a-dependency: every package an entry loads is a dependency or peer", () => {
		const manifest = JSON.parse(
			readFileSync(join(SRC, "..", "package.json"), "utf8"),
		) as {
			dependencies: Record<string, string>;
			peerDependencies: Record<string, string>;
		};
		const declared = new Set([
			...Object.keys(manifest.dependencies),
			...Object.keys(manifest.peerDependencies),
		]);
		for (const entry of ENTRIES) {
			const undeclared = [...packagesReachedFrom(entry)].filter(
				(p) => !declared.has(p),
			);
			expect({ entry, undeclared }).toEqual({ entry, undeclared: [] });
		}
	});
});
