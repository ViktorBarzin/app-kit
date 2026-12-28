/**
 * theme.css against the components: it copies the variants and keyframes
 * from shadcn/tailwind.css instead of importing it, so these tests fail
 * when a component (stock or refreshed by `shadcn add --overwrite`) uses a
 * class that theme.css leaves without CSS.
 */
import "./testdata/dom.js";
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";

const SRC = import.meta.dir;
const THEME = readFileSync(join(SRC, "theme.css"), "utf8");

/** Every Tailwind candidate in the package's markup (.tsx, tests excluded). */
function candidates(): string[] {
	const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
		.filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
		.filter((f) => !f.startsWith("testdata"));
	const scanner = new Scanner({});
	const found = scanner.scanFiles(
		files.map((f) => ({
			content: readFileSync(join(SRC, f), "utf8"),
			extension: "tsx",
		})),
	);
	return [...new Set(found)].sort();
}

async function compiler() {
	return compile('@import "tailwindcss";\n@import "./theme.css";\n', {
		base: SRC,
		onDependency() {},
	});
}

describe("theme.css", () => {
	test("library.stock-components: every variant the components use produces CSS", async () => {
		const tw = await compiler();
		const withVariant = candidates().filter((c) => c.includes(":"));
		expect(withVariant.length).toBeGreaterThan(100);
		let previous = tw.build([]);
		const unknown: string[] = [];
		for (const candidate of withVariant) {
			const next = tw.build([candidate]);
			if (next === previous) unknown.push(candidate);
			previous = next;
		}
		expect(unknown).toEqual([]);
	});

	test("library.stock-components: every animation the components use has its keyframes", async () => {
		const css = (await compiler()).build(candidates());
		const names = new Set<string>();
		for (const [, value] of css.matchAll(/animation:\s*([^;]+);/g)) {
			const token = value?.trim() ?? "";
			const viaTheme = /^var\(--(animate-[\w-]+)\)$/.exec(token);
			const resolved = viaTheme
				? new RegExp(`--${viaTheme[1]}:\\s*([^;]+);`).exec(css)?.[1]
				: token;
			const name = resolved?.trim().split(/\s+/)[0];
			if (name && name !== "none") names.add(name);
		}
		expect(names.size).toBeGreaterThan(0);
		const missing = [...names].filter((n) => !css.includes(`@keyframes ${n}`));
		expect(missing).toEqual([]);
	});

	test("mode.follows-device: the device's dark set equals the dark choice's set", () => {
		const block = (re: RegExp) =>
			(re.exec(THEME)?.[1] ?? "")
				.split("\n")
				.map((l) => l.trim())
				.filter(Boolean);
		const chosen = block(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/);
		const device = block(
			/@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme\]\)\s*\{([^}]*)\}/,
		);
		expect(chosen.length).toBeGreaterThan(30);
		expect(device).toEqual(chosen);
	});

	test("mode.follows-device: an app's light-only override leaves a dark choice and a dark device alike", async () => {
		const tw = await compile(
			'@import "tailwindcss";\n@import "./theme.css";\n:root { --background: oklch(0.98 0.01 90); }\n',
			{ base: SRC, onDependency() {} },
		);
		// happy-dom applies the cascade: specificity, source order and media queries.
		const device = (
			window as unknown as {
				happyDOM: { settings: { device: { prefersColorScheme: string } } };
			}
		).happyDOM.settings.device;
		const deviceScheme = device.prefersColorScheme;
		const root = document.documentElement;
		const css = tw.build([]);
		// A fresh stylesheet per reading: happy-dom caches computed styles
		// and does not drop the cache when the device scheme changes.
		const background = (scheme: "light" | "dark", choice?: "dark") => {
			device.prefersColorScheme = scheme;
			if (choice) root.dataset.theme = choice;
			else root.removeAttribute("data-theme");
			const style = document.createElement("style");
			style.textContent = css;
			document.head.append(style);
			try {
				return getComputedStyle(root).getPropertyValue("--background").trim();
			} finally {
				style.remove();
			}
		};
		try {
			expect(background("light")).toBe("oklch(0.98 0.01 90)");
			expect(background("dark")).toBe("oklch(0.145 0 0)");
			expect(background("light", "dark")).toBe("oklch(0.145 0 0)");
		} finally {
			root.removeAttribute("data-theme");
			device.prefersColorScheme = deviceScheme;
		}
	});

	test("theme.font-self-hosted: Geist comes from the package's files, with no remote font URL", async () => {
		const css = (await compiler()).build(["font-sans"]);
		expect(css).toContain("font-family: 'Geist Variable'");
		const urls = [...css.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1] ?? "");
		expect(urls.length).toBeGreaterThan(0);
		expect(urls.filter((u) => /^["']?(https?:)?\/\//.test(u))).toEqual([]);
	});
});
