import { CONFIG, schemaVersionOf } from "../config";
import { stepModelKey, type ModelSet } from "./modelConfig";

export function runKey(sha256: string, docType: string, models: ModelSet): string {
  const schema = schemaVersionOf(docType);
  return `${sha256}:${docType}:${CONFIG.versions.prompt}:${schema}:${stepModelKey(models)}`;
}
