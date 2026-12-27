import type { PDFDocumentLoadingTask, PDFPageProxy } from "pdfjs-dist";
import { CONFIG } from "../../config";
import { pdfjsAssetPath } from "../../lib/pdfjsAssets";

export type OpenPdf = { pages: PDFPageProxy[]; truncated: boolean };

export class SignedOutError extends Error {}

const loadPdfjs = () => import("pdfjs-dist");

async function fetchSource(url: string, token: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal });
  if (response.status === 401) throw new SignedOutError();
  if (!response.ok) throw new Error(`The document request returned ${response.status}.`);
  return response.arrayBuffer();
}

async function startTask(url: string, token: string, signal: AbortSignal): Promise<PDFDocumentLoadingTask> {
  const [pdfjs, data] = await Promise.all([loadPdfjs(), fetchSource(url, token, signal)]);
  signal.throwIfAborted();
  const assets = new URL(pdfjsAssetPath(pdfjs.version), window.location.origin).href;
  pdfjs.GlobalWorkerOptions.workerSrc = `${assets}pdf.worker.js`;
  return pdfjs.getDocument({
    data,
    cMapUrl: `${assets}cmaps/`,
    standardFontDataUrl: `${assets}standard_fonts/`,
    iccUrl: `${assets}iccs/`,
    wasmUrl: `${assets}wasm/`,
    useWasm: false,
    enableXfa: false,
    maxImageSize: CONFIG.limits.viewerMaxImagePixels,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
}

export async function openPdf(url: string, token: string, signal: AbortSignal): Promise<OpenPdf> {
  const task = await startTask(url, token, signal);
  signal.addEventListener("abort", () => void task.destroy(), { once: true });
  const pdf = await task.promise;
  const count = Math.min(pdf.numPages, CONFIG.limits.maxPages);
  const pages = await Promise.all(Array.from({ length: count }, (_, i) => pdf.getPage(i + 1)));
  return { pages, truncated: pdf.numPages > count };
}
