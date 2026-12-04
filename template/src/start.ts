import { createMiddleware, createStart } from "@tanstack/react-start";
import { getLogger, withLogContext } from "@viktorbarzin/log";
import { createHandlerLabeler, observeRequest } from "@viktorbarzin/metrics";
import { withFrameDenial } from "@viktorbarzin/runtime";
import { reportServerError } from "@viktorbarzin/telemetry/server";

import { app } from "#/app.config";
import { appAuth } from "#/server/auth.server";
import { raiseIdleTimeout } from "#/server/request-idle.server";

const accessLog = getLogger(`${app.slug}.http`);
const label = createHandlerLabeler({
	known: ["/api/items", "/api/events", "/healthz"],
});

/**
 * Every request: Bun's idle timeout raised from 10 s to its maximum, 255 s
 * (request-idle.server.ts), in-flight tracking for
 * graceful shutdown, request metrics and one access-log line for /api calls.
 * The request runs in its own log context, so `enduser.id` set once the
 * session is known (auth.server.ts, requireMember) is on every later line of
 * the request, the access-log line included.
 * Server-only: Start strips `.server()` bodies and the imports only they use
 * from the client bundle.
 */
const observe = createMiddleware().server(({ request, next }) =>
	withLogContext({}, async () => {
		const done = observeRequest(request, { label, accessLog });
		raiseIdleTimeout(request);
		let status = 500;
		try {
			const result = await next();
			status = result.response.status;
			return result;
		} finally {
			done(status);
		}
	}),
);

/** Anti-framing headers on every response. */
const frameDeny = createMiddleware().server(async ({ next }) => {
	const result = await next();
	return { ...result, response: withFrameDenial(result.response) };
});

/**
 * The explicit CSRF check (ADR-0001, Browser security): state-changing
 * requests and the SSE stream must come from a public origin. Covers server
 * functions, server routes and /api/events alike.
 */
const csrf = createMiddleware().server(async ({ request, next }) => {
	const rejection = appAuth.csrfRejection(request);
	if (rejection) return rejection;
	return next();
});
// Tell Start this is the app's CSRF middleware, so it does not warn in dev.
Object.defineProperty(csrf, Symbol.for("tanstack-start:csrf-middleware"), {
	value: true,
});

/**
 * A server function that throws: Start serializes the error into its answer
 * and logs nothing, so report it here. Errors a route throws, and /api errors
 * (handleApi logs them), are ERROR log lines, which nitro-plugin.server.ts
 * reports.
 */
const reportFunctionErrors = createMiddleware({ type: "function" }).server(
	async ({ next }) => {
		try {
			return await next();
		} catch (err) {
			reportServerError(err);
			throw err;
		}
	},
);

export const startInstance = createStart(() => ({
	requestMiddleware: [observe, frameDeny, csrf],
	functionMiddleware: [reportFunctionErrors],
}));
