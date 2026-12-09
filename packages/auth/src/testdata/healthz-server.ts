/**
 * A stand-in for an app's built server in testing/built-server.test.ts: it
 * binds PORT on HOST, answers /healthz, and exits with Bun's own EADDRINUSE
 * error when the port is taken. START_DELAY_MS waits before the bind, as an
 * app does while it loads its bundle.
 */
export {};

await Bun.sleep(Number(process.env.START_DELAY_MS ?? 0));
Bun.serve({
	hostname: process.env.HOST,
	port: Number(process.env.PORT),
	fetch: (request) =>
		new URL(request.url).pathname === "/healthz"
			? Response.json({ server: "child", pid: process.pid })
			: new Response("not found", { status: 404 }),
});
