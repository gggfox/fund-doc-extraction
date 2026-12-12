# ADR 0002: Tenant isolation

- Status: accepted
- Date: 2026-12-11
- Issue: #97 (part 2 of #21)

## Context

One fund's documents must never reach a user of another fund. ADR 0001 added sign-in, roles and one guard module. Before this change, no row had an owner. Any member could read every job, file, result and eval run.

## Decision

1. A `tenants` table holds one row for each fund. The `slug` is unique.
2. Each user and each row of `jobs`, `pages`, `extractionRuns`, `stepRuns`, `fieldEvidence`, `evalRuns`, `evalCases`, `goldenLabels` and `modelConfig` has a `tenantId`.
3. Each of these tables has an index that starts with `tenantId`. Each list reads through such an index and keeps its limit.
4. The guard reads the tenant from the signed-in user row. No public function takes a tenant id as an argument.
5. The guard gives each handler `ctx.tenantId` and a wrapped `ctx.db`. The wrapper uses the row-level security helper of `convex-helpers`. It hides a row of another tenant from `get` and from each query. It refuses an insert, patch, replace or delete of a row of another tenant. A table without a rule is denied.
6. Internal pipeline functions use `tenantInternalQuery` and `tenantInternalMutation`. These take `tenantId` as an argument and wrap `ctx.db` in the same way. The workflow gets `tenantId` from the mutation that starts it, and each stage passes it on.
7. `jobs:register` refuses a storage id that a job already uses, in any tenant. It checks this before it deletes a file, so a caller cannot delete a file of another tenant. The SHA-256 dedupe looks only inside the caller tenant.
8. Service functions (`EVAL_INGEST_TOKEN`) write to and read from the `default` tenant.
9. A new GitHub user has no tenant. The owner adds a user to a tenant with `users:grantRole`.

## Request path

```mermaid
flowchart LR
  C[Client] --> G[Guard: session to user row]
  G --> T{user.tenantId and role?}
  T -->|no| D[Deny]
  T -->|yes| H[Handler with ctx.tenantId and wrapped ctx.db]
  H --> I[Query with index tenantId first]
  I --> R{row.tenantId equals ctx.tenantId?}
  R -->|yes| OK[Return row]
  R -->|no| X[Hide row or refuse write]
  H --> W[Workflow with tenantId]
  W --> S[Stage functions with tenantId and wrapped ctx.db]
```

## Migration plan

A Convex deploy fails when a stored row does not match the schema. Thus the change has two steps.

1. This change adds `tenantId` as an optional field. Rows without `tenantId` match no rule, so no user can read them. This fails closed.
2. After the backfill on each deployment, a later change makes `tenantId` required (#109). Only `users.tenantId` stays optional, because a new GitHub user has no tenant. The backfill then handles only `users`.
3. One release later, remove `convex/migrations.ts`.

The backfill `migrations:backfillTenants`:

1. Gets or creates the `default` tenant.
2. Reads at most `CONFIG.limits.tenantBackfillBatch` rows that have no `tenantId`, through the tenant index.
3. Sets `tenantId` on these rows. It never deletes or replaces a row, and it never changes a row that has a tenant.
4. Schedules itself again while rows remain, at most `CONFIG.limits.tenantBackfillRounds` times.

A second run finds no untagged rows and changes nothing. `migrations:backfillStatus` shows the untagged rows for each table.

## Owner steps on each deployment

1. Wait until the queue has no running job. A running workflow started before the deploy has no `tenantId` and fails. Retry it after the backfill.
2. Deploy the change.
3. Run `npx convex run migrations:backfillTenants`.
4. Run `npx convex run migrations:backfillStatus`. Repeat step 3 until `done` is `true`.
5. Run `npx convex run users:grantRole '{"login":"<github login>","role":"admin","tenant":"default"}'` for each user who must keep access. The backfill already puts existing users in `default`.

## Consequences

1. The data stays invisible between step 2 and step 3 of the owner steps.
2. Model settings are now per tenant. `modelConfig:setModel` takes a `tenantId`.
3. The global indexes `users.by_github_id`, `users.by_login` and `jobs.by_storage` stay. Sign-in and the file check need them before a tenant is known. `tests/tenancy.test.ts` lists them, so a new global index fails the test.
4. Eval scripts work only in the `default` tenant. A token for each tenant is a later change.
5. The row rule checks the stored row, not the new value. A handler must not patch `tenantId`. Only the backfill and `users:grantRole` set it.

## Rules that tests enforce

| Rule | Test |
| --- | --- |
| Each table except `tenants` has an index that starts with `tenantId`. Each other index is on a short list. | `tests/tenancy.test.ts` "tenant coverage" |
| Each `ctx.db.query` of a tenant table uses a `by_tenant*` index with `ctx.tenantId`. | `tests/tenancy.test.ts` |
| Each table has a row rule and a backfill step. | `tests/tenancy.test.ts` |
| `convex/` does not import `internalQuery` or `internalMutation` outside `users.ts`, `tenants.ts`, `migrations.ts` and `workflow.ts`. | ESLint rule and `tests/lintCanaries.test.ts` |
| Tenant A cannot read, list, change or register the jobs, pages, runs, files, labels, eval runs, model settings or users of tenant B. | `tests/tenantIsolation.test.ts` |
| A stage that carries tenant A cannot read or change a job of tenant B. | `tests/tenantIsolation.test.ts` |
| The backfill keeps every row, skips tagged rows and does nothing on a second run. | `tests/tenancy.test.ts` "tenant backfill" |
