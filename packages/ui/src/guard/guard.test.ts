/**
 * ui-guard (specs/001-ui/contracts/ui-guard.md). Each test builds a small app
 * in a temporary directory and runs the guard on it, through the rules and
 * through the CLI an app's check script runs.
 */
import { afterEach, describe, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type Finding, libraryComponents, runGuard } from "./rules.js";

const CLI = join(import.meta.dir, "cli.ts");
const apps: string[] = [];

function app(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "ui-guard-"));
	apps.push(root);
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), content);
	}
	return root;
}

afterEach(() => {
	for (const root of apps.splice(0))
		rmSync(root, { recursive: true, force: true });
});

function guard(root: string, theme?: string): Finding[] {
	return runGuard({ cwd: root, src: "src", theme: theme ?? "src/theme.css" });
}

function lines(findings: Finding[]): string[] {
	return findings.map((f) => `${f.file}:${f.line}: ${f.rule}`);
}

function cli(root: string, ...args: string[]) {
	const run = Bun.spawnSync([process.execPath, CLI, ...args], {
		cwd: root,
		env: { ...process.env, NO_COLOR: "1" },
	});
	return {
		code: run.exitCode,
		out: run.stdout.toString(),
		err: run.stderr.toString(),
	};
}

describe("library component names", () => {
	test("guard.no-local-copies: the names are every component the package's entries export", async () => {
		const pkg = JSON.parse(
			readFileSync(join(import.meta.dir, "../../package.json"), "utf8"),
		);
		const expected = new Map<string, string>();
		for (const [subpath, target] of Object.entries(pkg.exports)) {
			const file = (target as { default?: string }).default;
			if (!file?.endsWith(".js")) continue;
			const base = join(
				import.meta.dir,
				"..",
				file.slice("./dist/".length, -".js".length),
			);
			const source = [`${base}.ts`, `${base}.tsx`].find((f) =>
				existsSync(f),
			) as string;
			const specifier =
				subpath === "."
					? "@viktorbarzin/ui"
					: `@viktorbarzin/ui/${subpath.slice(2)}`;
			for (const name of Object.keys(await import(source))) {
				if (
					/^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/.test(name) &&
					!expected.has(name)
				) {
					expected.set(name, specifier);
				}
			}
		}
		expect(expected.get("Button")).toBe("@viktorbarzin/ui");
		expect(expected.get("ModeSwitch")).toBe("@viktorbarzin/ui/mode");
		expect(expected.get("DataTable")).toBe("@viktorbarzin/ui/data-table");
		expect(Object.fromEntries(libraryComponents())).toEqual(
			Object.fromEntries(expected),
		);
	}, 30_000);
});

describe("no-local-copies", () => {
	test("guard.no-local-copies: a stock shadcn copy in the app fails with the import to use", () => {
		const root = app({
			"src/components/ui/button.tsx": [
				'import * as React from "react";',
				"",
				'function Button(props: React.ComponentProps<"button">) {',
				"\treturn <button {...props} />;",
				"}",
				"",
				"export { Button, buttonVariants };",
			].join("\n"),
			"src/components/ui/card.tsx":
				"export function Card() {\n\treturn null;\n}\n",
			"src/mode.tsx": "export const ModeSwitch = () => null;\n",
			"src/table.tsx":
				"export default function DataTable() {\n\treturn null;\n}\n",
		});
		const findings = guard(root);
		expect(lines(findings).sort()).toEqual([
			"src/components/ui/button.tsx:7: no-local-copies",
			"src/components/ui/card.tsx:1: no-local-copies",
			"src/mode.tsx:1: no-local-copies",
			"src/table.tsx:1: no-local-copies",
		]);
		const detail = (file: string) =>
			findings.find((f) => f.file === file)?.detail;
		expect(detail("src/components/ui/button.tsx")).toContain(
			'import { Button } from "@viktorbarzin/ui"',
		);
		expect(detail("src/mode.tsx")).toContain(
			'import { ModeSwitch } from "@viktorbarzin/ui/mode"',
		);
		expect(detail("src/table.tsx")).toContain(
			'import { DataTable } from "@viktorbarzin/ui/data-table"',
		);
	});

	test("guard.no-local-copies: imports, re-exports, types and the app's own names pass", () => {
		const root = app({
			"src/ui.ts": [
				'export { Button, Card } from "@viktorbarzin/ui";',
				'export * from "@viktorbarzin/ui/mode";',
				'import { Badge } from "@viktorbarzin/ui";',
				"export { Badge };",
			].join("\n"),
			"src/types.ts":
				"export type Button = { id: string };\nexport interface Card { id: string }\n",
			"src/task-card.tsx": [
				'import { Card } from "@viktorbarzin/ui";',
				"// export function Button() {}",
				"export function TaskCard() {",
				"\treturn <Card />;",
				"}",
				"export const buttonLabel = 'Button';",
			].join("\n"),
		});
		expect(lines(guard(root))).toEqual([]);
	});

	test("guard.no-local-copies: only React components count; classes, enums, types and non-function values with a library name pass", () => {
		const root = app({
			"src/lib/errors.ts": [
				"export class NotFound extends Error {}",
				"export enum Badge { New, Old }",
				"export type Table = string[][];",
				"export interface Alert { id: string }",
				'export const Label = "label";',
				"export const Field = { name: 1 } as const;",
				"export let Tabs = 0;",
				"export const Separator: (a: string) => string = (a) => a;",
				"export function Toaster() {",
				"\treturn 1;",
				"}",
			].join("\n"),
			"src/lib/list.tsx": [
				"class DataTable {}",
				'const Empty = Symbol("empty");',
				"export { DataTable, Empty };",
			].join("\n"),
		});
		expect(lines(guard(root))).toEqual([]);
	});

	test("guard.no-local-copies: function, arrow, forwardRef, memo and lazy components with a library name fail", () => {
		const root = app({
			"src/components.tsx": [
				'import * as React from "react";',
				"export const Badge = (props: { a: string }) => <span>{props.a}</span>;",
				"export const Label: React.FC<{ on: () => void }> = ({ on }) => <label onClick={on} />;",
				"export const Input = React.forwardRef<HTMLInputElement>((p, ref) => <input ref={ref} {...p} />);",
				"export const Checkbox = memo(function Checkbox() {",
				"\treturn <input />;",
				"});",
				'export const Skeleton = lazy(() => import("./skeleton"));',
				"export const Avatar = async function () {",
				"\treturn null;",
				"};",
				"const Alert = () => null;",
				"export { Alert };",
			].join("\n"),
			"src/el.ts": [
				'import { createElement, forwardRef } from "react";',
				'export const Switch = forwardRef(() => createElement("button"));',
				"export function Separator() {",
				'\treturn createElement("hr");',
				"}",
			].join("\n"),
		});
		expect(lines(guard(root))).toEqual([
			"src/components.tsx:2: no-local-copies",
			"src/components.tsx:3: no-local-copies",
			"src/components.tsx:4: no-local-copies",
			"src/components.tsx:5: no-local-copies",
			"src/components.tsx:8: no-local-copies",
			"src/components.tsx:9: no-local-copies",
			"src/components.tsx:13: no-local-copies",
			"src/el.ts:2: no-local-copies",
			"src/el.ts:3: no-local-copies",
		]);
	});
});

describe("no-raw-colours", () => {
	test("guard.no-raw-colours: palette classes fail, with opacity, variants and important", () => {
		const root = app({
			"src/page.tsx": [
				"export function Page() {",
				'\treturn <div className="bg-red-500 p-4">',
				'\t\t<p className="text-zinc-400/50 hover:bg-sky-100 dark:border-x-slate-800 !text-amber-950">x</p>',
				"\t\t<p className={cn('ring-offset-emerald-50', \"from-mauve-300 via-taupe-200/[0.3]\")}>y</p>",
				"\t</div>;",
				"}",
			].join("\n"),
		});
		const findings = guard(root);
		expect(findings.map((f) => `${f.line}:${f.detail.split(" ")[0]}`)).toEqual([
			"2:bg-red-500",
			"3:text-zinc-400/50",
			"3:bg-sky-100",
			"3:border-x-slate-800",
			"3:text-amber-950",
			"4:ring-offset-emerald-50",
			"4:from-mauve-300",
			"4:via-taupe-200/[0.3]",
		]);
		expect(findings.every((f) => f.rule === "no-raw-colours")).toBe(true);
	});

	test("guard.no-raw-colours: names the theme token when one is obvious", () => {
		const root = app({
			"src/page.tsx": [
				'const a = "bg-red-600";',
				'const b = "text-gray-500";',
				'const c = "border-zinc-200";',
				'const d = "bg-white text-black";',
				'const e = "bg-indigo-500";',
			].join("\n"),
		});
		const details = guard(root).map((f) => f.detail);
		expect(details[0]).toContain("bg-destructive");
		expect(details[1]).toContain("text-muted-foreground");
		expect(details[2]).toContain("border-border");
		expect(details[3]).toContain("bg-background");
		expect(details[4]).toContain("text-foreground");
		expect(details[5]).toContain("theme colour");
	});

	test("guard.no-raw-colours: arbitrary colour values and colour literals fail", () => {
		const root = app({
			"src/page.tsx": [
				'const a = "bg-[#fff] text-[rgb(0,0,0)] border-[oklch(0.5_0.1_20)]";',
				"const style = { color: '#c0ffee', background: \"hsl(10 20% 30%)\" };",
				'const fill = "rgba(0, 0, 0, 0.5)";',
			].join("\n"),
			"src/lib/colours.ts": 'export const brand = "#1e40af";\n',
			"src/app.css": [
				".x {",
				"\tcolor: #abc;",
				"\tbackground: oklch(0.7 0.1 200 / 50%);",
				"}",
			].join("\n"),
		});
		expect(
			guard(root).map((f) => `${f.file}:${f.line}:${f.detail.split(" ")[0]}`),
		).toEqual([
			"src/app.css:2:#abc",
			"src/app.css:3:oklch(...)",
			"src/lib/colours.ts:1:#1e40af",
			"src/page.tsx:1:bg-[#fff]",
			"src/page.tsx:1:text-[rgb(0,0,0)]",
			"src/page.tsx:1:border-[oklch(0.5_0.1_20)]",
			"src/page.tsx:2:#c0ffee",
			"src/page.tsx:2:hsl(...)",
			"src/page.tsx:3:rgba(...)",
		]);
	});

	test("guard.no-raw-colours: colours inside arbitrary values with underscores fail", () => {
		const root = app({
			"src/page.tsx": [
				'const a = "bg-[rgb(0_0_0/0.5)] text-[hsl(210_40%_50%)] p-2";',
				'const b = "shadow-[0_0_0_1px_rgb(0_0_0/0.1)] fill-[oklch(0.5_0.1_200)]";',
				'const c = "shadow-[0_1px_2px_#0003] bg-[linear-gradient(to_right,#fff,var(--x))]";',
				'const d = "bg-[var(--brand)] shadow-[0_0_0_1px_var(--ring)] grid-cols-[1fr_2fr]";',
				'const e = "mask-[url(#fade)] fill-[url(#grad)] clip-path-[url(#cafe)]";',
			].join("\n"),
		});
		expect(
			guard(root).map((f) => `${f.line}:${f.detail.split(" ")[0]}`),
		).toEqual([
			"1:bg-[rgb(0_0_0/0.5)]",
			"1:text-[hsl(210_40%_50%)]",
			"2:shadow-[0_0_0_1px_rgb(0_0_0/0.1)]",
			"2:fill-[oklch(0.5_0.1_200)]",
			"3:shadow-[0_1px_2px_#0003]",
			"3:bg-[linear-gradient(to_right,#fff,var(--x))]",
		]);
	});

	test("guard.no-raw-colours: prose, non-colour utilities, theme colours, comments and keywords pass", () => {
		const root = app({
			"src/page.tsx": [
				"export function Page() {",
				"\t// was bg-red-500 and #fff before the theme",
				"\t/* rgb(0 0 0) */",
				'\treturn <div className="text-sm border-2 ring-1 shadow-md p-4 bg-primary text-muted-foreground border-border bg-destructive/10">',
				"\t\t<p>Use bg-red for errors in the old app; the red-500 swatch is gone.</p>",
				'\t\t<a href="#main" className="bg-transparent text-current fill-current stroke-inherit outline-none">',
				'\t\t\t<span className="bg-[var(--brand)] text-(--brand) bg-linear-to-r from-primary to-primary/50">x</span>',
				"\t\t</a>",
				'\t\t<span style={{ color: "currentColor", background: "transparent", borderColor: "inherit" }}>&#123;</span>',
				"\t</div>;",
				"}",
				'export const url = "https://example.invalid/page#abc";',
				"export const n = foo.rgb(1);",
			].join("\n"),
			"src/styles.css": [
				"/* brand colour was #ff0000 */",
				".x { color: var(--primary); background: color-mix(in oklch, var(--primary) 50%, transparent); }",
			].join("\n"),
			"public/logo.svg":
				'<svg><path fill="#ff0000" stroke="rgb(0,0,0)"/></svg>',
			"public/hero.png": "#fff",
		});
		expect(lines(guard(root))).toEqual([]);
		const fromRoot = runGuard({ cwd: root, src: ".", theme: "src/theme.css" });
		expect(lines(fromRoot)).toEqual([]);
	});

	test("guard.no-raw-colours: the theme file may hold colours, white and black; others may not", () => {
		const theme =
			":root {\n\t--primary: oklch(0.55 0.2 30);\n\t--brand: #c00;\n\t--on-brand: var(--color-white);\n}\n";
		const root = app({
			"src/theme.css": theme,
			"src/styles/brand.css": theme,
		});
		expect(lines(guard(root))).toEqual([
			"src/styles/brand.css:2: no-raw-colours",
			"src/styles/brand.css:3: no-raw-colours",
			"src/styles/brand.css:4: no-raw-colours",
		]);
		expect(lines(guard(root, "src/styles/brand.css"))).toEqual([
			"src/theme.css:2: no-raw-colours",
			"src/theme.css:3: no-raw-colours",
			"src/theme.css:4: no-raw-colours",
		]);
	});

	test("guard.no-raw-colours: a file marked allow-colours with a reason passes; without a reason it fails", () => {
		const root = app({
			"src/overlay.ts": [
				"// ui-guard: allow-colours the overlay draws in its own shadow root, where the theme does not load",
				'export const css = "color: #fff; background: rgb(0 0 0 / 0.6)";',
			].join("\n"),
			"src/frame.ts": [
				"/* ui-guard: allow-colours */",
				'export const grey = "#606060";',
			].join("\n"),
			"src/page.tsx":
				'export const Page = () => <div className="bg-red-500" />;\n',
		});
		const found = guard(root);
		expect(lines(found)).toEqual([
			"src/frame.ts:1: no-raw-colours",
			"src/frame.ts:2: no-raw-colours",
			"src/page.tsx:1: no-raw-colours",
		]);
		expect(found[0]?.detail).toContain("needs a reason");
	});

	test("guard.no-raw-colours: the palette list matches Tailwind's", () => {
		const css = readFileSync(
			Bun.resolveSync("tailwindcss/theme.css", import.meta.dir),
			"utf8",
		);
		const palette = new Set(
			[...css.matchAll(/--color-([a-z]+)-500:/g)].map((m) => m[1]),
		);
		const root = app({
			"src/page.tsx": [...palette].map((c) => `"bg-${c}-500"`).join("\n"),
		});
		expect(guard(root)).toHaveLength(palette.size);
		expect(palette.size).toBeGreaterThanOrEqual(26);
	});
});

describe("ui-guard CLI", () => {
	test("guard.no-raw-colours: prints file:line: rule: detail and exits 1 on findings", () => {
		const root = app({
			"src/page.tsx": 'export const a = "p-2 bg-blue-500";\n',
			"src/components/ui/input.tsx":
				"export function Input() {\n\treturn null;\n}\n",
		});
		const run = cli(root);
		expect(run.code).toBe(1);
		const out = run.out.trim().split("\n");
		expect(out).toHaveLength(2);
		expect(out[0]).toMatch(
			/^src\/components\/ui\/input\.tsx:1: no-local-copies: Input is a library component; .*import \{ Input \} from "@viktorbarzin\/ui"/,
		);
		expect(out[1]).toMatch(/^src\/page\.tsx:1: no-raw-colours: bg-blue-500 /);
	});

	test("guard.no-local-copies: exits 0 on a clean app, takes --theme and the source directory", () => {
		const root = app({
			"app/page.tsx":
				'import { Button } from "@viktorbarzin/ui";\nexport const P = () => <Button className="bg-primary" />;\n',
			"app/brand.css": ":root { --primary: #c00; }\n",
		});
		expect(cli(root, "--theme", "app/brand.css", "app")).toMatchObject({
			code: 0,
			out: "",
		});
		expect(cli(root, "--theme=app/brand.css", "app").code).toBe(0);
		expect(cli(root, "app").code).toBe(1);
	});

	test("usage errors exit 2", () => {
		const root = app({ "src/a.ts": "" });
		expect(cli(root, "--nope").code).toBe(2);
		expect(cli(root, "missing").code).toBe(2);
		expect(cli(root, "--theme").code).toBe(2);
	});
});
