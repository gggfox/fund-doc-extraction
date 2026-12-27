import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Plugin } from "vite";
import { pdfjsAssetPath } from "./src/lib/pdfjsAssets.ts";

const root = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));

const FOLDERS = ["cmaps", "standard_fonts", "iccs", "wasm"];
const SKIPPED = /\.wasm$|^quickjs/;

type Asset = { name: string; file: string };

async function pdfjsFiles(): Promise<Asset[]> {
  const lists = await Promise.all(
    FOLDERS.map(async (folder) =>
      (await readdir(join(root, folder))).filter((name) => !SKIPPED.test(name)).map((name) => ({ name: `${folder}/${name}`, file: join(root, folder, name) })),
    ),
  );
  return [{ name: "pdf.worker.js", file: join(root, "build/pdf.worker.min.mjs") }, ...lists.flat()];
}

async function pdfjsBase(): Promise<string> {
  const pkg: unknown = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  if (typeof pkg !== "object" || pkg === null || !("version" in pkg) || typeof pkg.version !== "string") throw new Error("pdfjs-dist has no version.");
  return pdfjsAssetPath(pkg.version);
}

export function pdfjsAssets(): Plugin {
  return {
    name: "pdfjs-assets",
    async configureServer(server) {
      const base = await pdfjsBase();
      const files = new Map((await pdfjsFiles()).map(({ name, file }) => [`${base}${name}`, file]));
      server.middlewares.use((req, res, next) => {
        const file = files.get((req.url ?? "").split("?")[0] ?? "");
        if (!file) return next();
        res.setHeader("Content-Type", file.endsWith("js") ? "text/javascript" : "application/octet-stream");
        readFile(file).then((body) => res.end(body), next);
      });
    },
    async generateBundle() {
      if (this.environment.name !== "client") return;
      const base = await pdfjsBase();
      for (const { name, file } of await pdfjsFiles()) {
        this.emitFile({ type: "asset", fileName: `${base.slice(1)}${name}`, source: await readFile(file) });
      }
    },
  };
}
