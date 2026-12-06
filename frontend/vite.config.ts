import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// The follow-up files under public/data/followups/ carry an internal research
// `notes` field the UI never renders. Keep it in the repo, but strip it from
// the copies Vite emits into the deployed bundle so it is not published.
function stripFollowupNotes(): Plugin {
  let outDir = "";
  return {
    name: "strip-followup-notes",
    apply: "build",
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    closeBundle() {
      const dir = join(outDir, "data", "followups");
      if (!existsSync(dir)) return;
      let stripped = 0;
      for (const file of readdirSync(dir)) {
        if (!file.endsWith(".json")) continue;
        const path = join(dir, file);
        const data = JSON.parse(readFileSync(path, "utf8"));
        if (!data || typeof data !== "object" || !("notes" in data)) continue;
        delete data.notes;
        writeFileSync(path, JSON.stringify(data) + "\n");
        stripped++;
      }
      console.log(`strip-followup-notes: removed notes from ${stripped} follow-up files`);
    },
  };
}

// `base` is the path the site is served from on GitHub Pages.
// In dev (`npm run dev`) we want plain `/` so localhost works without subpath.
export default defineConfig(({ command }) => ({
  base: command === "build" ? "/u2b-will-classifier/" : "/",
  plugins: [react(), stripFollowupNotes()],
  server: { port: 5173 },
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        // Keep the map library in its own long-cacheable chunk.
        manualChunks: {
          leaflet: ["leaflet", "leaflet.markercluster"],
        },
      },
    },
  },
}));
