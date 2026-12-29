/**
 * The happy-dom window for the ui DOM tests.
 *
 * packages/ui/bunfig.toml preloads this module, so the window exists before
 * any test file loads React DOM, Base UI or Testing Library: each looks for
 * `document` once, when it loads (React DOM's `canUseDOM`, Testing Library's
 * `screen`). A side-effect import at the top of a test file is too late,
 * because Bun evaluates the CommonJS modules a file imports before it.
 * The ui tests run in their own `bun test` process (the root `test` script),
 * so the server packages never see this window. It stays for the whole run;
 * Bun's fetch, Request and friends are put back after registering, as
 * template/src/test/happydom.ts does.
 *
 * A DOM test file calls withDom() to clear the page between tests.
 */
import { afterEach } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

const bunGlobals = {
	fetch: globalThis.fetch,
	Request: globalThis.Request,
	Response: globalThis.Response,
	Headers: globalThis.Headers,
	URL: globalThis.URL,
	AbortController: globalThis.AbortController,
	AbortSignal: globalThis.AbortSignal,
	ReadableStream: globalThis.ReadableStream,
	TextEncoder: globalThis.TextEncoder,
	TextDecoder: globalThis.TextDecoder,
	crypto: globalThis.crypto,
};
GlobalRegistrator.register({ url: "http://127.0.0.1/" });
Object.assign(globalThis, bunGlobals);
(
	globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

export function withDom(): void {
	afterEach(async () => {
		const { cleanup } = await import("@testing-library/react");
		cleanup();
		document.documentElement.removeAttribute("data-theme");
		localStorage.clear();
	});
}

/** A matchMedia whose prefers-color-scheme the test sets and changes. */
export function fakeDeviceScheme(initial: "light" | "dark") {
	let dark = initial === "dark";
	const lists = new Set<{
		media: string;
		listeners: Set<(e: { matches: boolean }) => void>;
	}>();
	const matches = (media: string) =>
		media.includes("prefers-color-scheme: dark") ? dark : !dark;
	window.matchMedia = ((media: string) => {
		const entry = {
			media,
			listeners: new Set<(e: { matches: boolean }) => void>(),
		};
		lists.add(entry);
		return {
			media,
			get matches() {
				return matches(media);
			},
			addEventListener: (_: string, fn: (e: { matches: boolean }) => void) =>
				entry.listeners.add(fn),
			removeEventListener: (_: string, fn: (e: { matches: boolean }) => void) =>
				entry.listeners.delete(fn),
			addListener: (fn: (e: { matches: boolean }) => void) =>
				entry.listeners.add(fn),
			removeListener: (fn: (e: { matches: boolean }) => void) =>
				entry.listeners.delete(fn),
			onchange: null,
			dispatchEvent: () => true,
		};
	}) as unknown as typeof window.matchMedia;
	return {
		set(scheme: "light" | "dark") {
			dark = scheme === "dark";
			for (const entry of lists)
				for (const fn of entry.listeners) fn({ matches: matches(entry.media) });
		},
	};
}
