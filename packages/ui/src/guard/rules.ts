/**
 * The ui-guard rules (specs/001-ui/contracts/ui-guard.md). Plain ESM on
 * node:fs and node:path only, so Bun or Node can run the built file.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export type Rule = "no-local-copies" | "no-raw-colours";

export interface Finding {
	/** Path relative to the directory the guard ran in, with "/" separators. */
	file: string;
	line: number;
	rule: Rule;
	detail: string;
}

export interface GuardOptions {
	/** The directory paths are resolved against and reported relative to. */
	cwd: string;
	/** The app's source directory. */
	src: string;
	/** The theme override file, the one place raw colours may live. */
	theme: string;
}

const PACKAGE = "@viktorbarzin/ui";

// ---------------------------------------------------------------- comments

/**
 * The text with comments replaced by spaces, newlines kept, so offsets and
 * line numbers still match the file. Strings are skipped so "//" in a URL
 * stays text. CSS has block comments only.
 */
export function stripComments(text: string, css: boolean): string {
	const out = text.split("");
	let quote = "";
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quote) {
			if (c === "\\") i++;
			else if (c === quote || (c === "\n" && quote !== "`")) quote = "";
			continue;
		}
		if (c === '"' || c === "'" || c === "`") {
			quote = c;
		} else if (c === "/" && text[i + 1] === "*") {
			const end = text.indexOf("*/", i + 2);
			const stop = end === -1 ? text.length : end + 2;
			for (let j = i; j < stop; j++) if (out[j] !== "\n") out[j] = " ";
			i = stop - 1;
		} else if (!css && c === "/" && text[i + 1] === "/") {
			let j = i;
			while (j < text.length && text[j] !== "\n") out[j++] = " ";
			i = j - 1;
		}
	}
	return out.join("");
}

function lineAt(text: string, offset: number): number {
	let line = 1;
	for (let i = 0; i < offset; i++) if (text.charCodeAt(i) === 10) line++;
	return line;
}

// ----------------------------------------------------------------- exports

interface ExportedName {
	name: string;
	line: number;
}

const DECLARED_EXPORT =
	/\bexport\s+(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:function\s*\*?|class|const|let|var|enum)\s*([A-Za-z_$][\w$]*)/g;
const EXPORT_LIST =
	/\bexport\s*(type\s*)?\{([^}]*)\}(\s*from\s*["']([^"']+)["'])?/g;
const EXPORT_STAR =
	/\bexport\s*\*\s*(?:as\s+([A-Za-z_$][\w$]*)\s*)?from\s*["']([^"']+)["']/g;

/** `a, type B, c as D` -> the value names exported: a, D. */
function listNames(list: string): string[] {
	return list
		.split(",")
		.map((item) => item.trim())
		.filter((item) => item && !/^type\s/.test(item))
		.map(
			(item) =>
				item
					.split(/\s+as\s+/)
					.pop()
					?.trim() ?? "",
		)
		.filter((name) => name && name !== "default");
}

/**
 * The value names a module exports, following relative `export * from`.
 * Reads tsc's output (dist) or the TypeScript source alike.
 */
function moduleExports(file: string, seen = new Set<string>()): Set<string> {
	const names = new Set<string>();
	if (seen.has(file)) return names;
	seen.add(file);
	const text = stripComments(readFileSync(file, "utf8"), false);
	for (const m of text.matchAll(DECLARED_EXPORT)) names.add(m[1] as string);
	for (const m of text.matchAll(EXPORT_LIST)) {
		if (!m[1]) for (const name of listNames(m[2] as string)) names.add(name);
	}
	for (const m of text.matchAll(EXPORT_STAR)) {
		const [, alias, from] = m as unknown as [
			string,
			string | undefined,
			string,
		];
		if (alias) names.add(alias);
		else if (from.startsWith(".")) {
			const target = resolveModule(join(dirname(file), from));
			for (const name of moduleExports(target, seen)) names.add(name);
		}
	}
	return names;
}

/** `./x.js` as written in an import -> the file: x.js in dist, x.ts(x) in src. */
function resolveModule(path: string): string {
	const base = path.replace(/\.js$/, "");
	const found = [`${base}.js`, `${base}.ts`, `${base}.tsx`].find(existsSync);
	if (!found) throw new Error(`ui-guard: cannot resolve ${path}`);
	return found;
}

/** A component name: PascalCase with a lowercase letter, so not CONSTANT_CASE. */
const COMPONENT = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/;

/**
 * Every component the library exports, mapped to the import specifier that
 * provides it. Read from the package's own entries (package.json exports)
 * each run, so the list cannot go stale.
 */
export function libraryComponents(): Map<string, string> {
	// This file is <package>/dist/guard/rules.js, or src/guard/rules.ts in tests.
	const here = dirname(fileURLToPath(import.meta.url));
	const tree = dirname(here);
	const pkg = JSON.parse(
		readFileSync(join(dirname(tree), "package.json"), "utf8"),
	) as {
		exports: Record<string, string | { default?: string }>;
	};
	const components = new Map<string, string>();
	for (const [subpath, target] of Object.entries(pkg.exports)) {
		const file = typeof target === "string" ? undefined : target.default;
		if (!file?.startsWith("./dist/") || !file.endsWith(".js")) continue;
		const specifier =
			subpath === "." ? PACKAGE : `${PACKAGE}/${subpath.slice(2)}`;
		const entry = resolveModule(join(tree, file.slice("./dist/".length)));
		for (const name of moduleExports(entry)) {
			if (COMPONENT.test(name) && !components.has(name))
				components.set(name, specifier);
		}
	}
	return components;
}

/**
 * A local declaration that can be a React component: a function declaration,
 * or a const/let/var whose value is a function, an arrow, or a React wrapper
 * call. Classes, enums, types and other values never match (guard.no-local-copies:
 * an app's `class NotFound extends Error` is not a copy of the NotFound page).
 */
const FUNCTION_DECLARATION =
	/\b(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/g;
/** `const X = `, skipping a type annotation that may hold `=>`. */
const VALUE_DECLARATION =
	/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::(?:[^=]|=>)*?)?=(?![=>])\s*/g;
const WRAPPER = /^(?:React\s*\.\s*)?(?:forwardRef|memo|lazy)\s*[<(]/;
const FUNCTION_VALUE = /^(?:async\s+)?(?:function\b|[A-Za-z_$][\w$]*\s*=>)/;

/** The text after a `(` at `open`, past its matching `)`. */
function afterParens(text: string, open: number): string {
	let depth = 0;
	for (let i = open; i < text.length; i++) {
		if (text[i] === "(") depth++;
		else if (text[i] === ")" && --depth === 0) return text.slice(i + 1);
	}
	return "";
}

/** Whether a value starts as a function: `function`, `x =>`, `(...) =>`, `<T,>(...) =>`. */
function isFunctionValue(value: string): boolean {
	if (FUNCTION_VALUE.test(value)) return true;
	const open = value.replace(/^async\s+/, "").replace(/^<[^>]*>\s*/, "");
	if (!open.startsWith("(")) return false;
	return /^\s*(?::[^{=]*?)?=>/.test(afterParens(open, 0));
}

/**
 * The names the file declares as components.
 * In a .ts file (no JSX), a plain function counts only when the file builds
 * elements with createElement; React wrappers always count.
 */
function componentDeclarations(text: string, tsx: boolean): Set<string> {
	const elements = tsx || /\b(?:createElement|jsxs?)\s*\(/.test(text);
	const names = new Set<string>();
	if (elements) {
		for (const m of text.matchAll(FUNCTION_DECLARATION))
			names.add(m[1] as string);
	}
	for (const m of text.matchAll(VALUE_DECLARATION)) {
		// No length cap: afterParens stops at the matching `)`, and a long
		// inline-typed parameter list must still count (guard.no-local-copies).
		const value = text.slice((m.index ?? 0) + m[0].length);
		if (WRAPPER.test(value) || (elements && isFunctionValue(value)))
			names.add(m[1] as string);
	}
	return names;
}

const DEFINED_EXPORT =
	/\bexport\s+(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:function\s*\*?|const|let|var)\s*([A-Za-z_$][\w$]*)/g;

/**
 * The components an app file defines and exports itself; re-exports, types
 * and values that are not components excluded.
 */
function definedExports(text: string, tsx: boolean): ExportedName[] {
	const components = componentDeclarations(text, tsx);
	const found: ExportedName[] = [];
	for (const m of text.matchAll(DEFINED_EXPORT)) {
		const name = m[1] as string;
		if (components.has(name))
			found.push({ name, line: lineAt(text, m.index ?? 0) });
	}
	for (const m of text.matchAll(EXPORT_LIST)) {
		if (m[1] || m[3]) continue;
		for (const name of listNames(m[2] as string)) {
			if (components.has(name))
				found.push({ name, line: lineAt(text, m.index ?? 0) });
		}
	}
	return found;
}

// ----------------------------------------------------------------- colours

/** Tailwind's palette (tailwindcss/theme.css); guard.test.ts keeps it in step. */
const PALETTE = [
	"red",
	"orange",
	"amber",
	"yellow",
	"lime",
	"green",
	"emerald",
	"teal",
	"cyan",
	"sky",
	"blue",
	"indigo",
	"violet",
	"purple",
	"fuchsia",
	"pink",
	"rose",
	"slate",
	"gray",
	"zinc",
	"neutral",
	"stone",
	"mauve",
	"olive",
	"mist",
	"taupe",
];
const GREYS = new Set([
	"slate",
	"gray",
	"zinc",
	"neutral",
	"stone",
	"mauve",
	"olive",
	"mist",
	"taupe",
]);

/** Utilities that take a colour, and the CSS variable form --color-*. */
const UTILITY =
	"--color|bg|text|border(?:-[a-z]{1,2})?|outline|ring-offset|ring|inset-ring|inset-shadow|shadow|drop-shadow|text-shadow|divide|fill|stroke|from|via|to|decoration|accent|caret|placeholder";
const OPACITY = "(?:/(?:[\\w.%]+|\\[[^\\]\\s]+\\]|\\([^)\\s]+\\)))?";

const PALETTE_CLASS = new RegExp(
	`(?<![\\w-])(${UTILITY})-((${PALETTE.join("|")})-(50|[1-9]00|950)|white|black)${OPACITY}(?![\\w-])`,
	"g",
);
const COLOUR_FUNCTION = "(?:rgba?|hsla?|oklch|oklab|hwb)\\(";
/**
 * An arbitrary value holding a colour anywhere inside, with Tailwind's "_"
 * for spaces: bg-[#fff], bg-[rgb(0_0_0/0.5)], shadow-[0_0_0_1px_rgb(0_0_0/0.1)].
 * A url(#id) fragment reference is not a colour, even when the id is hex letters.
 */
const ARBITRARY_CLASS = new RegExp(
	`(?<![\\w-])[a-z][a-z0-9-]*-\\[(?:[^\\]\\s]*?[_,(:])?(?:(?<!url\\()#[0-9a-fA-F]{3,8}(?![0-9a-zA-Z])|${COLOUR_FUNCTION})[^\\]\\s]*\\]${OPACITY}`,
	"g",
);
const HEX =
	/(?<![\w&#/-])(?<!url\()#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const FUNCTION = /(?<![\w.$-])(rgba?|hsla?|oklch|oklab|hwb)\(/g;

/** The theme utility to use instead, when the swap is obvious. */
function tokenFor(
	utility: string,
	colour: string,
	shade: number,
): string | undefined {
	const kind = utility.startsWith("border") ? "border" : utility;
	if (colour === "red" || colour === "rose") return `${utility}-destructive`;
	if (colour === "white" && kind === "bg") return "bg-background";
	if (colour === "black" && kind === "text") return "text-foreground";
	if (!GREYS.has(colour)) return undefined;
	if (kind === "text")
		return shade >= 700 ? "text-foreground" : "text-muted-foreground";
	if (kind === "bg" && shade <= 200) return "bg-muted";
	if (kind === "border" || kind === "divide") return `${utility}-border`;
	if (kind === "ring" || kind === "outline") return `${utility}-ring`;
	return undefined;
}

function colourFindings(
	text: string,
	theme: string,
): { offset: number; detail: string }[] {
	const found: { offset: number; detail: string }[] = [];
	const taken: [number, number][] = [];
	const free = (at: number) => !taken.some(([a, b]) => at >= a && at < b);
	for (const m of text.matchAll(PALETTE_CLASS)) {
		const [cls, utility, , colour = m[2] as string, shade = "0"] =
			m as unknown as string[];
		const token = tokenFor(utility as string, colour as string, Number(shade));
		const advice = token
			? `use ${token}`
			: "use a theme colour (primary, muted, accent, destructive, ...)";
		found.push({
			offset: m.index ?? 0,
			detail: `${cls} is a fixed palette colour; ${advice}`,
		});
	}
	for (const m of text.matchAll(ARBITRARY_CLASS)) {
		const at = m.index ?? 0;
		taken.push([at, at + m[0].length]);
		found.push({
			offset: at,
			detail: `${m[0]} is a fixed colour; use a theme colour, or a variable set in ${theme}`,
		});
	}
	for (const m of text.matchAll(HEX)) {
		const at = m.index ?? 0;
		if (!free(at)) continue;
		const hex = m[0].toLowerCase();
		const variable =
			hex === "#fff" || hex === "#ffffff"
				? "var(--background)"
				: hex === "#000" || hex === "#000000"
					? "var(--foreground)"
					: "a theme variable such as var(--primary)";
		found.push({
			offset: at,
			detail: `${m[0]} is a raw colour; use ${variable}, or set it in ${theme}`,
		});
	}
	for (const m of text.matchAll(FUNCTION)) {
		const at = m.index ?? 0;
		if (!free(at)) continue;
		found.push({
			offset: at,
			detail: `${m[1]}(...) is a raw colour; use a theme variable such as var(--primary), or set it in ${theme}`,
		});
	}
	return found.sort((a, b) => a.offset - b.offset);
}

// -------------------------------------------------------------------- walk

const SKIP_DIRS = new Set(["node_modules", "public", "dist"]);

/**
 * A file the theme cannot reach (a shadow root on another site, a canvas or
 * 3D scene, a test fixture's image) opts out of no-raw-colours with a
 * comment naming why: `// ui-guard: allow-colours <reason>`.
 */
const ALLOW_COLOURS = /ui-guard:\s*allow-colours\b([^\n*]*)/;

function sourceFiles(dir: string): string[] {
	const files: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.name.startsWith(".")) continue;
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (!SKIP_DIRS.has(entry.name)) files.push(...sourceFiles(path));
		} else if (/\.(tsx?|css)$/.test(entry.name)) {
			files.push(path);
		}
	}
	return files;
}

export function runGuard(options: GuardOptions): Finding[] {
	const src = resolve(options.cwd, options.src);
	if (!existsSync(src) || !statSync(src).isDirectory()) {
		throw new Error(`no source directory at ${options.src}`);
	}
	const theme = resolve(options.cwd, options.theme);
	const themeName = relative(options.cwd, theme).split(sep).join("/");
	const library = libraryComponents();
	const findings: Finding[] = [];
	for (const path of sourceFiles(src)) {
		const file = relative(options.cwd, path).split(sep).join("/");
		const css = path.endsWith(".css");
		const raw = readFileSync(path, "utf8");
		const text = stripComments(raw, css);
		if (!css && !path.endsWith(".d.ts")) {
			for (const { name, line } of definedExports(
				text,
				path.endsWith(".tsx"),
			)) {
				const specifier = library.get(name);
				if (!specifier) continue;
				findings.push({
					file,
					line,
					rule: "no-local-copies",
					detail: `${name} is a library component; delete this copy and import { ${name} } from "${specifier}"`,
				});
			}
		}
		const allow = ALLOW_COLOURS.exec(raw);
		if (allow && !allow[1]?.trim()) {
			findings.push({
				file,
				line: lineAt(raw, allow.index),
				rule: "no-raw-colours",
				detail:
					"ui-guard: allow-colours needs a reason: say why the theme cannot reach this file",
			});
		}
		if (path !== theme && !allow?.[1]?.trim()) {
			for (const { offset, detail } of colourFindings(text, themeName)) {
				findings.push({
					file,
					line: lineAt(text, offset),
					rule: "no-raw-colours",
					detail,
				});
			}
		}
	}
	return findings.sort((a, b) =>
		a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1,
	);
}

export function formatFinding(f: Finding): string {
	return `${f.file}:${f.line}: ${f.rule}: ${f.detail}`;
}
