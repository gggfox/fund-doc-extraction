import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { pdfjsAssets } from "./vite.pdfjs.ts";

export default defineConfig({
  plugins: [pdfjsAssets(), tanstackStart({ spa: { enabled: true } }), viteReact()],
});
