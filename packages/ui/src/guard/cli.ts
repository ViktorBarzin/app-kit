#!/usr/bin/env bun
/**
 * ui-guard [--theme <path>] [src]: fails an app's checks on local copies of
 * library components and on raw colours (specs/001-ui/contracts/ui-guard.md).
 * Prints `<file>:<line>: <rule>: <detail>` per finding. Exit 0 when clean,
 * 1 on findings, 2 on a usage error.
 */
import { formatFinding, runGuard } from "./rules.js";

const USAGE = "usage: ui-guard [--theme <path>] [src]";

function parse(args: string[]): { src: string; theme: string } {
	let src: string | undefined;
	let theme = "src/theme.css";
	for (let i = 0; i < args.length; i++) {
		const arg = args[i] as string;
		if (arg === "--help" || arg === "-h") {
			console.log(USAGE);
			process.exit(0);
		}
		if (arg === "--theme") {
			const value = args[++i];
			if (!value) throw new Error("--theme needs a path");
			theme = value;
		} else if (arg.startsWith("--theme=")) {
			theme = arg.slice("--theme=".length);
		} else if (arg.startsWith("-")) {
			throw new Error(`unknown option ${arg}`);
		} else if (src === undefined) {
			src = arg;
		} else {
			throw new Error(`unexpected argument ${arg}`);
		}
	}
	return { src: src ?? "src", theme };
}

try {
	const findings = runGuard({
		cwd: process.cwd(),
		...parse(process.argv.slice(2)),
	});
	for (const finding of findings) console.log(formatFinding(finding));
	process.exitCode = findings.length > 0 ? 1 : 0;
} catch (error) {
	console.error(
		`ui-guard: ${error instanceof Error ? error.message : String(error)}`,
	);
	console.error(USAGE);
	process.exitCode = 2;
}
