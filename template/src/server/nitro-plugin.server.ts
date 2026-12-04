/**
 * Nitro runtime plugin: runs once when the built server starts, before it
 * listens (registered in vite.config.ts).
 *
 * - console output (Nitro's error handler, srvx's banner) becomes JSON lines,
 *   with the service fields (service.name, service.version,
 *   deployment.environment.name) on every line;
 * - server telemetry starts when a write key or a DSN is configured: product
 *   events to the event pipeline with the key, errors to GlitchTip with the
 *   DSN. Every ERROR log line, console.error included, is reported too, so an
 *   error a framework only logs still reaches GlitchTip;
 * - /metrics is served on METRICS_PORT, which the ingress does not route;
 * - the realtime LISTEN connection opens at boot, so its gauges mean
 *   something before the first SSE subscriber, unless the connection budget
 *   turns realtime off;
 * - SIGTERM/SIGINT close the SSE streams and LISTEN, let in-flight requests
 *   finish, send queued telemetry, close the metrics listener and the pool,
 *   then exit.
 */
import * as Sentry from "@sentry/bun";
import {
	installJsonConsole,
	onErrorRecord,
	setLogService,
} from "@viktorbarzin/log";
import { startMetricsServer } from "@viktorbarzin/metrics";
import { installShutdown } from "@viktorbarzin/runtime";
import {
	closeAndFlush,
	initServerTelemetry,
	reportLoggedError,
} from "@viktorbarzin/telemetry/server";
import { definePlugin } from "nitro";

import { assertBunVersion } from "#/lib/bun-version";

import { pool } from "./db.server";
import {
	databaseConfigured,
	isDevelopment,
	metricsPort,
	realtimeEnabled,
	serverErrorDsn,
	serviceInfo,
	telemetrySettings,
} from "./env.server";
import { realtime } from "./realtime.server";

export default definePlugin(() => {
	// Bun-only steps; `vite dev` may run the server outside Bun.
	if (typeof Bun === "undefined") return;
	assertBunVersion(Bun.version);
	setLogService(serviceInfo());
	if (!isDevelopment()) installJsonConsole();
	const telemetry = telemetrySettings();
	const dsn = serverErrorDsn();
	if (telemetry || dsn) {
		const service = serviceInfo();
		initServerTelemetry({
			writeKey: telemetry?.writeKey,
			host: telemetry?.eventsUrl,
			release: service.version,
			service: service.name,
			environment: service.environment,
			dsn: dsn ?? undefined,
			sentry: Sentry,
		});
		onErrorRecord(reportLoggedError);
	}
	const metrics = startMetricsServer({ port: metricsPort() });
	if (databaseConfigured() && realtimeEnabled())
		void realtime.start().catch(() => {});
	installShutdown({
		beforeDrain: [{ name: "realtime", run: () => realtime.stop() }],
		afterDrain: [
			{ name: "telemetry", run: () => closeAndFlush(2000) },
			{ name: "metrics", run: () => metrics?.stop() },
			{ name: "pool", run: () => pool.close() },
		],
	});
});
