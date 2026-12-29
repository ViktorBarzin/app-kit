/**
 * Identity (@viktorbarzin/auth). The app signs people in itself through
 * Authentik, on Cloud (`signIn: app`) as on the Terraform app module:
 * sessions, bearer tokens, the 15-minute membership re-check from each
 * person's refresh token, request + approve or invite, CSRF.
 *
 * An App behind Cloud's edge (`signIn: edge`, the mode of every App made
 * before per-App clients) gets no OIDC client: the edge signs people in and
 * forwards who they are, and createCloudAuth trusts those headers only with
 * the edge secret. Both return the same interface, so the rest of the app
 * does not care which one runs.
 */
import {
	type AppAuth,
	createAppAuth,
	createCloudAuth,
} from "@viktorbarzin/auth";
import { setLogContext } from "@viktorbarzin/log";

import { pool } from "./db.server";
import { authConfig, behindCloudEdge, cloudAuthConfig } from "./env.server";

export const appAuth: AppAuth<Record<never, never>> = behindCloudEdge()
	? createCloudAuth(cloudAuthConfig)
	: createAppAuth(() => authConfig(() => pool.getDb()));

/**
 * The signed-in member, or a 401/403 ApiError. Their `sub` becomes
 * `enduser.id` on the rest of this request's log lines, the access-log line
 * included.
 */
export async function requireMember(request: Request) {
	const user = await appAuth.requireUser(request);
	if (user.sub) setLogContext({ enduserId: user.sub });
	return user;
}
