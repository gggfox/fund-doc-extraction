# ADR 0003: Staging and production promotion

- Status: accepted
- Date: 2026-12-12
- Issue: #35
- Changed by: ADR 0004 (one shared Docling service)

## Context

The owner wants two release branches, `staging` and `production`. Nobody may delete them. Nobody may open a pull request into them or push to them by hand. Code goes from `main` to `staging` by CI, and from `staging` to `production` by a manual release.

`Garzafox/mail` uses Environments with no branches (its ADR 0032). `Garzafox/xuntas-xuntos` uses branches that only a promoter GitHub App can push. This repo follows Xuntas, because the owner asked for branches.

## Decision

```mermaid
flowchart LR
  PR[Pull request] -->|CI green| M[main]
  M -->|promote-staging.yml: Convex| S[staging]
  S -->|release.yml: owner approves| P[production]
  H[Push or PR merge by a person or agent] -->|ruleset 29343475| X[Rejected]
```

1. `staging` and `production` exist and start at the same commit as `main`.
2. Ruleset `protect release branches` (id 29343475, `docs/ruleset-release-branches.json`) blocks creation, update, deletion and force push of both branches. A pull request into them cannot merge, because a merge is an update.
3. The only bypass actor is the promoter GitHub App of this repo. It has `Contents: write` and no other write permission. Until the owner creates it, the ruleset has no bypass, and no identity can move the branches.
4. `.github/workflows/promote-staging.yml` runs after the `CI` workflow passes on a push to `main`. It deploys the Convex functions of the commit and then fast-forwards `staging`. A failed deploy does not move the branch.
5. `.github/workflows/release.yml` runs only by hand, from `main`. It runs in the GitHub Environment `production`, which has the owner as required reviewer. It deploys the Convex functions of the `staging` commit and then fast-forwards `production`.
6. Both workflows use one concurrency group each, with `cancel-in-progress: false`. Two deploys to one environment never run at the same time.
7. A failed or cancelled run opens, or comments on, the issue `Deploy failed: <environment>` with the label `deploy-failure`.

### Deploy steps

1. Preflight (`.github/scripts/preflight.sh`): the run fails red when an Environment value is missing, or when `CONVEX_DEPLOY_KEY` is a preview or dev key. A green run that deploys nothing hides a missing secret.
2. Convex: `npx convex deploy` with the `CONVEX_DEPLOY_KEY` of the Environment. Staging is a second deployment in the same Convex project, never a separate project.
3. Docling: the promote workflows do not deploy it. One shared service serves both Environments. See ADR 0004.
4. Branch (`.github/scripts/push-as-app.sh`): a push with a token of the promoter App. The push is not forced, so the ruleset rejects a push that is not a fast-forward.
5. Web (`.github/scripts/dokploy-web-deploy.sh`): after the branch moves, the workflow calls `application.deploy` for `DOKPLOY_WEB_APP_ID`. Dokploy builds the web app from the branch. The script waits until a new Dokploy deploy of the commit is `done`, then until `WEB_HEALTH_URL` returns 200. It refuses the shared Docling app. The Dokploy GitHub webhook did not start a deploy on a push to `staging`, so the workflow does not depend on it.

### Environment values

| Name | Kind | Staging | Production |
| --- | --- | --- | --- |
| `PROMOTER_APP_ID` | variable | yes | yes |
| `PROMOTER_APP_PRIVATE_KEY` | secret | yes | yes |
| `CONVEX_DEPLOY_KEY` | secret | staging deployment | production deployment |
| `DOKPLOY_API_KEY` | secret | yes, for the web deploy | yes, for the web deploy and `docling-image.yml` (ADR 0004) |
| `DOKPLOY_WEB_APP_ID` | variable | `fde-web-staging` | `fde-web-production` |
| `WEB_HEALTH_URL` | variable | `https://staging.fundoc.gggfox.com/healthz` | `https://fundoc.gggfox.com/healthz` |
| `DOKPLOY_APP_ID` | variable | no | the shared `docling` app (ADR 0004) |
| `DOCLING_HEALTH_URL` | variable | no | the shared `docling` host (ADR 0004) |

The owner sets them with `scripts/owner-setup-promote.sh`. Jobs that hold these secrets run only on GitHub-hosted runners.

## Alternatives

1. No branches, Environments only (mail). Rejected: the owner asked for branches that record what each environment serves.
2. Reuse `xuntas-promoter`. Rejected: it belongs to the Garzafox organization and to a client project. A leaked key of a shared App could push to both repos.
3. Dokploy builds from the branch. Rejected for Docling: the branch must move only after the health gate passes, and production must run the image that staging tested. The web app uses it for now (deploy step 5); an image by digest is a later change.

## Consequences

1. Easier: each green commit of `main` reaches staging with no manual step. The branches show what each environment serves.
2. Harder: the owner sets up the App, two Environments, two Convex keys and one shared Dokploy app once.
3. Until the owner setup is done, each promote run fails at the preflight and comments on the `deploy-failure` issue.
4. The web front end deploys after the branch moves, because Dokploy builds it from the branch. A failed web deploy leaves the branch moved and opens the `deploy-failure` issue. Start the workflow again after the fix.
5. Rollback: start `release.yml` after `staging` points at a good commit. For Docling, see ADR 0004. A rollback of `production` to an older commit needs the owner, because the ruleset blocks a force push.
6. Checks: `tests/workflows.test.ts` checks the triggers, the Environments, the order of the steps, the Docling workflow and the saved ruleset. `tests/webDeploy.test.ts` checks the web deploy script.
7. Risk: `DOKPLOY_API_KEY` is a key of a Dokploy user, so the Environment `staging` can call any Dokploy app of that user. Only `main` can use the Environment. A Dokploy user with access to the web apps only would limit this.
