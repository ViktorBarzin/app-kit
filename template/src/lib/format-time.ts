/**
 * Times as the pages show them. Client-safe.
 *
 * A route's loader data renders twice, on the server and again in the
 * browser as React hydrates it, and the two texts must match or React throws
 * #418. `toLocaleString()` and Intl's styles take the runtime's own time zone,
 * language and ICU data, which differ between the server and each visitor's
 * browser, so they are not used for page text. This writes the instant in
 * UTC from the ISO form, which is the same text everywhere.
 */

/** "2026-12-28 07:04 UTC" */
export function formatUtc(at: Date | string): string {
	return `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}
