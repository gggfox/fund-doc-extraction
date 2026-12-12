# fund-doc-extraction: instructions for agents

## Layers

Each layer imports only the layers below it. `eslint.config.js` enforces this with `no-restricted-imports`.

| Folder | May import | Never imports |
| --- | --- | --- |
| `src/ui`, `src/routes` | `src/lib` (pure parts only) | `src/lib/llm`, `src/lib/stages/*`, `src/lib/wideEvent`, `src/lib/env` |
| `convex/**` | `src/lib`, `src/config.ts` | `src/ui`, `src/routes` |
| `src/lib` | `src/lib` | Convex, React, `src/ui` |

`tests/lintCanaries.test.ts` lints bad code and requires that each rule fires. Add a canary when you add a rule. Do not weaken a rule without a failing canary.

## Lint and type rules

1. `npm run lint` fails on any warning.
2. Do not write a non-null assertion (`!`). Narrow the value instead.
3. Do not write a nested ternary. Use an early return.
4. A function has at most 80 lines, 4 parameters and complexity 15.
5. Use `??` for a default value. Do not use `||`.
6. A `switch` on a union covers each case.
7. Do not read `process.env` in app code. Use `src/lib/env.ts`, `convex/env.ts` or `scripts/env.ts`.
8. Do not write a type cast (`as Type`). Narrow with a type guard or a Zod parser. `as const` and `satisfies` are allowed. `npm run lint` fails on a cast, also in tests.
9. Write comments only for a reason that the code cannot show. `npm run comment-ratchet` fails when a file has more comments than `tests/commentRatchet.baseline.json`. After you delete comments, run `npx tsx scripts/comment-ratchet.ts --update`. Never add an entry.

## Hooks

1. The Claude `PreToolUse` hook `.claude/hooks/guard-main.py` blocks `git commit` and `git push` on `main`, and edits while `main` is checked out. `tests/guardMainHook.test.ts` tests it.
2. The git `pre-commit` hook (`.githooks/pre-commit`) runs the lint and a `gitleaks` scan of the staged files. `npm install` turns it on.
3. An agent must not skip a hook with `--no-verify`.

## Agent work rules

1. Create a worktree only under `.claude/worktrees/<name>`.
2. Do not push to `main`. See "Merging" for the merge rule.
3. Never push to `staging` or `production`; only CI promotes. See `docs/adr/0003-staging-and-production-promotion.md`.
4. Each pull request closes one issue (`Closes #<n>`).
5. After you open a pull request, watch it. Fix each failed check. Read the `AI review` comment and each review comment after every push. Fix each finding or reply with the reason.
6. A bug-fix pull request adds a test that fails before the fix.
7. Run tests for the files you change: `nice -n 10 npx vitest run --maxWorkers=2 <file>`.
8. Other agents work in this repo at the same time. If `main` changes, rebase your branch.

## Merging

1. Open each pull request ready for review. Do not open a draft.
2. Babysit the pull request. Watch CI, fix conflicts, read the `AI review` comment and each review comment. Fix each finding or reply with the reason.
3. Merge your own pull request when all checks are green, each review finding has a fix or a reply, and the pull request has no `owner-merge` label.
4. Add the `owner-merge` label to a pull request that touches an owner path: CI workflows, rulesets, secrets, new dependencies. Never merge it. The owner merges it.
5. Use a normal merge. Never use `--admin`. Never bypass a check.
6. A red check is never "not from this pull request". Fix it, or start a babysitter agent.

## Owner paths

These files change the CI, the local tooling or the dependencies. `.github/CODEOWNERS` lists them. A pull request that changes one of them waits for the owner.
