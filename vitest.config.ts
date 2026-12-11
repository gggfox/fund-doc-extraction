import { readFile } from "node:fs/promises";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

function wasmModule(): Plugin {
  return {
    name: "wasm-module",
    apply: "serve",
    enforce: "pre",
    async load(id) {
      if (id.includes("?") || !id.endsWith(".wasm")) return null;
      const base64 = (await readFile(id)).toString("base64");
      return `export default new WebAssembly.Module(Uint8Array.from(atob(${JSON.stringify(base64)}), (c) => c.charCodeAt(0)));`;
    },
  };
}

export default defineConfig({
  plugins: [wasmModule()],
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    server: { deps: { inline: ["convex-test", "password-hash-wasm"] } },
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts"],
      exclude: ["src/lib/schemas/**"],
      thresholds: { statements: 91, branches: 80, functions: 94, lines: 93 },
    },
  },
});
