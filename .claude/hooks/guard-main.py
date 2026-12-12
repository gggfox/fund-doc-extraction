#!/usr/bin/env python3
import json
import os
import re
import shlex
import subprocess
import sys

PROTECTED = {"main", "master", "staging", "production"}

MESSAGE = """BLOCKED: {reason}
This repo accepts changes to `main` only through a pull request (see CLAUDE.md).
Only CI promotes `main` to `staging` and `staging` to `production`.
1. Create a branch. If other sessions use this checkout, use a worktree:
   git worktree add .claude/worktrees/<name> -b <branch> origin/main
2. Commit on that branch and push that branch.
3. Open a pull request with `gh pr create`. Do not merge it. The owner merges.
If the task seems to need a direct write to a protected branch, stop and ask the owner."""

SEPARATORS = set(";&|()")
REDIRECTS = set("<>&")
GIT_VALUE_OPTIONS = {"-c", "--git-dir", "--work-tree", "--namespace", "--config-env"}
PUSH_VALUE_OPTIONS = {"-o", "--push-option", "--repo", "--receive-pack", "--exec"}


def git(directory, *args):
    try:
        done = subprocess.run(["git", "-C", directory, *args], capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        return ""
    return done.stdout.strip() if done.returncode == 0 else ""


def repo_id(directory):
    path = git(directory, "rev-parse", "--path-format=absolute", "--git-common-dir")
    return os.path.realpath(path) if path else ""


def branch_of(directory):
    return git(directory, "symbolic-ref", "--short", "-q", "HEAD")


def strip_heredocs(command):
    kept, end = [], None
    for line in command.split("\n"):
        if end is not None:
            if line.strip() == end:
                end = None
            continue
        kept.append(line)
        start = re.search(r"(?<!<)<<(?!<)-?\s*(['\"]?)(\w+)\1", line)
        if start:
            end = start.group(2)
    return "\n".join(kept)


def segments(command):
    text = strip_heredocs(command).replace("\\\n", " ").replace("\n", " ; ")
    lexer = shlex.shlex(text, posix=True, punctuation_chars=True)
    lexer.whitespace_split = True
    current = []
    for word in lexer:
        if word and set(word) <= SEPARATORS:
            if current:
                yield current
            current = []
        else:
            current.append(word)
    if current:
        yield current


def without_redirects(words):
    kept, skip = [], False
    for word in words:
        if skip:
            skip = False
            continue
        if word and set(word) <= REDIRECTS and ("<" in word or ">" in word):
            if kept and kept[-1].isdigit():
                kept.pop()
            skip = True
            continue
        kept.append(word)
    return kept


def push_reason(args, branch):
    positional, skip = [], False
    for arg in args:
        if skip:
            skip = False
        elif arg in ("--all", "--mirror", "--branches"):
            return "`git push {}` pushes all branches, which includes `main`.".format(arg)
        elif arg in PUSH_VALUE_OPTIONS:
            skip = True
        elif not arg.startswith("-"):
            positional.append(arg)
    refspecs = positional[1:]
    if not refspecs:
        if branch in PROTECTED:
            return "`git push` with no branch name pushes the current branch, `{}`.".format(branch)
        return None
    for refspec in refspecs:
        target = refspec.lstrip("+").split(":")[-1]
        if target.startswith("refs/heads/"):
            target = target[len("refs/heads/"):]
        if target in ("HEAD", "@"):
            target = branch
        if target in PROTECTED:
            return "`git push` of `{}` writes to `{}`.".format(refspec, target)
    return None


def find_reason(command, cwd, project):
    project_repo = repo_id(project) if project else ""
    directory = cwd
    for words in segments(command):
        while words and re.match(r"^\w+=", words[0]):
            words = words[1:]
        if not words:
            continue
        if words[0] == "cd" and len(words) > 1:
            directory = os.path.normpath(os.path.join(directory, os.path.expanduser(words[1])))
            continue
        if os.path.basename(words[0]) != "git":
            continue
        words = without_redirects(words)
        git_dir, i = directory, 1
        while i < len(words) and words[i].startswith("-"):
            if words[i] == "-C" and i + 1 < len(words):
                git_dir = os.path.normpath(os.path.join(git_dir, os.path.expanduser(words[i + 1])))
                i += 2
            elif words[i] in GIT_VALUE_OPTIONS:
                i += 2
            else:
                i += 1
        if i >= len(words):
            continue
        subcommand, args = words[i], words[i + 1:]
        if subcommand not in ("commit", "push"):
            continue
        if project_repo and repo_id(git_dir) != project_repo:
            continue
        branch = branch_of(git_dir)
        if subcommand == "commit" and branch in PROTECTED:
            return "`git commit` on `{}`.".format(branch)
        if subcommand == "push":
            reason = push_reason(args, branch)
            if reason:
                return reason
    return None


EDIT_TOOLS = {"Edit", "Write", "MultiEdit", "NotebookEdit"}


def edit_reason(event, project):
    tool_input = event.get("tool_input") or {}
    path = tool_input.get("file_path") or tool_input.get("notebook_path") or ""
    if not path:
        return None
    directory = os.path.dirname(os.path.realpath(path))
    while directory and not os.path.isdir(directory):
        directory = os.path.dirname(directory)
    if not directory:
        return None
    if project and repo_id(directory) != repo_id(project):
        return None
    branch = branch_of(directory)
    if branch in PROTECTED:
        return "an edit of `{}` while `{}` is checked out.".format(path, branch)
    return None


def main():
    try:
        event = json.load(sys.stdin)
    except ValueError:
        return 0
    if event.get("tool_name") in EDIT_TOOLS:
        project = os.environ.get("CLAUDE_PROJECT_DIR") or event.get("cwd") or os.getcwd()
        reason = edit_reason(event, project)
        if reason:
            sys.stderr.write(MESSAGE.format(reason=reason) + "\n")
            return 2
        return 0
    command = (event.get("tool_input") or {}).get("command") or ""
    if "git" not in command:
        return 0
    cwd = event.get("cwd") or os.getcwd()
    project = os.environ.get("CLAUDE_PROJECT_DIR") or cwd
    try:
        reason = find_reason(command, cwd, project)
    except ValueError:
        reason = None
        if re.search(r"\bgit\b[^\n;|&]*\b(commit|push)\b", command):
            if branch_of(cwd) in PROTECTED or re.search(r"\bpush\b[^\n;|&]*\b(main|staging|production)\b", command):
                reason = "this command can write to `main`, and the hook could not read it fully."
    if reason:
        sys.stderr.write(MESSAGE.format(reason=reason) + "\n")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
