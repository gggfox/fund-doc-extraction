# fund-doc-extraction

LLM document extraction pipeline. It classifies a PDF, extracts fields with evidence, checks the evidence in code, and marks the result for human review when a check fails.

Stack: TypeScript, Convex (database, file storage, workflow component), Zod, TanStack Start and TanStack Router with plain CSS, OpenRouter for LLM calls.

## Architecture

The pipeline is a durable Convex workflow (`@convex-dev/workflow`). Each stage is one step with its own retry limit. The workflow saves the result of each step. After a crash, it continues at the next step.

```mermaid
flowchart LR
  UI[TanStack Start UI] -->|upload PDF| ST[(Convex file storage)]
  UI -->|register| J[jobs.register]
  J -->|SHA-256 dedupe| DB[(jobs table)]
  J -->|workflow.start| W{{processDocument workflow}}
  W --> S1[1 ingest: validate file]
  S1 --> S2[2 parse: text per page]
  S2 --> S3[3 classify: small model]
  S3 -->|w9| S4[4 evidence: whole document]
  S3 -->|other, stub type, budget| S7
  S4 --> S5[5 extract: Zod, 1 retry, numbers normalized]
  S5 --> S6[6 verify: quote, rules, number vs quote]
  S6 --> S7[7 review: needs_review or complete]
  S7 --> S8[8 store: immutable run and field evidence]
  S8 --> S9[9 evaluate: score against human corrections]
  S5 <-->|JSON schema output| OR[OpenRouter]
  S3 <--> OR
  S8 --> DB
  W -->|retries used up| F[onDone: job failed]
  S7 -.->|human fix| C[review.correct: saves eval case]
  C -.-> S9
  G[npm run eval: golden set, CI gate] -.-> S9
```

| Stage | Where | Job | Retry limit |
| --- | --- | --- | --- |
| 1 ingest | `convex/stages.ts` | Check type and size. `jobs.register` dedupes by SHA-256 before the workflow starts. | none (mutation) |
| 2 parse | `src/lib/parse.ts`, `src/lib/docling.ts` | Text for each page. When `DOCLING_URL` is set, the step calls the Docling service (`services/docling`) for layout, tables and OCR. Otherwise it reads the text layer. A page with no text layer is a scanned page. The service reads it with OCR. The step stores the OCR confidence of each page in the `pages` table. A scanned page below `thresholds.minOcrConfidence` in `src/config.ts` gets an issue, so the document goes to `needs_review`. | 2 |
| 3 classify | `src/lib/classify.ts` | `w9`, `lpa` or `other`, with confidence. | 3 |
| 4 evidence | `src/lib/stages/evidence.ts` | Whole document in the context. Stub hook for section chunks, hybrid search and rerank. Adds referenced sections from the reference graph. | 2 |
| 5 extract | `src/lib/extract.ts` | Zod schema. `null` with `found`, `not_found` or `ambiguous`. One retry with the validation error. Numbers are normalized in code. | 3 |
| 6 verify | `src/lib/verify.ts` | Quote on its page. Business rules. A number that is not in its quote goes to review. | 2 |
| 7 review | `convex/stages.ts`, `convex/review.ts` | `needs_review` status. `review.correct` saves a human fix and an eval case. | none (mutation) |
| 8 store | `convex/stages.ts` | Immutable `extractionRuns` row with `prompt_version` and `schema_version`. Rows in `fieldEvidence`. `parentDocumentId` links a side letter to an LPA. | none (mutation) |
| 9 evaluate | `convex/stages.ts`, `scripts/eval.ts` | Online: score the run against human corrections for the same file. Offline: golden set with per-field precision and recall. CI gate. | none (mutation) |

Stubs are marked with `TODO` in the code: `retrieveSections` in `evidence.ts` and the LPA extractor.

Each field has this shape: `{ value | null, status: found | not_found | ambiguous, evidence: { quote, page }, confidence }`.

## Document status

The Convex workflow runs the durable steps. An XState statechart owns the document status. The machine is in `src/lib/docStatus.ts`. It is pure: no actors, no IO.

```mermaid
stateDiagram-v2
  [*] --> uploaded
  uploaded --> parsing: INGESTED
  parsing --> classifying: PARSED
  classifying --> extracting: CLASSIFIED
  extracting --> verifying: EXTRACTED
  classifying --> needs_review: REVIEWED (issues)
  extracting --> needs_review: REVIEWED (issues)
  verifying --> needs_review: REVIEWED (issues)
  verifying --> approved: REVIEWED (no issues)
  needs_review --> needs_review: CORRECTED (issues remain)
  needs_review --> approved: CORRECTED (no issues) or APPROVE
  needs_review --> rejected: REJECT
  uploaded --> failed: FAIL
  parsing --> failed: FAIL
  classifying --> failed: FAIL
  extracting --> failed: FAIL
  verifying --> failed: FAIL
  failed --> uploaded: RETRY
  needs_review --> uploaded: RERUN
  approved --> uploaded: RERUN
  rejected --> uploaded: RERUN
```

Rules:

1. Every status change goes through `sendDocEvent` in `convex/docStatus.ts`. It reads the stored status, calls `getNextSnapshot` and writes the new status.
2. An event that the current status does not accept throws `InvalidTransitionError`. The mutation fails and nothing is written.
3. The workflow steps send the events. No mutation writes `status` by itself.
4. A re-run starts a new workflow and inserts a new `extractionRuns` row. Old runs stay unchanged.
5. `markFailed` sets `failed` only from a running status. If the job is already in review, it only stores the error.

Why XState and Convex workflow together:

- **Explicit.** The allowed changes are in one table of states and events. No function has to know which function ran before it.
- **Testable.** `tests/docStatus.test.ts` checks every transition, every invalid transition and the list of states. It needs no network and no Convex.
- **Visualizable.** The diagram above comes from the machine. The same machine opens in the Stately editor.
- **Durable steps stay in Convex.** The workflow component saves each step result and retries actions. XState does not replace it. The machine only decides the status.

Not modeled: a per-field review state. Field status stays in `fieldEvidence`.

## Run it

1. Run `npm install`.
2. Run `npm run dev:backend`. The first run asks you to log in to Convex and creates a dev deployment. It writes `.env.local`.
3. Set the key: `npx convex env set OPENROUTER_API_KEY`. Paste the key at the prompt.
4. Set up sign-in. See [Sign-in and roles](#sign-in-and-roles).
5. In a second terminal, run `npm run dev`. Open the URL that Vite prints.
6. Upload a PDF. Try `fixtures/fw9.pdf`.
7. To build the static app, run `npm run build`. The output is in `dist/client`.

## Sign-in and roles

Users sign in with GitHub through Convex Auth. [ADR 0001](docs/adr/0001-authentication-with-convex-auth.md) records the choice.

| Role | Can do |
| --- | --- |
| no role | Sign in. See "Waiting for access". Read no data. |
| `member` | Use the app: upload, review, evals, settings (read). |
| `admin` | Everything a member can do. Give roles to other users. |

Every public Convex function uses a builder from `convex/lib/guard.ts`. `tests/guard.test.ts` fails when a public function does not. ESLint blocks a direct import of `query`, `mutation` or `action` from `_generated/server` in `convex/`.

Set up a deployment:

1. Create a GitHub OAuth app. Set the callback URL to `<CONVEX_SITE_URL>/oauth/github/callback`. The site URL ends in `.convex.site`.
2. Run `npx convex env set AUTH_GITHUB_CLIENT_ID` and paste the client ID.
3. Run `npx convex env set AUTH_GITHUB_CLIENT_SECRET` and paste the client secret.
4. Run `npx convex env set SITE_URL <app origin>`, for example `http://localhost:5173`. Sign-in returns only to this origin.
5. Run `npx convex run migrations:backfillTenants`. It creates the `default` tenant.
6. Sign in once in the app. Then give yourself the admin role in that tenant: `npx convex run users:grantRole '{"login":"<github login>","role":"admin","tenant":"default"}'`.

Each user, document and result belongs to one tenant (one fund). See `docs/adr/0002-tenant-isolation.md`. A new GitHub user has no tenant and no role. Only `users:grantRole` puts a GitHub user in a tenant. The e2e test user joins the `default` tenant. An admin can change roles only inside their own tenant. To add a fund, run `npx convex run tenants:create '{"slug":"<slug>","name":"<name>"}'`.

A deploy fails when the two `AUTH_GITHUB_*` variables are not set. For Convex preview deployments, set them in the project default environment variables for previews.

The e2e tests sign in as a test user. That sign-in works only when `ENVIRONMENT` is `e2e` and the deployment URL is a loopback host.

## UI

The UI is a TanStack Start app in SPA mode. It uses the Convex React client for all data and actions. It has no server functions. The styles are plain CSS with custom properties in `src/ui/styles/app.css`. The theme follows `prefers-color-scheme`.

| Route | Screen |
| --- | --- |
| `/` | Documents: upload a PDF, status, type, created time. |
| `/documents/$id` | Document detail: fields, evidence quote, and the source PDF. A field goes to its evidence and highlights it. |
| `/review` | Review queue: approve a value or save a correction (`review.correct`) next to the source PDF. |
| `/runs` | Immutable runs with `prompt_version` and `schema_version`. |
| `/settings` | The model and context limit of each step. Read only. |

The document viewer (`src/ui/viewer`) uses pdf.js. It gets the file from the Convex HTTP action `/documents/source` with the user's token. The action checks the tenant and the malware scan state for each request, and no storage URL goes to the browser. `vite.pdfjs.ts` serves the pdf.js worker, fonts and character maps from the app's own origin.

![Document detail](docs/screenshots/document-detail.jpg)

The defaults are in `src/config.ts` (`CONFIG.models`). The steps are classify, extract and verify. The `modelConfig` table overrides a default without a release. An admin changes a model on the `/settings` page. The page shows a confirm step, and each change writes one row to the `modelConfigLog` table. A member reads the page only. Each tenant has its own models. To change a model, run `npx convex run tenants:list` to find the tenant id. Then run `npx convex run modelConfig:setModel '{"tenantId":"<tenant id>","step":"extract","model":"vendor/model"}'`. The command checks the id against the OpenRouter model list.

## Sample documents

The repo does not include SEC documents, because their copyright status is not clear. A script downloads them from the public URLs in `fixtures/samples.manifest.json`.

1. Run `npm install`.
2. Run `npm run fetch-samples`.
3. Find the files in `fixtures/local/`. Git ignores this folder.

The script sends one request at a time, with a 1 second delay. It sends a generic `User-Agent` header, as the SEC asks. Set your own contact address in `USER_AGENT` in `scripts/fetch-samples.ts` if you run it often.

| Limit | Value |
| --- | --- |
| Files | 10 at most |
| File size | 15 MB at most |
| Request timeout | 30 seconds |
| Chrome timeout | 120 seconds |

If Chrome is installed, the script converts each HTML file to PDF. Set `CHROME_PATH` to use a different browser. Without Chrome, the script keeps the HTML file. The script skips a file that already exists.

Some long LPAs print to more than the `maxPages` limit (100). The `parse` step rejects them. Use them to test that failure.

## Limits

Every limit is in `src/config.ts`.

| Limit | Value | Effect |
| --- | --- | --- |
| `maxFileBytes` | 20 MB | `register` rejects the file. |
| `maxPages` | 100 | `parse` fails the step. |
| `maxTokensPerDoc` | 200,000 | The next LLM stage stops. The job goes to `needs_review` with `budget_exceeded`. |
| `maxCostUsdPerDoc` | 1 USD | Same as above. |
| `workflowParallelism` | 5 | Workpool runs at most 5 steps at the same time. |
| `retries.*` | 2 or 3 attempts | Exponential backoff for each action step. |
| `extractValidationRetries` | 1 | One retry with the validation error. |
| `maxEvidenceRows`, `maxEvalCasesPerDoc` | 500, 200 | Bound the rows that one document writes. |

## Wide events and PostHog

The pipeline writes one structured event for each step and one for each document run. The code is in `src/lib/wideEvent.ts`.

| Event | When | Main fields |
| --- | --- | --- |
| `pipeline_step` | One for each attempt of each step | `step`, `job.id`, `doc.type`, `llm.model`, `llm.prompt_tokens`, `llm.completion_tokens`, `llm.cached_tokens`, `llm.cost_usd`, `validation_retries`, `validation.issue_codes`, `duration_ms`, `outcome`, `error.*` |
| `document_run` | One when the workflow ends (store or failure) | `job.id`, `doc.type`, `status`, `models`, `prompt_version`, `schema_version`, total tokens and cost, `validation.issue_count`, `duration_ms`, `outcome` |

Rules:

1. Events never hold file names, document text, quotes or field values. They hold identifiers, counts and codes.
2. `error.message` has at most 500 characters.
3. Action steps send the event from the action. Mutation steps schedule `events:emit`. A mutation that throws also drops its own event. The `document_run` event for a failed workflow still comes from `onDone`.
4. With `POSTHOG_API_KEY` set, the event goes to `POSTHOG_HOST/capture/`. Without the key, the event goes to the Convex log as one JSON line. The code never prints a key.
5. A failed send logs a status code and never stops a step.

Owner steps to turn on PostHog:

1. Create a PostHog project in the PostHog web app. Copy the project API key.
2. Run `npx convex env set POSTHOG_API_KEY` and paste the key at the prompt.
3. For an EU project, run `npx convex env set POSTHOG_HOST https://eu.i.posthog.com`. The default is `https://us.i.posthog.com`.
4. Optional: run `npx convex env set ENVIRONMENT production` and `npx convex env set COMMIT_HASH <sha>`.

## Standards

The repo follows a subset of the standards table of the owner. The list below shows what applies to a small public repo.

| Standard | Status | Evidence |
| --- | --- | --- |
| Lint with zero warnings, type-aware | partial | `eslint.config.js`, `--max-warnings 0`, floating promises are errors. `no-non-null-assertion` and a cast ban are off. |
| Strict TypeScript flags | done | `tsconfig.json` and `convex/tsconfig.json` set `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noPropertyAccessFromIndexSignature`. |
| Complexity and size limits | partial | `complexity` 16 and `max-params` 5. The target is 10 and 4. |
| Typed env config | done | `src/lib/env.ts` parses env with Zod. |
| Layer boundaries by lint | done | `src/lib` cannot import Convex, React or the UI. The UI cannot import server modules. |
| Lint rules proven by canary tests | done | `tests/lintCanaries.test.ts`. |
| Coverage floors | done | `vitest.config.ts` thresholds, `npm run test:coverage` in CI. |
| Dependency audit and Dependabot | done | CI job `audit`, `.github/dependabot.yml`. No CODEOWNERS by design: one owner. |
| Workflow hardening | done | Actions pinned to SHAs, job timeouts, read-only token, no stored credentials. |
| PR template | partial | `.github/pull_request_template.md`. No evidence gate. |
| Bug issue type | partial | `.github/ISSUE_TEMPLATE/bug.yml` sets the type `Bug`. |
| Wide events | done | `src/lib/wideEvent.ts`, tests in `tests/wideEvent.test.ts`. |
| PostHog | partial | Server-side events only. No browser SDK, no flags. |

Skipped, with the reason:

| Standard | Reason |
| --- | --- |
| Security headers and CSP | The repo has no server. Vite builds static files. Add the headers where the files are hosted. |
| Main protection ruleset | The owner sets it in GitHub. |
| Secret scan, AI review, PR evidence gate | Not set up yet. They need a workflow decision from the owner. |
| Authorization test, table owner map | No authentication yet. Many functions write to the `jobs` table. |
| Date ban, branded types, comment ratchet, cast ban | Not done. They need a larger change. |
| Rollback runbook, flags, error tracking | Not done. The Docling health gate is in `docling-image.yml` (ADR 0004). |
| Accessibility gate, i18n, privacy, design files, performance budget | Not a product app yet. |

## Checks

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Types for the app and for Convex. |
| `npm run lint` | ESLint. |
| `npm test` | Unit tests. No network. The LLM client is mocked. |
| `npm run test:coverage` | Unit tests with coverage floors. CI runs this. |
| `npm run audit` | `npm audit` for high severity issues. |
| `npm run eval` | Golden set with recorded LLM output. Prints precision and recall for each field. Lists the scanned samples (`fixtures/eval/scanned/`, image-only PDFs rasterized from `fixtures/fw9.pdf`) with their OCR confidence. The recorded OCR text and confidence are fixed values in the case file, so CI needs no OCR engine. Exits with an error when precision is below 100% or recall is below 80%. |
| `npm run eval -- --live` | Same golden set with the real model. Needs `OPENROUTER_API_KEY` in your shell. Costs money. |
| `npm run eval -- --update-baseline` | Writes `fixtures/baseline/ci.json` from the recorded run. CI fails when the precision of a field drops below this file. |
| `npm run eval:local -- --extract-model=vendor/model` | Runs the eval with other models. `--classify-model` and `--extract-model` need `--live` or `--local`. The script checks each id against the OpenRouter model list. The run stores its models, and the Evals page compares the model sets. |
| `npm run eval:local` | Layer 2. Scores the real SEC sample LPAs in `fixtures/local` (see `npm run fetch-samples`) against the draft labels in `fixtures/labels`. Needs `OPENROUTER_API_KEY`. Costs money. Labels with `verified: false` do not gate. |

The eval stores a run in the Convex table `evalRuns` when `CONVEX_URL` and `EVAL_INGEST_TOKEN` are set in your shell. The Evals page reads the queries in `convex/evals.ts`. Each run has the git SHA, the prompt and schema versions, per-field precision, recall and accuracy, cost and latency for each document, and the differences from the previous run.

Layer 1 (CI): `fixtures/eval/*.json` with recorded model output. `synthetic-lpa.md` is a fictional 12-page LPA with a fee schedule in prose, a step-down, carry, a hurdle defined in another section, a side letter and a most favored nation clause. Layer 2 (local): `fixtures/labels/*.json`, draft labels for the real sample documents. The owner must check every label and set `verified` to `true`.

Fixtures: `fixtures/fw9.pdf` is the blank IRS Form W-9 (US government work, public domain). `fixtures/eval/w9-filled.json` is a synthetic filled form with fictional data.

## CI and Convex preview deployments

CI (`.github/workflows/ci.yml`) runs typecheck, lint, tests, eval and build. It needs no secrets.

The workflow `.github/workflows/convex-preview.yml` deploys one Convex preview deployment for each pull request that changes `convex/` or `src/`. The preview is named `pr-<number>`. A new push recreates it. Convex expires old previews by itself.

| Item | Rule |
| --- | --- |
| Secret | `secrets/preview.enc.yaml` holds the Convex **preview** deploy key, encrypted with SOPS and age. Same pattern as Xuntas. |
| Decrypt key | One GitHub Actions secret, `SOPS_AGE_KEY` (the age private key). |
| Missing secret | When `SOPS_AGE_KEY` or the file is missing, the job ends green with a notice. Nothing is deployed. |
| Fork pull request | The job ends green with a notice. Forks get no secrets. |
| Wrong key | The job fails when the decrypted key does not start with `preview:`. It never touches production. |
| Comment | The job writes one pull request comment with the URL and edits it on each push. |
| Job outputs | `preview-url` (the preview URL) and `deployed` (`true` or `false`). |
| Seed data | None. The schema has no settings table. The e2e tests (#36) upload their own fixture. |

The e2e job reads the URL like this: `needs: preview`, then `E2E_CONVEX_URL: ${{ needs.preview.outputs.preview-url }}`. Run it only when `needs.preview.outputs.deployed == 'true'`.

The repo is public. Only encrypted values are committed. The age private key stays in one GitHub secret and in no file.

Owner steps (once):

1. Open the Convex dashboard. Go to the project, then Settings, then Deploy Keys. Create a **Preview Deploy Key**.
2. Run `cd /Users/gerardogalan/Code/fund-doc-extraction && ./scripts/setup-preview-secret.sh`. Paste the key at the hidden prompt. The script prints only the length and a prefix. It writes `.sops.yaml` and `secrets/preview.enc.yaml`, and sets the GitHub secret `SOPS_AGE_KEY`.
3. Commit and push the two files with the command the script prints.
4. In the Convex dashboard, open Settings, then Environment Variables. Set `DOCLING_URL`, `DOCLING_TOKEN` and `OPENROUTER_API_KEY` as **default variables for preview deployments**. A new preview copies them. The workflow does not pass them.

LLM cost plan: the `OPENROUTER_API_KEY` for previews must be a separate OpenRouter key with a hard credit limit (for example 5 USD). When the limit is gone, calls fail and the job shows `failed`. The e2e tests (#36) should use recorded output where they can. A recorded mode in the backend is not part of this change.

## Staging and production

`staging` and `production` are release branches. Only CI moves them. See [ADR 0003](docs/adr/0003-staging-and-production-promotion.md).

| Step | Workflow | Trigger |
| --- | --- | --- |
| `main` to `staging` | `.github/workflows/promote-staging.yml` | CI passes on a push to `main` |
| `staging` to `production` | `.github/workflows/release.yml` | Run by hand from `main`, approved by the owner |

Each run deploys the Convex functions and then fast-forwards the branch. The workflows do not deploy Docling. A failed run opens a `deploy-failure` issue. Ruleset 29343475 (`docs/ruleset-release-branches.json`) blocks every other push, a pull request merge and a deletion.

### Web front end

Dokploy builds the web front end from the `Dockerfile` in the repo root. The image holds nginx and the static files of `npm run build`. Dokploy project: `fund-doc-extraction`.

| Environment | URL | Dokploy app | Branch | Convex deployment |
| --- | --- | --- | --- | --- |
| staging | <https://staging.fundoc.gggfox.com> | `fde-web-staging` | `staging` | `fine-hound-846` |
| production | <https://fundoc.gggfox.com> | `fde-web-production` | `production` | `clean-mule-21` |

Each Dokploy app has auto deploy on. A push of the promoter App to `staging` or `production` starts a build. The build argument `VITE_CONVEX_URL` is the public URL of the Convex deployment. It is not a secret. The Convex variable `SITE_URL` is the origin of the same environment.

Staging, production and previews use one shared Docling service in the Dokploy project `shared-tools` ([ADR 0004](docs/adr/0004-shared-docling-service.md)). To update its image, start `.github/workflows/docling-image.yml` by hand from `main` and approve it. The workflow deploys the image by digest and waits for `/health`.

Owner setup: run `bash scripts/owner-setup-promote.sh` from a worktree of `origin/main`. The wizard reads the live state from `gh` and the Convex CLI and skips each stage that is already done. It creates the Convex deploy keys itself and copies the shared Convex values from production to staging. Add `--from <stage>` to start at a stage. `--help` lists the stages.

## Design decisions and trade-offs

- **Evidence for every field.** The model must quote the text and give the page. Code then checks the quote. This catches invented values. A wrong value with a real quote still passes, so rules and review remain needed.
- **Fuzzy quote match.** Text is normalized (case, whitespace, quotes). Then a bigram similarity over sliding windows tolerates small PDF text differences. Limits for quote length and window count keep the cost bounded.
- **Review, not retry loops.** The extractor retries once with the validation error. After that, a failed check sends the result to a person.
- **Convex workflow component.** Convex does not retry actions by itself. The workflow component saves each step result and retries each action step with a limit. It needs no extra infrastructure. It runs in the same deployment as the data. Temporal is better for very long jobs at large scale. BullMQ needs Redis. Inngest and Trigger.dev need a second service and a second place for logs. Convex workflow has fewer features, but it fits this size.
- **Pages in the database.** Steps pass `jobId`, not page text. The workflow journal stays small.
- **Immutable runs.** Each run writes a new `extractionRuns` row with `prompt_version` and `schema_version`. A human correction changes the job view and adds an eval case. It does not change the run.
- **Version guards.** Each doc type has its own prompt version next to its instructions in `src/lib/schemas/`. `src/lib/versionLock.ts` keeps a SHA-256 hash of each prompt and JSON schema for each version. `tests/versionLock.test.ts` fails when a prompt or schema changes and its version does not. After a bump, run `npx tsx scripts/version-lock.ts --update`. The script does not change the hash of a saved version. Each run stores `promptHash` and `schemaHash`. The compare view shows both.
- **Budget stops are review, not errors.** A token or cost limit returns an issue. The job goes to a person and the step does not retry.
- **SHA-256 dedupe.** Convex computes the hash of each stored file. The same file does not run twice.
- **Pure core in `src/lib`.** The pipeline takes pages and an `LlmClient`. Tests and the eval use a recorded client. No test uses the network.
- **Structured outputs.** Requests use `response_format: json_schema` with `strict: true`. `provider.require_parameters` makes OpenRouter pick only providers that support it. Zod still validates the output.
- **Limits are in one place.** `src/config.ts` holds every limit: file size, pages, prompt size, timeouts, retries, list size.
- **Models.** Classification uses a small model. Extraction uses a larger one. `typesafe/jev-router` is an option to try for classification. It reports `structured_outputs` support on OpenRouter. It is not the default. Check it with `npm run eval -- --live` first.
- **Text layer only.** `unpdf` reads the PDF text layer. Filled form fields and scanned pages need more. See the next section.

## Reference graph for long legal documents

`src/lib/refgraph.ts` splits a document by section numbers. It finds "Section X" references and defined terms (`"Term" means ...`). Use `contextForQuote(graph, quote)` to get the section that holds a field and the sections it references. Pass that text to the extractor. A fee clause often depends on a defined term in another section.

The LPA schema in `src/lib/schemas/lpa.ts` is a stub: management fee schedule (rate, basis, period, step-down), carry and hurdle. Public LPA examples are on SEC EDGAR as exhibits to Form 10 and similar filings. Search EDGAR full-text for "limited partnership agreement". Do not commit client documents.

## What is next

1. Read form field values and annotations in the parser.
2. Add an OCR or layout parser for scanned pages (plug-in point in `parse.ts`).
3. Finish the LPA extractor and the section retrieval stub in `evidence.ts` with the reference graph and chunking for long documents.
4. Store an audit trail for human review actions. The UI can already approve and correct.
5. Grow the golden set. Record real model output and track accuracy for each model.
6. Remove `convex/migrations.ts` one release after `tenantId` became required (step 3 of ADR 0002).

## Docling parse service

`services/docling` is a FastAPI service that wraps Docling. `POST /parse` takes a PDF and returns per-page text, reading order, headings with section numbers, tables (cells and Markdown) and bounding boxes. `GET /health` needs no token.

1. Set `DOCLING_TOKEN` (at least 16 characters) in the service environment.
2. Build the image: `docker build -t docling-service services/docling`.
3. Set `DOCLING_URL` and `DOCLING_TOKEN` in the Convex environment with `npx convex env set`.

Limits (environment variables): `DOCLING_MAX_FILE_BYTES` (50 MB), `DOCLING_MAX_PAGES` (150), `DOCLING_TIMEOUT_S` (540), `DOCLING_MAX_QUEUED` (3, including the running parse), `DOCLING_OCR` (true: OCR runs only when a page has no text layer), `DOCLING_MAX_OCR_PAGES` (50, scanned pages for each file; more gives HTTP 413). The service runs one worker and one parse at a time. Extra requests wait in the queue. Beyond the queue limit the service returns 503 with `Retry-After`.

## Malware scan

Each upload is scanned before parsing. The pipeline sends the bytes to the shared scanner on Dokploy (`https://scan.gggfox.com`, project `shared-tools`). The scanner runs ClamAV. This repo adds no scanner of its own.

1. Ask the owner to make a key for this project with `scripts/new-key.sh` in `Garzafox/shared-tools` and to add its hash to `SCANNER_KEYS`.
2. Set `MALWARE_SCANNER_API_KEY` in the Convex environment with `npx convex env set`.
3. Optional: set `MALWARE_SCANNER_URL` to use another scanner host.

A file with malware or a type outside the allow-list (PDF, PNG, JPEG) gets the status `quarantined`. The reason shows in the document page. A scanner outage gives `scan_hold` and a retry with backoff (5 attempts), then `quarantined`. `MALWARE_SCAN=off` skips the scan outside production only.

## Golden labels

1. Run `npm run import-labels` once. It loads the draft files from `fixtures/labels` into Convex as `verified: false`. It needs `CONVEX_URL` and `EVAL_INGEST_TOKEN`.
2. Open the review screen. Check a field against the highlighted page. Select "Add to golden set". Verify the label in the list.
3. Run `npm run eval:local`. It reads verified labels from Convex. It uses the file labels when Convex has none.
4. Run `npm run export-labels` to write verified labels to `fixtures/labels`. CI then runs without Convex.
