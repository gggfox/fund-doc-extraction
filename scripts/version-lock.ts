import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { classifyRequest } from "../src/lib/classify";
import { DOC_TYPE_DEFS, variantInstructions, type DocTypeDef } from "../src/lib/doctypes";
import { FORM_VARIANTS, type FormVariant } from "../src/lib/lpaVariant";
import { extractRequest } from "../src/lib/extract";
import { EXTRACTABLE_DOC_TYPES, type ExtractableDocType } from "../src/lib/types";
import { guardedVersions, type GuardedVersion } from "../src/lib/versions";
import { VERSION_LOCK } from "../src/lib/versionLock";

export const LOCK_PATH = "src/lib/versionLock.ts";
const UPDATE = "npx tsx scripts/version-lock.ts --update";
const PLACEHOLDER = "<document>";

export type Lock = Record<string, Record<string, string>>;
export type Hashes = Record<string, string>;
export type Problem = { key: string; version: string; message: string };

const promptVariants = (t: ExtractableDocType): (FormVariant | undefined)[] => (t === "lpa" ? [undefined, ...FORM_VARIANTS] : [undefined]);

const sha256 = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function contentHashes(defs: Record<ExtractableDocType, DocTypeDef> = DOC_TYPE_DEFS): Hashes {
  const c = classifyRequest([{ page: 1, text: PLACEHOLDER }], "");
  const out: Hashes = { "classify.prompt": sha256({ system: c.system, user: c.user, jsonSchema: c.jsonSchema }) };
  for (const t of EXTRACTABLE_DOC_TYPES) {
    const requests = promptVariants(t).map((variant) =>
      extractRequest(PLACEHOLDER, { ...defs[t], instructions: variantInstructions(t, defs[t].instructions, variant) }, t),
    );
    const [first] = requests;
    if (!first) continue;
    const prompts = requests.map((r) => ({ system: r.system, user: r.user }));
    out[`${t}.prompt`] = sha256(prompts.length === 1 ? prompts[0] : prompts);
    out[`${t}.schema`] = sha256(first.jsonSchema);
  }
  return out;
}

const missing = (g: GuardedVersion): Problem => ({ ...g, message: `${g.key} version ${g.version} has no saved hash. Run \`${UPDATE}\`.` });
const changed = (g: GuardedVersion): Problem => ({
  ...g,
  message: `${g.key} changed, but version ${g.version} did not. Bump ${g.bump}, then run \`${UPDATE}\`.`,
});

function problemOf(g: GuardedVersion, locked: string | undefined, hash: string | undefined): Problem | null {
  if (locked === undefined) return missing(g);
  return locked === hash ? null : changed(g);
}

export function problems(lock: Lock, hashes: Hashes = contentHashes(), guarded = guardedVersions()): Problem[] {
  return guarded.flatMap((g) => problemOf(g, lock[g.key]?.[g.version], hashes[g.key]) ?? []);
}

export function updated(lock: Lock, hashes: Hashes = contentHashes(), guarded = guardedVersions()): { lock: Lock; refused: Problem[] } {
  const next: Lock = Object.fromEntries(Object.entries(lock).map(([k, v]) => [k, { ...v }]));
  const refused: Problem[] = [];
  for (const g of guarded) {
    const hash = hashes[g.key];
    const locked = next[g.key]?.[g.version];
    if (hash === undefined) continue;
    if (locked === undefined) next[g.key] = { ...next[g.key], [g.version]: hash };
    else if (locked !== hash) refused.push(changed(g));
  }
  return { lock: next, refused };
}

export function render(lock: Lock): string {
  return `export const VERSION_LOCK: Record<string, Record<string, string>> = ${JSON.stringify(lock, null, 2)};\n`;
}

function main(args: string[]): void {
  if (args.includes("--update")) {
    const { lock, refused } = updated(VERSION_LOCK);
    for (const p of refused) console.log(p.message);
    if (refused.length === 0) writeFileSync(LOCK_PATH, render(lock));
    process.exitCode = refused.length > 0 ? 1 : 0;
    return;
  }
  const found = problems(VERSION_LOCK);
  for (const p of found) console.log(p.message);
  process.exitCode = found.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
