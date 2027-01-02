/**
 * The class that makes a control at least 44px tall on phones
 * (pattern.phone-targets). The library's Button, Input and SelectTrigger carry
 * it themselves (library.phone-controls), so it is for controls the library
 * does not draw, such as a plain link or a list row.
 * `min-height` wins over a `height` class, so no other class is removed.
 */
export const PHONE_TARGET = "max-md:min-h-11";

/** PHONE_TARGET for a square icon button: 44px wide as well as tall. */
export const PHONE_ICON_TARGET = "max-md:min-h-11 max-md:min-w-11";

/** An error's message, or nothing for a value that is not an Error. */
export function reason(error: unknown): string | undefined {
	return error instanceof Error && error.message ? error.message : undefined;
}
