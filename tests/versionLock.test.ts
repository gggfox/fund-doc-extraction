import { describe, expect, it } from "vitest";
import { z } from "zod";
import { contentHashes, problems, render, updated } from "../scripts/version-lock";
import { DOC_TYPE_DEFS } from "../src/lib/doctypes";
import { W9Schema } from "../src/lib/schemas/w9";
import { CLASSIFY_PROMPT_VERSION } from "../src/lib/schemas/classify";
import { guardedVersions, promptVersionOf, PROMPT_VERSIONS, runHashes } from "../src/lib/versions";
import { VERSION_LOCK } from "../src/lib/versionLock";

const w9 = DOC_TYPE_DEFS.w9;
const editedPrompt = contentHashes({ ...DOC_TYPE_DEFS, w9: { ...w9, instructions: `${w9.instructions}\n- Also read line 7.` } });
const editedSchema = contentHashes({ ...DOC_TYPE_DEFS, w9: { ...w9, schema: W9Schema.extend({ extra: z.string() }) } });
const current = updated({}).lock;
const bumped = (key: string) => guardedVersions().map((g) => (g.key === key ? { ...g, version: "next" } : g));

describe("version lock", () => {
  it("matches the committed hash for each prompt and schema version", () => {
    expect(problems(VERSION_LOCK)).toEqual([]);
  });

  it("fails when a prompt changes without a version bump", () => {
    expect(problems(current, editedPrompt).map((p) => p.message)).toEqual([
      expect.stringContaining(`w9.prompt changed, but version ${w9.promptVersion} did not. Bump the prompt version in src/lib/schemas/w9.ts`),
    ]);
  });

  it("fails when a schema changes without a version bump", () => {
    expect(problems(current, editedSchema).map((p) => p.message)).toEqual([
      expect.stringContaining("w9.schema changed, but version 1 did not. Bump CONFIG.versions.schema.w9 in src/config.ts"),
    ]);
  });

  it("asks for an update after a bump and passes after it", () => {
    const guarded = bumped("w9.prompt");
    expect(problems(current, editedPrompt, guarded).map((p) => p.key)).toEqual(["w9.prompt"]);
    const next = updated(current, editedPrompt, guarded);
    expect(next.refused).toEqual([]);
    expect(next.lock["w9.prompt"]?.[w9.promptVersion]).toBe(current["w9.prompt"]?.[w9.promptVersion]);
    expect(problems(next.lock, editedPrompt, guarded)).toEqual([]);
  });

  it("refuses to save a new hash for a version that has one", () => {
    const next = updated(current, editedSchema);
    expect(next.refused.map((p) => p.key)).toEqual(["w9.schema"]);
    expect(next.lock).toEqual(current);
  });

  it("writes the committed lock file without change", async () => {
    const { readFile } = await import("node:fs/promises");
    expect(render(VERSION_LOCK)).toBe(await readFile("src/lib/versionLock.ts", "utf8"));
  });
});

describe("versions", () => {
  it("gives each doc type its own prompt version and the classify version for other", () => {
    expect(promptVersionOf("w9")).toBe(w9.promptVersion);
    expect(promptVersionOf("other")).toBe(CLASSIFY_PROMPT_VERSION);
    expect(PROMPT_VERSIONS).toBe(`classify=${CLASSIFY_PROMPT_VERSION},w9=${w9.promptVersion},lpa=${DOC_TYPE_DEFS.lpa.promptVersion}`);
  });

  it("gives a run the locked hashes of its doc type", () => {
    expect(runHashes("lpa")).toEqual({
      promptHash: contentHashes()["lpa.prompt"],
      schemaHash: contentHashes()["lpa.schema"],
    });
    expect(runHashes("other")).toEqual({});
  });
});
