import { schemaVersionOf } from "../config";
import { DOC_TYPE_DEFS } from "./doctypes";
import { CLASSIFY_PROMPT_VERSION } from "./schemas/classify";
import { EXTRACTABLE_DOC_TYPES, isExtractableDocType } from "./types";
import { VERSION_LOCK } from "./versionLock";

export type GuardedVersion = { key: string; version: string; bump: string };

export function guardedVersions(): GuardedVersion[] {
  return [
    { key: "classify.prompt", version: CLASSIFY_PROMPT_VERSION, bump: "CLASSIFY_PROMPT_VERSION in src/lib/schemas/classify.ts" },
    ...EXTRACTABLE_DOC_TYPES.flatMap((t) => [
      { key: `${t}.prompt`, version: DOC_TYPE_DEFS[t].promptVersion, bump: `the prompt version in src/lib/schemas/${t}.ts` },
      { key: `${t}.schema`, version: String(schemaVersionOf(t)), bump: `CONFIG.versions.schema.${t} in src/config.ts` },
    ]),
  ];
}

export function promptVersionOf(docType: string): string {
  return isExtractableDocType(docType) ? DOC_TYPE_DEFS[docType].promptVersion : CLASSIFY_PROMPT_VERSION;
}

export const PROMPT_VERSIONS = [
  `classify=${CLASSIFY_PROMPT_VERSION}`,
  ...EXTRACTABLE_DOC_TYPES.map((t) => `${t}=${DOC_TYPE_DEFS[t].promptVersion}`),
].join(",");

export function lockedHash(key: string, version: string): string | null {
  return VERSION_LOCK[key]?.[version] ?? null;
}

export function runHashes(docType: string): { promptHash?: string; schemaHash?: string } {
  if (!isExtractableDocType(docType)) return {};
  const promptHash = lockedHash(`${docType}.prompt`, promptVersionOf(docType));
  const schemaHash = lockedHash(`${docType}.schema`, String(schemaVersionOf(docType)));
  return { ...(promptHash ? { promptHash } : {}), ...(schemaHash ? { schemaHash } : {}) };
}
