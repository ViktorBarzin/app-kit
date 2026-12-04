/**
 * Server telemetry for Bun and Node: product events through the Segment
 * Node SDK to the event pipeline, and optionally Sentry for errors.
 *
 * `initServerTelemetry` once at boot; then `track`, `identify` and
 * `reportServerError` anywhere; `closeAndFlush` on shutdown. The client is one per process (kept on
 * globalThis), so a server bundled twice still has one queue.
 */
import { Analytics } from "@segment/analytics-node";

import { checkEvent, type EventProperties } from "../index.js";
import { currentRequestContext } from "./request.js";

export { VISITOR_HEADER } from "../index.js";
export {
	currentRequestContext,
	MAX_USER_AGENT_LENGTH,
	type RequestContext,
	type RequestContextOptions,
	type RequestLike,
	requestContextFrom,
	withRequestContext,
} from "./request.js";

/** The parts of `@sentry/bun` (or `@sentry/node`) this package calls. Pass the module itself. */
export interface SentryServerLike {
	init(options: { dsn: string; release: string; environment: string }): unknown;
	flush(timeout?: number): PromiseLike<boolean>;
	captureException(exception: unknown): unknown;
	captureMessage(message: string, level?: "error" | "fatal"): unknown;
}

/** An ERROR or FATAL log record; `@viktorbarzin/log`'s `onErrorRecord` hands over this shape. */
export interface LoggedError {
	level: "ERROR" | "FATAL";
	message: string;
	error: unknown;
}

/**
 * True for what normal request flow throws rather than a fault: a thrown
 * Response (a redirect, a 401), a router not-found, and an error carrying a
 * status below 500 (an ApiError 404, say). Those are answers, not Errors.
 */
export function isExpectedError(err: unknown): boolean {
	if (err instanceof Response) return true;
	if (typeof err !== "object" || err === null) return false;
	if ((err as { isNotFound?: unknown }).isNotFound === true) return true;
	const status = (err as { status?: unknown }).status;
	return typeof status === "number" && status < 500;
}

export interface ServerTelemetryConfig {
	/** The app's write key for the event pipeline. Without one no events are sent; errors still are. */
	writeKey?: string | undefined;
	/** The event pipeline's origin, e.g. `http://pipeline.namespace.svc.cluster.local`. Needed with `writeKey`. */
	host?: string | undefined;
	/**
	 * The batch path on `host`. Default `/v1/batch`. A path prefix belongs
	 * here, not in `host`: the URL is resolved as `new URL(path, host)`.
	 */
	path?: string | undefined;
	/** The app's release, e.g. the image tag. Sent as `context.app.version`. */
	release: string;
	/** The app's name, sent as `context.app.name`. */
	service?: string | undefined;
	/** Sentry's environment. Default `production`. */
	environment?: string | undefined;
	/** Send events. Default true; false still checks them. */
	enabled?: boolean | undefined;
	/** Messages per request. Default 15 (the SDK's). */
	flushAt?: number | undefined;
	/** Milliseconds before a partial batch is sent. Default 10000 (the SDK's). */
	flushInterval?: number | undefined;
	/** A Sentry DSN; errors are reported only when this and `sentry` are given. */
	dsn?: string | undefined;
	/** The `@sentry/bun` module (`import * as Sentry from "@sentry/bun"`). */
	sentry?: SentryServerLike | undefined;
	/**
	 * The anonymousId of events with neither a person nor a visitor id, e.g.
	 * from a job. Default `server:<service>` (`server` without a service).
	 */
	defaultAnonymousId?: string | undefined;
	/** Where problems with events and delivery go. Default `console.warn`. */
	warn?: ((message: string) => void) | undefined;
}

/**
 * Who the event is about: the person's `sub`, an anonymous id, both, or
 * neither. A missing anonymousId is the request's visitor id
 * (`withRequestContext`); without one, a message with a userId sends none
 * and one without sends `defaultAnonymousId`. Never a random id per event.
 */
export interface Identity {
	userId?: string | undefined;
	anonymousId?: string | undefined;
}

export type TrackParams = {
	event: string;
	properties?: EventProperties | undefined;
} & Identity;

export type IdentifyParams = {
	/** The person's `sub`. */
	userId: string;
	anonymousId?: string | undefined;
	traits?: Record<string, unknown> | undefined;
};

export interface ServerTelemetry {
	readonly active: boolean;
	/** A product event: `noun.past_verb` and snake_case property keys. */
	track(params: TrackParams): void;
	identify(params: IdentifyParams): void;
	/** Send what is queued now. */
	flush(): Promise<void>;
	/** Send what is queued and stop; for shutdown. Waits at most `timeoutMs`. */
	closeAndFlush(timeoutMs?: number): Promise<void>;
	/** Report an error to Sentry, unless `isExpectedError` says it is normal flow. */
	reportError(err: unknown): void;
	/** Report a logged ERROR or FATAL record: its error, or its message when it has none. */
	reportLoggedError(record: LoggedError): void;
}

export function createServerTelemetry(
	config: ServerTelemetryConfig,
): ServerTelemetry {
	const warn = config.warn ?? ((message: string) => console.warn(message));
	const active = config.enabled ?? true;
	const app = {
		...(config.service ? { name: config.service } : {}),
		version: config.release,
	};

	const analytics =
		active && config.writeKey && config.host
			? new Analytics({
					writeKey: config.writeKey,
					host: config.host,
					path: config.path ?? "/v1/batch",
					...(config.flushAt !== undefined ? { flushAt: config.flushAt } : {}),
					...(config.flushInterval !== undefined
						? { flushInterval: config.flushInterval }
						: {}),
				})
			: null;
	analytics?.on("error", (err) => {
		warn(`telemetry: delivery failed: ${String(err.reason ?? err.code)}`);
	});

	const fallbackAnonymousId =
		config.defaultAnonymousId ??
		(config.service ? `server:${config.service}` : "server");

	/** The ids that are set, and `context` with the request's sender. */
	function envelope({ userId, anonymousId }: Identity) {
		const request = currentRequestContext();
		const anon =
			anonymousId ??
			request.visitorId ??
			(userId === undefined ? fallbackAnonymousId : undefined);
		const ids =
			userId === undefined
				? { anonymousId: anon ?? fallbackAnonymousId }
				: { userId, ...(anon === undefined ? {} : { anonymousId: anon }) };
		const context = {
			app,
			...(request.clientIp ? { ip: request.clientIp } : {}),
			...(request.userAgent ? { userAgent: request.userAgent } : {}),
		};
		return { ...ids, context };
	}

	const sentry = active && config.dsn && config.sentry ? config.sentry : null;
	sentry?.init({
		dsn: config.dsn ?? "",
		release: config.release,
		environment: config.environment ?? "production",
	});

	function reportError(err: unknown): void {
		if (sentry && !isExpectedError(err)) sentry.captureException(err);
	}

	return {
		active,
		reportError,
		reportLoggedError(record) {
			if (record.error !== undefined) reportError(record.error);
			else
				sentry?.captureMessage(
					record.message,
					record.level === "FATAL" ? "fatal" : "error",
				);
		},
		track(params) {
			const result = checkEvent(params.event, params.properties);
			for (const problem of result.problems) warn(`telemetry: ${problem}`);
			if (!analytics || !result.accepted) return;
			analytics.track({
				...envelope(params),
				event: result.accepted.event,
				properties: result.accepted.properties,
			});
		},
		identify(params) {
			analytics?.identify({
				...envelope(params),
				...(params.traits ? { traits: params.traits } : {}),
			});
		},
		async flush() {
			await analytics?.flush();
		},
		async closeAndFlush(timeoutMs = 5000) {
			await Promise.all([
				analytics?.closeAndFlush({ timeout: timeoutMs }),
				sentry?.flush(timeoutMs),
			]);
		},
	};
}

const SLOT = Symbol.for("@viktorbarzin:telemetry-server");

function slot(): Record<symbol, ServerTelemetry | undefined> {
	return globalThis as unknown as Record<symbol, ServerTelemetry | undefined>;
}

/** Start the process's client. A second call returns the first one. */
export function initServerTelemetry(
	config: ServerTelemetryConfig,
): ServerTelemetry {
	const existing = slot()[SLOT];
	if (existing) return existing;
	const telemetry = createServerTelemetry(config);
	slot()[SLOT] = telemetry;
	return telemetry;
}

/** A product event through the process's client; dropped before `initServerTelemetry`. */
export function track(params: TrackParams): void {
	slot()[SLOT]?.track(params);
}

export function identify(params: IdentifyParams): void {
	slot()[SLOT]?.identify(params);
}

export async function flush(): Promise<void> {
	await slot()[SLOT]?.flush();
}

/**
 * Report an error through the process's client: what a request middleware or
 * server-function middleware calls when a handler throws. Nothing before
 * `initServerTelemetry` or without a DSN.
 */
export function reportServerError(err: unknown): void {
	slot()[SLOT]?.reportError(err);
}

/** Pass to `@viktorbarzin/log`'s `onErrorRecord`, so logged errors reach Sentry too. */
export function reportLoggedError(record: LoggedError): void {
	slot()[SLOT]?.reportLoggedError(record);
}

/** Send what is queued and drop the process's client; for shutdown. */
export async function closeAndFlush(timeoutMs?: number): Promise<void> {
	const telemetry = slot()[SLOT];
	slot()[SLOT] = undefined;
	await telemetry?.closeAndFlush(timeoutMs);
}
