// The Hugging Face Space ("Ask about words"). Dev serves the model from ../public/model; the build loads it from the Hub.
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
