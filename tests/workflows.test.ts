import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = ".github/workflows";
const files = readdirSync(dir).filter((f) => f.endsWith(".yml"));
const read = (f: string) => readFileSync(join(dir, f), "utf8");

describe("workflow hardening", () => {
  it("finds the workflows", () => {
    expect(files).toContain("ci.yml");
  });

  it.each(files)("%s pins each action to a full commit SHA", (file) => {
    const uses = [...read(file).matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1] ?? "");
    for (const ref of uses.filter((u) => !u.startsWith("./"))) expect(ref).toMatch(/@[0-9a-f]{40}$/);
  });

  it.each(files)("%s sets a timeout on each job", (file) => {
    const text = read(file);
    const jobs = text.slice(text.indexOf("\njobs:"));
    const names = [...jobs.matchAll(/^ {2}[\w-]+:\s*$/gm)];
    const timeouts = [...jobs.matchAll(/^ {4}timeout-minutes:/gm)];
    expect(timeouts.length).toBe(names.length);
  });

  it.each(files)("%s sets token permissions at the top level", (file) => {
    expect(read(file)).toMatch(/^permissions:/m);
  });
});

describe("convex preview workflow", () => {
  const text = read("convex-preview.yml");

  it("never runs with the pull_request_target trigger", () => {
    expect(text).not.toMatch(/pull_request_target/);
  });

  it("skips fork pull requests and a missing secret", () => {
    expect(text).toMatch(/IS_FORK/);
    expect(text).toMatch(/HAS_AGE_KEY/);
    expect(text).toMatch(/SECRETS_FILE/);
  });

  it("refuses a key that is not a preview key", () => {
    expect(text).toMatch(/preview:\*\)/);
  });

  it("creates one named preview for each pull request", () => {
    expect(text).toMatch(/--preview-create "pr-\$\{PR_NUMBER\}"/);
  });

  it("exposes the preview URL as a job output", () => {
    expect(text).toMatch(/preview-url: \$\{\{ steps\.deploy\.outputs\.preview-url \}\}/);
  });
});

