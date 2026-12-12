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


describe("promote workflows", () => {
  const staging = read("promote-staging.yml");
  const release = read("release.yml");
  const ruleset: { bypass_actors: unknown[]; conditions: { ref_name: { include: string[] } }; rules: { type: string }[] } = JSON.parse(
    readFileSync("docs/ruleset-release-branches.json", "utf8"),
  );

  it("promotes to staging only after CI passes on a push to main", () => {
    expect(staging).toMatch(/workflow_run:\n\s+workflows: \[CI\]/);
    expect(staging).toMatch(/workflow_run\.conclusion == 'success'/);
    expect(staging).toMatch(/workflow_run\.head_branch == 'main'/);
  });

  it("releases to production only by hand from main", () => {
    expect(release).toMatch(/^on:\n {2}workflow_dispatch:\n/m);
    expect(release).toMatch(/if: github\.ref == 'refs\/heads\/main'/);
  });

  it.each([
    ["promote-staging.yml", staging, "staging"],
    ["release.yml", release, "production"],
  ])("%s runs in its Environment and moves its branch last, with the App", (_file, text, env) => {
    expect(text).toMatch(new RegExp(`^ {4}environment: ${env}$`, "m"));
    expect(text).toMatch(/actions\/create-github-app-token@/);
    expect(text).not.toMatch(/^\s+contents: write/m);
    expect(text.indexOf(`push-as-app.sh ${env}`)).toBeGreaterThan(text.indexOf("convex deploy"));
    expect(text).toMatch(/if: failure\(\) \|\| cancelled\(\)\n[\s\S]*deploy-alert\.sh/);
  });

  it.each([
    ["promote-staging.yml", staging],
    ["release.yml", release],
  ])("%s never builds or deploys the shared Docling service", (_file, text) => {
    expect(text).not.toMatch(/build-push-action|dokploy-deploy\.sh|health-gate\.sh|DOKPLOY_APP_ID|DOCLING_HEALTH_URL|packages: write/);
  });

  it.each([
    ["promote-staging.yml", staging, "staging"],
    ["release.yml", release, "production"],
  ])("%s deploys the web app after it moves the branch, then waits for /healthz", (_file, text, env) => {
    const push = text.indexOf(`push-as-app.sh ${env}`);
    const deploy = text.indexOf("dokploy-web-deploy.sh");
    expect(deploy).toBeGreaterThan(push);
    expect(text.indexOf("deploy-alert.sh")).toBeGreaterThan(deploy);
    expect(text).toMatch(/preflight\.sh .*DOKPLOY_API_KEY DOKPLOY_WEB_APP_ID WEB_HEALTH_URL/);
  });

  it("protects both release branches in the saved ruleset", () => {
    expect(ruleset.conditions.ref_name.include.sort()).toEqual(["refs/heads/production", "refs/heads/staging"]);
    expect(ruleset.rules.map((r) => r.type).sort()).toEqual(["creation", "deletion", "non_fast_forward", "update"]);
  });
});

describe("shared Docling service workflow", () => {
  const text = read("docling-image.yml");

  it("runs only by hand from main, with the owner approval of production", () => {
    expect(text).toMatch(/^on:\n {2}workflow_dispatch:\n/m);
    expect(text).toMatch(/if: github\.ref == 'refs\/heads\/main'/);
    expect(text).toMatch(/^ {4}environment: production$/m);
    expect(text).toMatch(/group: docling-shared\n\s+cancel-in-progress: false/);
  });

  it("deploys the image by digest, then waits for the shared service", () => {
    const pin = text.indexOf("^sha256:[0-9a-f]{64}$");
    const deploy = text.indexOf("dokploy-deploy.sh");
    const gate = text.indexOf("health-gate.sh");
    expect(pin).toBeGreaterThan(text.indexOf("build-push-action"));
    expect(deploy).toBeGreaterThan(pin);
    expect(gate).toBeGreaterThan(deploy);
    expect(text).toMatch(/EXPECTED_ENV: shared/);
    expect(text).not.toMatch(/convex deploy|push-as-app/);
  });
});
