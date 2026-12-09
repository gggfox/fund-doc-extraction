import { CONFIG, schemaVersionOf } from "../config";

export function runKey(sha256: string, docType: string): string {
  const schema = schemaVersionOf(docType);
  return `${sha256}:${docType}:${CONFIG.versions.prompt}:${schema}`;
}
