import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = resolve(import.meta.dirname, "../.github/scripts/dokploy-web-deploy.sh");
const sha = "a".repeat(40);
let dir = "";

const fakeCurl = `#!/usr/bin/env bash
args="$*"
echo "$args" >> "$FAKE_DIR/calls"
out=/dev/stdout
prev=""
for a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done
emit() { printf '%s' "$1" > "$out"; printf '%s' "$2"; }
case "$args" in
  *deployment.all*)
    case "$FAKE_ALL" in
      timeout) echo "curl: (28) Connection timed out" >&2; printf '000'; exit 28 ;;
      401) emit '{"message":"Unauthorized"}' 401; exit 0 ;;
      object) emit '{"data":[]}' 200; exit 0 ;;
    esac
    n=$(cat "$FAKE_DIR/count" 2>/dev/null || echo 0); echo $((n + 1)) > "$FAKE_DIR/count"
    old='{"deploymentId":"old","description":"Commit: ${sha}","status":"error"}'
    if [ "$n" = 0 ]; then emit "[$old]" 200; else emit "[$old,{\\"deploymentId\\":\\"new\\",\\"description\\":\\"Commit: ${sha}\\",\\"status\\":\\"$FAKE_STATUS\\"}]" 200; fi ;;
  *application.deploy*) emit '{}' 200 ;;
  *healthz*) printf '%s' "$FAKE_HEALTH" ;;
  *) exit 7 ;;
esac
`;

function run(env: Record<string, string>) {
  return spawnSync("bash", [script], {
    encoding: "utf8",
    env: {
      PATH: `${dir}:${process.env["PATH"] ?? ""}`,
      FAKE_DIR: dir,
      RUNNER_TEMP: dir,
      DOKPLOY_API_KEY: "test-key",
      DOKPLOY_WEB_APP_ID: "web-app",
      DEPLOY_SHA: sha,
      WEB_HEALTH_URL: "https://staging.example.test/healthz",
      INTERVAL_SECONDS: "0",
      TIMEOUT_SECONDS: "5",
      FAKE_STATUS: "done",
      FAKE_HEALTH: "200",
      FAKE_ALL: "",
      ...env,
    },
  });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "web-deploy-"));
  writeFileSync(join(dir, "curl"), fakeCurl);
  chmodSync(join(dir, "curl"), 0o755);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("dokploy-web-deploy.sh", () => {
  it("deploys, waits for the new deploy of the commit, then for /healthz", () => {
    const done = run({});
    expect(done.stdout).toContain("Health gate passed");
    expect(done.status).toBe(0);
    expect(readFileSync(join(dir, "calls"), "utf8")).toMatch(/application\.deploy/);
  });

  it("ignores an old failed deploy of the same commit and fails on a new failed deploy", () => {
    const done = run({ FAKE_STATUS: "error" });
    expect(done.status).toBe(1);
    expect(done.stdout).toContain("The deploy of");
  });

  it("fails when /healthz does not return 200", () => {
    const done = run({ FAKE_HEALTH: "526", TIMEOUT_SECONDS: "1" });
    expect(done.status).toBe(1);
    expect(done.stdout).toMatch(/returns 526, not 200/);
  });

  it("says that Dokploy did not answer when the connection times out", () => {
    const done = run({ FAKE_ALL: "timeout" });
    expect(done.status).toBe(1);
    expect(done.stderr).toContain("did not answer (curl exit 28)");
    expect(done.stdout).not.toContain("DOKPLOY_API_KEY");
    expect(readFileSync(join(dir, "calls"), "utf8")).not.toMatch(/application\.deploy/);
  });

  it("names the HTTP status and the key when Dokploy refuses the key", () => {
    const done = run({ FAKE_ALL: "401" });
    expect(done.status).toBe(1);
    expect(done.stderr).toContain("HTTP 401. Dokploy refused DOKPLOY_API_KEY.");
    expect(done.stderr).not.toContain("test-key");
  });

  it("fails as a bad answer, not a failed request, when deployment.all is not a list", () => {
    const done = run({ FAKE_ALL: "object" });
    expect(done.status).toBe(1);
    expect(done.stdout).toContain("did not return a list of deployments");
  });

  it("refuses the shared Docling app", () => {
    const done = run({ DOKPLOY_WEB_APP_ID: "0-Mcn2T2X25jU52ByLVCE" });
    expect(done.status).toBe(1);
    expect(done.stdout).toContain("shared Docling app");
    expect(() => readFileSync(join(dir, "calls"), "utf8")).toThrow();
  });
});
