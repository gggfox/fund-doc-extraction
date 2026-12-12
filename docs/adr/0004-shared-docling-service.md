# ADR 0004: One shared Docling service

- Status: accepted
- Date: 2026-12-12
- Issue: #133
- Changes: ADR 0003 (the Docling deploy steps)

## Context

ADR 0003 gave each Environment its own Docling app on Dokploy. Docling loads ML models, so two apps need two times the RAM on the VPS. The owner decided to keep one app for now. Other projects can use the same service later.

## Decision

```mermaid
flowchart LR
  DI[docling-image.yml, by hand, owner approves] -->|build, pin digest, deploy, health gate| D[docling, project shared-tools]
  CS[Convex staging] -->|DOCLING_URL, DOCLING_TOKEN| D
  CP[Convex production] -->|DOCLING_URL, DOCLING_TOKEN| D
  PV[Convex previews] -->|DOCLING_URL, DOCLING_TOKEN| D
```

1. One Dokploy app `docling` (applicationId `0-Mcn2T2X25jU52ByLVCE`) in the Dokploy project `shared-tools`. It has `APP_ENV=shared`.
2. Dokploy runs the image by digest: `ghcr.io/gggfox/fund-doc-extraction-docling@sha256:<digest>`.
3. Each Convex deployment has its own `DOCLING_URL` and `DOCLING_TOKEN`. All of them point at the shared service and use the same token.
4. One token, because the service reads one `DOCLING_TOKEN` (`services/docling/app/settings.py`). A token list needs a code change and a new image. #134 adds one token for each caller.
5. `promote-staging.yml` and `release.yml` deploy Convex and the web app (ADR 0003). They do not build, deploy or check Docling. `dokploy-web-deploy.sh` refuses the Docling app.
6. `.github/workflows/docling-image.yml` updates the service. The owner starts it by hand from `main`. It runs in the Environment `production`, so the owner approves it. It builds the image (or reuses `sha-<commit>`), pins the digest, deploys it and waits until `/health` reports the commit, `env: shared` and `ready: true`.
7. `DOKPLOY_APP_ID` and `DOCLING_HEALTH_URL` are in the Environment `production` only. `DOKPLOY_API_KEY` is also in `staging`, for the web deploy.

### Limits

| Limit | Value | Where |
| --- | --- | --- |
| Parses that run at the same time | 1 | `asyncio.Semaphore(1)`, `services/docling/app/main.py` |
| Requests in the queue, with the running one | 3 (`DOCLING_MAX_QUEUED`) | then HTTP 503 with `Retry-After` |
| Limit for each caller | none | #134 |

## Alternatives

1. One app for each Environment (ADR 0003). Rejected: two times the RAM for a service with little traffic.
2. A list of tokens now. Rejected for this change: it needs new service code and a new image. #134 adds it together with a limit for each caller.
3. Deploy Docling in each promote run. Rejected: staging would change the service that production uses, with no owner approval.

## Consequences

1. Easier: one app, one token and one image to look after.
2. Harder: staging and production use the same Docling image. An image update affects both at once. The owner approves each update.
3. Risk: staging or a preview can fill the queue, and production then gets 503. The pipeline retries a parse. #134 adds a limit for each caller.
4. Token rotation: set the new token in Dokploy and in each Convex deployment at the same time.
5. Rollback: start `docling-image.yml` from an older commit of `main`, or set the previous digest in Dokploy by hand.
