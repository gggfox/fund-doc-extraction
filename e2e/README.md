# e2e

Playwright tests. They run the real UI against a Convex backend and a stub of OpenRouter. They need no secret.

## Run on your machine

1. Run `npm run e2e:backend`. It starts a local anonymous Convex backend.
2. Run `npm run e2e`. Playwright starts the stub (`e2e/stub`) and the Vite dev server.

## Rules

1. Do not write screen text in a spec. Read it from `COPY` in `src/ui/copy.ts`. ESLint enforces this.
2. Use role and label selectors. Do not use CSS classes.
3. Use only synthetic PDFs from `e2e/fixtures.ts`. Each run makes a new PDF, so the SHA-256 dedupe does not hide a run.
4. The scan runs against the stub route `/v1/scan`. It returns `infected` for a file that holds the EICAR test string. `e2e/eicar.ts` builds the string from parts, so no scanner flags the repo. `MALWARE_SCANNER_URL` may use `http` only when `ENVIRONMENT` is `e2e`.
5. Import `test` and `expect` from `e2e/auth.ts`. Its fixture signs in a new test user before each test. Only `signIn.spec.ts` imports from `@playwright/test`, because it tests the signed-out state.
6. The test sign-in works only when `ENVIRONMENT` is `e2e` and the Convex URL is a loopback host. `tests/guard.test.ts` proves that it fails on other deployments.
7. The pipeline calls the stub through `OPENROUTER_BASE_URL`. The setting is refused when `ENVIRONMENT` is `production`.

## Target

| Variable | Meaning |
| --- | --- |
| `E2E_BASE_URL` | App address. Default `http://localhost:3107`. |
| `E2E_CONVEX_URL` | Convex URL for the app build. Set it for a preview deployment (#37). |
| `E2E_TARGET_KIND` | `local` (default) needs loopback URLs. `preview` needs `E2E_CONVEX_URL` and `E2E_PRODUCTION_URLS`. |
| `E2E_PRODUCTION_URLS` | Comma-separated production hosts. The guard in `e2e/target.ts` refuses them. |

The workflow `convex-preview.yml` (#37) exposes the job output `preview-url`. Pass it as `E2E_CONVEX_URL`. A preview deployment must also use an OpenRouter stub that it can reach. Set `OPENROUTER_BASE_URL` in that deployment.
