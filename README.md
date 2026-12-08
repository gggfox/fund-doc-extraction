# fund-doc-extraction

LLM document extraction pipeline. It classifies a PDF, extracts fields with evidence, checks the evidence in code, and marks the result for human review when a check fails.

Stack: TypeScript, Convex (database, file storage, scheduled actions), Zod, React with Vite, OpenRouter for LLM calls.

## Architecture

```mermaid
flowchart LR
  UI[React UI] -->|upload PDF| ST[(Convex file storage)]
  UI -->|register| J[jobs.register]
  J -->|SHA-256 dedupe| DB[(jobs table)]
  J -->|scheduler.runAfter| A[pipeline.run action]
  A --> P[parse: text per page]
  P --> C[classify: small model]
  C -->|w9| E[extract: Zod schema, 1 retry]
  C -->|other or stub type| R
  E --> V[verify: quote on page, rules]
  V --> R{review status}
  R -->|no issues| OK[complete]
  R -->|any issue| NR[needs_review]
  OK --> DB
  NR --> DB
  A -->|error| F[bounded job retry, then failed]
  A <-->|JSON schema output| OR[OpenRouter]
```

| Module | File | Job |
| --- | --- | --- |
| ingest | `convex/jobs.ts` | Check type and size. Dedupe by SHA-256. Create job. Retry with a limit. |
| parse | `src/lib/parse.ts` | Text for each page. OCR plug-in point is marked in the file. |
| classify | `src/lib/classify.ts` | `w9`, `lpa` or `other`, with confidence. |
| extract | `src/lib/extract.ts` | Zod schema for each doc type. One retry with the validation error. |
| verify | `src/lib/verify.ts` | Fuzzy quote check on the cited page. Business rule hook. |
| review | `src/lib/review.ts` | `needs_review` when any check fails. |
| reference graph | `src/lib/refgraph.ts` | Section split, "Section X" references, defined terms. |

Each field has this shape: `{ value | null, status: found | not_found | ambiguous, evidence: { quote, page }, confidence }`.

## Run it

1. Run `npm install`.
2. Run `npm run dev:backend`. The first run asks you to log in to Convex and creates a dev deployment. It writes `.env.local`.
3. Set the key: `npx convex env set OPENROUTER_API_KEY`. Paste the key at the prompt.
4. In a second terminal, run `npm run dev`. Open the URL that Vite prints.
5. Upload a PDF. Try `fixtures/fw9.pdf`.

Models are set in `src/config.ts` (`CONFIG.models`). Change the id to swap a model.

## Checks

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Types for the app and for Convex. |
| `npm run lint` | ESLint. |
| `npm test` | Unit tests. No network. The LLM client is mocked. |
| `npm run eval` | Golden set with recorded LLM output. Prints accuracy for each field. |
| `npm run eval -- --live` | Same golden set with the real model. Needs `OPENROUTER_API_KEY` in your shell. Costs money. |

Fixtures: `fixtures/fw9.pdf` is the blank IRS Form W-9 (US government work, public domain). `fixtures/eval/w9-filled.json` is a synthetic filled form with fictional data.

## CI and Convex preview deployments

CI (`.github/workflows/ci.yml`) runs typecheck, lint, tests, eval and build. It needs no secrets.

To get a Convex preview deployment for each pull request, the repo owner does these steps.

1. Open the Convex dashboard. Go to the project, then Settings, then Deploy Keys.
2. Create a **Preview Deploy Key**.
3. In GitHub, open Settings, Secrets and variables, Actions. Add the secret `CONVEX_DEPLOY_KEY` with that key.
4. Add a job to the workflow that runs `npx convex deploy --cmd 'npm run build'` with `CONVEX_DEPLOY_KEY` in `env`. With a preview key, Convex creates one preview deployment for each branch.
5. In the dashboard, set `OPENROUTER_API_KEY` as a default environment variable for preview deployments.

The repo is public, so do not run the deploy job for pull requests from forks.

## Design decisions and trade-offs

- **Evidence for every field.** The model must quote the text and give the page. Code then checks the quote. This catches invented values. A wrong value with a real quote still passes, so rules and review remain needed.
- **Fuzzy quote match.** Text is normalized (case, whitespace, quotes). Then a bigram similarity over sliding windows tolerates small PDF text differences. Limits for quote length and window count keep the cost bounded.
- **Review, not retry loops.** The extractor retries once with the validation error. After that, a failed check sends the result to a person.
- **Convex actions run at most once.** Convex does not retry actions by itself. The job table keeps `attempts`. `jobs.fail` schedules the next try with backoff, up to `jobMaxAttempts`.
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
3. Finish the LPA extractor with the reference graph and chunking for long documents.
4. Add human review actions in the UI (accept, edit, reject) and store the audit trail.
5. Grow the golden set. Record real model output and track accuracy for each model.
6. Add cost and latency counters for each job.
7. Add authentication and per-user access to jobs.
