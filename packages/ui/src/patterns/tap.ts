/**
 * The class that makes a control at least 44px tall on phones
 * (pattern.phone-targets). Stock controls are 28 to 36px tall, which suits a
 * mouse; below md the patterns raise every control they draw to 44px.
 * `min-height` wins over the stock `height`, so no stock class is removed.
 */
export const PHONE_TARGET = "max-md:min-h-11";

/** PHONE_TARGET for a square icon button: 44px wide as well as tall. */
export const PHONE_ICON_TARGET = "max-md:min-h-11 max-md:min-w-11";

/** An error's message, or nothing for a value that is not an Error. */
export function reason(error: unknown): string | undefined {
	return error instanceof Error && error.message ? error.message : undefined;
}
