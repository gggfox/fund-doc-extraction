import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const hook = join(root, ".claude/hooks/guard-main.py");
let repo = "";

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" });

function blocked(event: Record<string, unknown>): boolean {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: repo };
  const done = spawnSync("python3", [hook], { input: JSON.stringify(event), encoding: "utf8", env });
  expect([0, 2]).toContain(done.status);
  return done.status === 2;
}

beforeAll(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "guard-main-")));
  git(repo, "init", "-q", "-b", "main");
  git(repo, "commit", "-q", "--allow-empty", "-m", "first");
});

afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe("guard-main hook", () => {
  it("is registered for shell and edit tools", () => {
    const settings: { hooks: { PreToolUse: { matcher: string; hooks: { command: string }[] }[] } } = JSON.parse(
      readFileSync(join(root, ".claude/settings.json"), "utf8"),
    );
    const [entry] = settings.hooks.PreToolUse;
    expect(entry?.matcher).toBe("Bash|Edit|Write|MultiEdit|NotebookEdit");
    expect(entry?.hooks[0]?.command).toContain(".claude/hooks/guard-main.py");
  });

  it.each(["git commit -m x", "git push", "git push origin main", "git push origin feature:main", "git push --all origin"])("blocks %j on main", (command) => {
    expect(blocked({ tool_input: { command }, cwd: repo })).toBe(true);
  });

  it("blocks an edit while main is checked out", () => {
    expect(blocked({ tool_name: "Edit", tool_input: { file_path: join(repo, "a.txt") }, cwd: repo })).toBe(true);
  });

  it("allows a push of a feature branch and a read-only command", () => {
    git(repo, "switch", "-q", "-c", "feature");
    expect(blocked({ tool_input: { command: "git push origin feature" }, cwd: repo })).toBe(false);
    expect(blocked({ tool_input: { command: "git status" }, cwd: repo })).toBe(false);
    expect(blocked({ tool_input: { command: "git push origin feature:main" }, cwd: repo })).toBe(true);
  });

  it.each(["git push origin feature:staging", "git push origin HEAD:production", "git push origin staging"])("blocks %j to a release branch", (command) => {
    expect(blocked({ tool_input: { command }, cwd: repo })).toBe(true);
  });
});
