import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";

import { Button } from "../components/ui/button.js";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "../components/ui/dropdown-menu.js";
import { PHONE_ICON_TARGET } from "../patterns/tap.js";
import { type ColorModeChoice, useColorMode } from "./color-mode.js";

export interface ModeSwitchProps {
	/** Accessible name of the trigger button. */
	label?: string;
	/** Item labels, for apps in another language. */
	labels?: Partial<Record<ColorModeChoice, string>>;
}

const DEFAULT_LABELS: Record<ColorModeChoice, string> = {
	light: "Light",
	dark: "Dark",
	system: "Device",
};

/** A menu button to choose light, dark or the device's mode. */
export function ModeSwitch({ label = "Colour mode", labels }: ModeSwitchProps) {
	const { choice, resolved, setChoice } = useColorMode();
	const text = { ...DEFAULT_LABELS, ...labels };
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					<Button
						variant="ghost"
						size="icon"
						className={PHONE_ICON_TARGET}
						aria-label={label}
					/>
				}
			>
				{resolved === "dark" ? <MoonIcon /> : <SunIcon />}
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-36">
				<DropdownMenuRadioGroup
					value={choice}
					onValueChange={(value) => setChoice(value as ColorModeChoice)}
				>
					<DropdownMenuRadioItem value="light">
						<SunIcon />
						{text.light}
					</DropdownMenuRadioItem>
					<DropdownMenuRadioItem value="dark">
						<MoonIcon />
						{text.dark}
					</DropdownMenuRadioItem>
					<DropdownMenuRadioItem value="system">
						<MonitorIcon />
						{text.system}
					</DropdownMenuRadioItem>
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
