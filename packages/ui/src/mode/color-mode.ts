import { useCallback, useSyncExternalStore } from "react";

/** A person's choice: a fixed mode, or "system" to follow the device. */
export type ColorModeChoice = "light" | "dark" | "system";
/** The mode the page is drawn in. */
export type ResolvedColorMode = "light" | "dark";

/** The localStorage key that holds the choice; one per origin, so per app. */
export const COLOR_MODE_STORAGE_KEY = "viktorbarzin-ui:color-mode";

const ATTRIBUTE = "data-theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

/**
 * The body of an inline <script> for <head>, before any stylesheet paints:
 * it copies a stored "light" or "dark" onto <html data-theme>. No stored
 * choice, an unknown value or blocked storage leave the attribute unset, and
 * theme.css follows the device.
 */
export const colorModeScript = `(function(){try{var c=localStorage.getItem(${JSON.stringify(COLOR_MODE_STORAGE_KEY)});if(c==="light"||c==="dark")document.documentElement.setAttribute(${JSON.stringify(ATTRIBUTE)},c)}catch(e){}})()`;

/*
 * The store is the DOM: <html data-theme> holds the choice and matchMedia the
 * device mode. setChoice notifies this module's listeners at once; the
 * MutationObserver catches writes from anywhere else (the inline script,
 * another copy of this module).
 */
const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
	listeners.add(onChange);
	const observer = new MutationObserver(onChange);
	observer.observe(document.documentElement, { attributeFilter: [ATTRIBUTE] });
	const media = window.matchMedia(DARK_QUERY);
	media.addEventListener("change", onChange);
	return () => {
		listeners.delete(onChange);
		observer.disconnect();
		media.removeEventListener("change", onChange);
	};
}

function readChoice(): ColorModeChoice {
	const value = document.documentElement.getAttribute(ATTRIBUTE);
	return value === "light" || value === "dark" ? value : "system";
}

function readDeviceDark(): boolean {
	return window.matchMedia(DARK_QUERY).matches;
}

/** Applies a choice to the page now and remembers it when storage allows. */
export function setColorMode(choice: ColorModeChoice): void {
	const root = document.documentElement;
	if (choice === "system") root.removeAttribute(ATTRIBUTE);
	else root.setAttribute(ATTRIBUTE, choice);
	try {
		if (choice === "system") localStorage.removeItem(COLOR_MODE_STORAGE_KEY);
		else localStorage.setItem(COLOR_MODE_STORAGE_KEY, choice);
	} catch {
		// Storage blocked: the choice holds for this page only.
	}
	for (const listener of listeners) listener();
}

export interface ColorMode {
	choice: ColorModeChoice;
	resolved: ResolvedColorMode;
	setChoice: (choice: ColorModeChoice) => void;
}

/**
 * The person's choice and the mode the page is drawn in. The server render
 * reports "system" and "light"; the browser's values follow on hydration.
 */
export function useColorMode(): ColorMode {
	const choice = useSyncExternalStore<ColorModeChoice>(
		subscribe,
		readChoice,
		() => "system",
	);
	const deviceDark = useSyncExternalStore(
		subscribe,
		readDeviceDark,
		() => false,
	);
	const setChoice = useCallback(setColorMode, []);
	const resolved: ResolvedColorMode =
		choice === "system" ? (deviceDark ? "dark" : "light") : choice;
	return { choice, resolved, setChoice };
}
