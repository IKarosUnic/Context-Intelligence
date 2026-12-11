import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Two HTML entries, one resource:
 * - panel.html  -> jira:issuePanel  (manifest resource: main-custom-ui/panel)
 * - global.html -> jira:globalPage  (manifest resource: main-custom-ui/global)
 * Output goes to build/, which is what manifest.yml `resources.path` points to.
 */
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    outDir: "build",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        panel: resolve(__dirname, "panel.html"),
        global: resolve(__dirname, "global.html"),
      },
    },
  },
});
