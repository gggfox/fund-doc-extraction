import { schemaVersionOf } from "../config";
import { stepModelKey, type ModelSet } from "./modelConfig";
import { promptVersionOf } from "./versions";

export function runKey(sha256: string, docType: string, models: ModelSet): string {
  const schema = schemaVersionOf(docType);
  return `${sha256}:${docType}:${promptVersionOf(docType)}:${schema}:${stepModelKey(models)}`;
}
