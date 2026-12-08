import { CONFIG } from "../config";

export function runKey(sha256: string, docType: string): string {
  const schema = (CONFIG.versions.schema as Record<string, number>)[docType] ?? 0;
  return `${sha256}:${docType}:${CONFIG.versions.prompt}:${schema}`;
}
