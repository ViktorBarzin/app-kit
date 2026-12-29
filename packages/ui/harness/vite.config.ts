import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * The screenshot harness (library.visual-checks): a plain Vite + React app
 * that imports the BUILT package by its name, the way an app does. The
 * names resolve through package.json `exports` to dist/ (a package may
 * import itself by name), so run `bun run build` in packages/ui first.
 */
export default defineConfig({
	root: import.meta.dirname,
	plugins: [tailwindcss(), react()],
	// One bundle is fine for a test page.
	build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 2000 },
	preview: { host: "127.0.0.1", strictPort: true },
});
