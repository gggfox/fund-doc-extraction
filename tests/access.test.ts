import { describe, expect, it } from "vitest";
import { decideAccess, testSignInAllowed, type CallerRow, type Need } from "../src/lib/access";

const member: CallerRow = { role: "member", tenantId: "t1" };
const admin: CallerRow = { role: "admin", tenantId: "t1" };
const pending: CallerRow = {};
const noTenant: CallerRow = { role: "member" };
const testAdmin: CallerRow = { role: "admin", testUser: true, tenantId: "t1" };

describe("decideAccess", () => {
  const cases: [string, CallerRow | null, Need, boolean, string][] = [
    ["signed out, signedIn", null, "signedIn", true, "signed_out"],
    ["signed out, member", null, "member", true, "signed_out"],
    ["no role, signedIn", pending, "signedIn", true, "ok:null"],
    ["no role, member", pending, "member", true, "no_role"],
    ["no role, admin", pending, "admin", true, "no_role"],
    ["member, member", member, "member", true, "ok:member"],
    ["member, admin", member, "admin", true, "admin_only"],
    ["admin, member", admin, "member", true, "ok:admin"],
    ["admin, admin", admin, "admin", true, "ok:admin"],
    ["test user, open", testAdmin, "admin", true, "ok:admin"],
    ["test user, closed", testAdmin, "member", false, "test_sign_in_closed"],
    ["test user, closed, signedIn", testAdmin, "signedIn", false, "test_sign_in_closed"],
    ["real admin, closed", admin, "admin", false, "ok:admin"],
    ["no tenant, signedIn", noTenant, "signedIn", true, "ok:member"],
    ["no tenant, member", noTenant, "member", true, "no_tenant"],
    ["no tenant, admin", { role: "admin" }, "admin", true, "no_tenant"],
  ];
  it.each(cases)("%s", (...[, caller, need, open, expected]) => {
    const access = decideAccess(caller, need, open);
    expect(access.ok ? `ok:${access.role}` : access.denial).toBe(expected);
  });
});

describe("testSignInAllowed", () => {
  it.each([
    ["e2e", "http://127.0.0.1:3210", true],
    ["e2e", "http://localhost:3210", true],
    ["e2e", "http://[::1]:3210", true],
    ["e2e", "https://happy-animal-123.convex.cloud", false],
    ["e2e", "http://127.0.0.1.evil.example:3210", false],
    ["e2e", "not a url", false],
    ["production", "http://127.0.0.1:3210", false],
    ["development", "http://127.0.0.1:3210", false],
  ])("ENVIRONMENT=%s and %s gives %s", (ENVIRONMENT, CONVEX_CLOUD_URL, expected) => {
    expect(testSignInAllowed({ ENVIRONMENT, CONVEX_CLOUD_URL })).toBe(expected);
  });

  it("is closed when the deployment URL is missing", () => {
    expect(testSignInAllowed({ ENVIRONMENT: "e2e" })).toBe(false);
  });
});
