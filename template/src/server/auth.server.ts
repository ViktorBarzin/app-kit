/**
 * Identity (@viktorbarzin/auth): the app signs people in itself through
 * Authentik, on Cloud as on the Terraform app module (sessions, bearer
 * tokens, the 15-minute membership re-check from each person's refresh
 * token, request + approve or invite, CSRF).
 */
import { type AppAuth, createAppAuth } from "@viktorbarzin/auth";
import { setLogContext } from "@viktorbarzin/log";

import { pool } from "./db.server";
import { authConfig } from "./env.server";

export const appAuth: AppAuth<Record<never, never>> = createAppAuth(() =>
	authConfig(() => pool.getDb()),
);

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
