import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "libmedia-runtime-chunks",
      apply: "build",
      closeBundle() {
        const source = resolve(process.cwd(), "node_modules/@libmedia/avtranscoder/dist/esm");
        const destination = resolve(process.cwd(), "dist/assets");
        mkdirSync(destination, { recursive: true });
        for (const file of readdirSync(source).filter((name) => name.endsWith(".avtranscoder.js"))) {
          copyFileSync(resolve(source, file), resolve(destination, file));
        }
      },
    },
  ],
  worker: {
    format: "es",
  },
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "credentialless",
    },
  },
  preview: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "credentialless",
    },
  },
  optimizeDeps: {
    // Loaded on demand. Without this the dev server reloads the page, losing the open project, on their first use.
    include: ["mediabunny", "@mediapipe/tasks-vision", "@huggingface/transformers", "@sapphi-red/web-noise-suppressor"],
    exclude: ["@libmedia/avtranscoder"],
  },
});
