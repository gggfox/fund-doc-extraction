# ADR 0003: Staging and production promotion

- Status: accepted
- Date: 2026-12-12
- Issue: #35

## Context

The owner wants two release branches, `staging` and `production`. Nobody may delete them. Nobody may open a pull request into them or push to them by hand. Code goes from `main` to `staging` by CI, and from `staging` to `production` by a manual release.

`Garzafox/mail` uses Environments with no branches (its ADR 0032). `Garzafox/xuntas-xuntos` uses branches that only a promoter GitHub App can push. This repo follows Xuntas, because the owner asked for branches.

## Decision

```mermaid
flowchart LR
  PR[Pull request] -->|CI green| M[main]
  M -->|promote-staging.yml: Convex, Docling, health gate| S[staging]
  S -->|release.yml: owner approves| P[production]
  H[Push or PR merge by a person or agent] -->|ruleset 29343475| X[Rejected]
```

1. `staging` and `production` exist and start at the same commit as `main`.
2. Ruleset `protect release branches` (id 29343475, `docs/ruleset-release-branches.json`) blocks creation, update, deletion and force push of both branches. A pull request into them cannot merge, because a merge is an update.
3. The only bypass actor is the promoter GitHub App of this repo. It has `Contents: write` and no other write permission. Until the owner creates it, the ruleset has no bypass, and no identity can move the branches.
4. `.github/workflows/promote-staging.yml` runs after the `CI` workflow passes on a push to `main`. It deploys the commit, waits for the health gate and then fast-forwards `staging`. A failed deploy does not move the branch.
5. `.github/workflows/release.yml` runs only by hand, from `main`. It runs in the GitHub Environment `production`, which has the owner as required reviewer. It releases the commit of `staging` and fast-forwards `production` after the health gate.
6. Both workflows use one concurrency group each, with `cancel-in-progress: false`. Two deploys to one environment never run at the same time.
7. A failed or cancelled run opens, or comments on, the issue `Deploy failed: <environment>` with the label `deploy-failure`.

### Deploy steps

1. Preflight (`.github/scripts/preflight.sh`): the run fails red when an Environment value is missing, or when `CONVEX_DEPLOY_KEY` is a preview or dev key. A green run that deploys nothing hides a missing secret.
2. Image: staging builds `services/docling` and pushes `ghcr.io/gggfox/fund-doc-extraction-docling:sha-<commit>`. The image bakes `SOURCE_COMMIT`. Production never builds. It uses the digest that staging tested.
3. Convex: `npx convex deploy` with the `CONVEX_DEPLOY_KEY` of the Environment. Staging is a second deployment in the same Convex project, never a separate project.
4. Dokploy (`.github/scripts/dokploy-deploy.sh`): `application.update` sets the image digest, then `application.deploy` queues the deploy. Dokploy builds nothing.
5. Health gate (`.github/scripts/health-gate.sh`): it polls `DOCLING_HEALTH_URL` for up to 15 minutes. `/health` must report the commit, the environment (`APP_ENV`) and `ready: true`.
6. Branch (`.github/scripts/push-as-app.sh`): a push with a token of the promoter App. The push is not forced, so the ruleset rejects a push that is not a fast-forward.

### Environment values

| Name | Kind | Staging | Production |
| --- | --- | --- | --- |
| `PROMOTER_APP_ID` | variable | yes | yes |
| `PROMOTER_APP_PRIVATE_KEY` | secret | yes | yes |
| `CONVEX_DEPLOY_KEY` | secret | staging deployment | production deployment |
| `DOKPLOY_API_KEY` | secret | yes | yes |
| `DOKPLOY_APP_ID` | variable | `docling-staging` | `docling-production` |
| `DOCLING_HEALTH_URL` | variable | staging host | production host |

The owner sets them with `scripts/owner-setup-promote.sh`. Jobs that hold these secrets run only on GitHub-hosted runners.

## Alternatives

1. No branches, Environments only (mail). Rejected: the owner asked for branches that record what each environment serves.
2. Reuse `xuntas-promoter`. Rejected: it belongs to the Garzafox organization and to a client project. A leaked key of a shared App could push to both repos.
3. Dokploy builds from the branch. Rejected: the branch must move only after the health gate passes, and production must run the image that staging tested.

## Consequences

1. Easier: each green commit of `main` reaches staging with no manual step. The branches show what each environment serves.
2. Harder: the owner sets up the App, two Environments, two Convex keys and two Dokploy apps once.
3. Until the owner setup is done, each promote run fails at the preflight and comments on the `deploy-failure` issue.
4. The web frontend has no hosted deploy yet. When it gets one, add its deploy and its health check to both workflows.
5. Rollback: start `release.yml` after `staging` points at a good commit, or set the previous digest in Dokploy by hand. A rollback of `production` to an older commit needs the owner, because the ruleset blocks a force push.
6. Checks: `tests/workflows.test.ts` checks the triggers, the Environments, the order of the steps, the reused image and the saved ruleset.
