import { afterEach, describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import { type BuiltServer, listensOn, startBuiltServer } from "./index.js";

const ENTRY = resolve(import.meta.dir, "../testdata/healthz-server.ts");

describe("listensOn", () => {
	let holder: ReturnType<typeof Bun.serve> | null = null;
	afterEach(async () => {
		await holder?.stop(true);
		holder = null;
	});

	test("names the process that listens on a port, and no other", async () => {
		holder = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			fetch: () => new Response("ok"),
		});
		const port = holder.port as number;
		expect(await listensOn(process.pid, port)).toBe(true);

		const other = Bun.spawn(["sleep", "5"]);
		try {
			expect(await listensOn(other.pid, port)).toBe(false);
		} finally {
			other.kill(9);
			await other.exited;
		}
	});

	test("is false for a process that has exited", async () => {
		const gone = Bun.spawn(["true"]);
		await gone.exited;
		expect(await listensOn(gone.pid, 1)).toBe(false);
	});
});

describe("startBuiltServer", () => {
	let started: BuiltServer | null = null;
	let holder: ReturnType<typeof Bun.serve> | null = null;
	afterEach(async () => {
		await started?.stop();
		started = null;
		await holder?.stop(true);
		holder = null;
	});

	test("starts the entry and returns its origin", async () => {
		started = await startBuiltServer({
			entry: ENTRY,
			env: {},
			metricsPort: false,
		});
		const health = await fetch(`${started.origin}/healthz`);
		expect(await health.json()).toMatchObject({ server: "child" });
	}, 20_000);

	test("does not take another process's /healthz on its port for its own", async () => {
		// Another process takes the picked port and answers 200 on /healthz
		// while the child still loads and has not yet tried to bind.
		const start = startBuiltServer({
			entry: ENTRY,
			env: { START_DELAY_MS: "1500" },
			metricsPort: false,
			origin: (port) => {
				holder = Bun.serve({
					hostname: "127.0.0.1",
					port,
					fetch: () => Response.json({ server: "someone else" }),
				});
				return {};
			},
		});
		await expect(start).rejects.toThrow(/Is port \d+ in use/);
	}, 20_000);
});
