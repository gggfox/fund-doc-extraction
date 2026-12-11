# ADR 0001: Authentication with Convex Auth

- Status: accepted
- Date: 2026-12-11
- Issue: #96 (part 1 of #21)

## Context

The app holds fund documents. Before this change, every Convex query and mutation was open to any client. Issue #21 asks for sign-in, roles and tenant isolation. Issue #78 needs an admin role.

We compared two libraries that run inside Convex:

| Criterion | Convex Auth 2.x (`@convex-dev/auth`) | Better Auth with `@convex-dev/better-auth` |
| --- | --- | --- |
| Where users live | The app `users` table. We add `role` (and later `tenantId`) as plain fields. | Tables inside the Better Auth component. A role or tenant needs a second table or a plugin. |
| Signing keys | The deployment key signs tokens (`ctx.auth.signJwt`). No key to create. | `BETTER_AUTH_SECRET` and a site URL on each deployment. |
| Vite single-page app | `ConvexAuthProvider` only. | Needs the cross-domain plugin and CORS routes. |
| Tests | `convex-test` helpers ship with the package (`@convex-dev/auth/test`). | Needs a Better Auth test setup. |
| Maturity | 2.0 shipped 2026-11-12. The 0.0.x line had three security advisories, fixed in 0.0.100. | Older and larger. More plugins (organizations, admin). |

## Decision

1. Use Convex Auth 2.x with the GitHub sign-in method.
2. Keep the role in the `users` table: `admin`, `member`, or no role.
3. A new GitHub user has no role. The user can sign in but cannot read data. An admin grants a role.
4. One guard module, `convex/lib/guard.ts`, builds every public function: `memberQuery`, `memberMutation`, `adminQuery`, `adminMutation`, `signedInQuery`, `serviceQuery`, `serviceMutation`, `openQuery`.
5. `serviceQuery` and `serviceMutation` check `EVAL_INGEST_TOKEN`. Only scripts use them.
6. The e2e tests sign in with the username and password method. The `createUser` and `onSignIn` callbacks refuse unless `ENVIRONMENT` is `e2e` and `CONVEX_CLOUD_URL` is a loopback host. The guard also refuses a test user in all other deployments.

## Consequences

1. Each deployment needs `AUTH_GITHUB_CLIENT_ID` and `AUTH_GITHUB_CLIENT_SECRET`. A deploy fails without them, because `convex.config.ts` declares them as required.
2. A Convex preview deployment needs the same two variables in the project default environment variables for previews.
3. The e2e test sign-in cannot run on a hosted preview, because its host is not loopback. E2E against a preview needs a different sign-in path.
4. Better Auth organizations could model tenants. We do not need that: #97 adds `tenantId` to `users` and to each table.
5. If Convex Auth 2.x changes its method API, only `convex/auth.ts`, `convex/users.ts` and `src/ui/AuthGate.tsx` change.

## Rules that tests enforce

| Rule | Test |
| --- | --- |
| Each public Convex function uses a guard builder. | `tests/guard.test.ts` "guard coverage" |
| `convex/**` does not import `query`, `mutation` or `action` from `_generated/server`. | ESLint rule and `tests/lintCanaries.test.ts` |
| No identity, no session or no role gets no data. A member cannot call an admin function. | `tests/guard.test.ts` "guard rules" |
| Test sign-in fails outside a loopback `e2e` deployment. | `tests/guard.test.ts` and `tests/access.test.ts` |
