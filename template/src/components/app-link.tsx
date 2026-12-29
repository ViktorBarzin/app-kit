import { Link } from "@tanstack/react-router";
import type { LinkComponent } from "@viktorbarzin/ui/shell";

/**
 * The router's Link in the shape the library's App shell and Page patterns
 * take: they never import the router, so the app passes this in.
 */
export const AppLink: LinkComponent = ({ to, ...props }) => (
	<Link to={to} {...props} />
);
