import { schemaVersionOf } from "../config";
import { stepModelKey, type StoredModelSet } from "./modelConfig";
import { promptVersionOf } from "./versions";

export function runKey(sha256: string, docType: string, models: StoredModelSet): string {
  const schema = schemaVersionOf(docType);
  return `${sha256}:${docType}:${promptVersionOf(docType)}:${schema}:${stepModelKey(models)}`;
}
