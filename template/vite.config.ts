import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

// Bun's built-ins exist only at runtime. Server code may import them; the
// client build has no such entry, so a leak into the browser fails the build.
const bunBuiltins = ["bun", /^bun:/];

export default defineConfig({
	resolve: { tsconfigPaths: true },
	environments: {
		ssr: {
			// The component library goes to Nitro's bundle whole, as it does in
			// an app that installs it. Linked from the workspace, Vite would
			// inline it and leave a CommonJS require("react") inside Base UI
			// for Node's resolver, which loads a second React at run time.
			resolve: { external: ["@viktorbarzin/ui"] },
			build: { rolldownOptions: { external: bunBuiltins } },
		},
	},
	plugins: [
		// Bun preset: `bun .output/server/index.mjs` (ADR-0001, Runtime).
		nitro({
			preset: "bun",
			// Boot steps: JSON console, /metrics port, LISTEN at boot, graceful
			// shutdown (src/server/nitro-plugin.server.ts).
			plugins: [
				fileURLToPath(
					new URL("./src/server/nitro-plugin.server.ts", import.meta.url),
				),
			],
			rollupConfig: {
				external: bunBuiltins,
				// Base UI ships "use client" directives, which mean nothing to a server bundle.
				onwarn(
					warning: { code?: string },
					warn: (log: { code?: string }) => void,
				) {
					if (warning.code !== "MODULE_LEVEL_DIRECTIVE") warn(warning);
				},
			},
		}),
		tailwindcss(),
		tanstackStart(),
		viteReact(),
	],
});
