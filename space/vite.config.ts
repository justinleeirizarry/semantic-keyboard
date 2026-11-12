// The Hugging Face Space: "Ask about words", a playground for the model on its own. A static page that runs the model
// in the visitor's browser with the keyboard's own tokenizer and scorer. Build: `pnpm space:build` -> space/dist.
// Dev (`pnpm space:dev`) serves the local model bundle from ../public/model; the built page loads it from the Hub.
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig(({ command }) => ({
  root: here,
  base: "./",
  publicDir: command === "serve" ? "../public" : false,
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  server: { fs: { allow: [".."] } },
  build: { outDir: "dist", emptyOutDir: true, assetsInlineLimit: 0 },
}));
