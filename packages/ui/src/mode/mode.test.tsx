import { describe, expect, test } from "bun:test";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { Toaster } from "../components/ui/sonner.js";
import { fakeDeviceScheme, withDom } from "../testdata/dom.js";
import {
	COLOR_MODE_STORAGE_KEY,
	colorModeScript,
	ModeSwitch,
	useColorMode,
} from "./index.js";

withDom();

function Probe() {
	const { choice, resolved, setChoice } = useColorMode();
	return (
		<div>
			<output data-testid="choice">{choice}</output>
			<output data-testid="resolved">{resolved}</output>
			<button type="button" onClick={() => setChoice("light")}>
				light
			</button>
			<button type="button" onClick={() => setChoice("dark")}>
				dark
			</button>
			<button type="button" onClick={() => setChoice("system")}>
				system
			</button>
		</div>
	);
}

const html = () => document.documentElement;

/** Runs the inline script the way a <script> in <head> would. */
function runScript() {
	new Function(colorModeScript)();
}

describe("colour mode", () => {
	test("mode.follows-device: with no choice the resolved mode is the device's, and follows a change", () => {
		const device = fakeDeviceScheme("dark");
		const view = render(<Probe />);
		expect(view.getByTestId("choice").textContent).toBe("system");
		expect(view.getByTestId("resolved").textContent).toBe("dark");
		expect(html().hasAttribute("data-theme")).toBe(false);
		act(() => device.set("light"));
		expect(view.getByTestId("resolved").textContent).toBe("light");
	});

	test("mode.person-choice: a choice sets data-theme, is stored, and overrides the device", () => {
		fakeDeviceScheme("dark");
		const view = render(<Probe />);
		fireEvent.click(view.getByText("light"));
		expect(html().getAttribute("data-theme")).toBe("light");
		expect(localStorage.getItem(COLOR_MODE_STORAGE_KEY)).toBe("light");
		expect(view.getByTestId("resolved").textContent).toBe("light");
		fireEvent.click(view.getByText("system"));
		expect(html().hasAttribute("data-theme")).toBe(false);
		expect(localStorage.getItem(COLOR_MODE_STORAGE_KEY)).toBeNull();
		expect(view.getByTestId("resolved").textContent).toBe("dark");
	});

	test("mode.person-choice: the stored choice comes back on the next visit", () => {
		fakeDeviceScheme("dark");
		localStorage.setItem(COLOR_MODE_STORAGE_KEY, "light");
		runScript();
		const view = render(<Probe />);
		expect(view.getByTestId("choice").textContent).toBe("light");
		expect(view.getByTestId("resolved").textContent).toBe("light");
	});

	test("mode.person-choice: ModeSwitch offers light, dark and device, and applies the pick", async () => {
		fakeDeviceScheme("light");
		const view = render(<ModeSwitch />);
		const trigger = view.getByRole("button", { name: /colour mode/i });
		fireEvent.pointerDown(trigger, { pointerType: "mouse", button: 0 });
		fireEvent.mouseDown(trigger, { button: 0 });
		fireEvent.pointerUp(trigger, { pointerType: "mouse", button: 0 });
		fireEvent.mouseUp(trigger, { button: 0 });
		fireEvent.click(trigger);
		const dark = await waitFor(() =>
			view.getByRole("menuitemradio", { name: /dark/i }),
		);
		expect(view.getByRole("menuitemradio", { name: /light/i })).toBeTruthy();
		expect(view.getByRole("menuitemradio", { name: /device/i })).toBeTruthy();
		fireEvent.click(dark);
		await waitFor(() => expect(html().getAttribute("data-theme")).toBe("dark"));
		expect(localStorage.getItem(COLOR_MODE_STORAGE_KEY)).toBe("dark");
	});

	test("mode.person-choice: blocked storage still applies the choice for the page", () => {
		fakeDeviceScheme("light");
		const original = Object.getOwnPropertyDescriptor(window, "localStorage");
		Object.defineProperty(window, "localStorage", {
			configurable: true,
			get() {
				throw new DOMException("blocked", "SecurityError");
			},
		});
		try {
			const view = render(<Probe />);
			fireEvent.click(view.getByText("dark"));
			expect(html().getAttribute("data-theme")).toBe("dark");
			expect(view.getByTestId("resolved").textContent).toBe("dark");
		} finally {
			if (original) Object.defineProperty(window, "localStorage", original);
		}
	});

	test("mode.no-flash: the inline script sets data-theme from storage before React runs", () => {
		localStorage.setItem(COLOR_MODE_STORAGE_KEY, "dark");
		runScript();
		expect(html().getAttribute("data-theme")).toBe("dark");
	});

	test("mode.no-flash: no stored choice, or a value it does not know, leaves data-theme unset", () => {
		runScript();
		expect(html().hasAttribute("data-theme")).toBe(false);
		localStorage.setItem(COLOR_MODE_STORAGE_KEY, "purple");
		runScript();
		expect(html().hasAttribute("data-theme")).toBe(false);
	});

	test("mode.no-flash: blocked storage does not throw and leaves the device mode", () => {
		const original = Object.getOwnPropertyDescriptor(window, "localStorage");
		Object.defineProperty(window, "localStorage", {
			configurable: true,
			get() {
				throw new DOMException("blocked", "SecurityError");
			},
		});
		try {
			expect(runScript).not.toThrow();
			expect(html().hasAttribute("data-theme")).toBe(false);
		} finally {
			if (original) Object.defineProperty(window, "localStorage", original);
		}
	});

	test("mode.toasts-follow: the Toaster uses the app's resolved mode, not the device's", async () => {
		fakeDeviceScheme("light");
		localStorage.setItem(COLOR_MODE_STORAGE_KEY, "dark");
		runScript();
		const view = render(
			<>
				<Probe />
				<Toaster />
			</>,
		);
		act(() => {
			toast("Saved");
		});
		const list = await waitFor(() => {
			const ol = view.baseElement.querySelector("[data-sonner-toaster]");
			if (!ol) throw new Error("no toaster list yet");
			return ol;
		});
		expect(list.getAttribute("data-sonner-theme")).toBe("dark");
		fireEvent.click(view.getByText("light"));
		await waitFor(() =>
			expect(
				view.baseElement
					.querySelector("[data-sonner-toaster]")
					?.getAttribute("data-sonner-theme"),
			).toBe("light"),
		);
	});
});
