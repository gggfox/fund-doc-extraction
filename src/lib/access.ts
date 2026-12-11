export const ROLES = ["admin", "member"] as const;
export type Role = (typeof ROLES)[number];

export const TEST_USER_NAME = "E2E test user";

export type Need = "signedIn" | "member" | "admin";

export type CallerRow = { role?: Role | undefined; testUser?: boolean | undefined; tenantId?: string | undefined };

export type Denial = "signed_out" | "test_sign_in_closed" | "no_role" | "no_tenant" | "admin_only";

export type Access = { ok: true; role: Role | null } | { ok: false; denial: Denial };

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function testSignInAllowed(env: { ENVIRONMENT: string; CONVEX_CLOUD_URL?: string | undefined }): boolean {
  if (env.ENVIRONMENT !== "e2e" || env.CONVEX_CLOUD_URL === undefined) return false;
  let host: string;
  try {
    host = new URL(env.CONVEX_CLOUD_URL).hostname;
  } catch {
    return false;
  }
  return LOOPBACK.has(host);
}

export function decideAccess(caller: CallerRow | null, need: Need, testSignInOpen: boolean): Access {
  if (caller === null) return { ok: false, denial: "signed_out" };
  if (caller.testUser === true && !testSignInOpen) return { ok: false, denial: "test_sign_in_closed" };
  const role = caller.role ?? null;
  if (need === "signedIn") return { ok: true, role };
  if (role === null) return { ok: false, denial: "no_role" };
  if (caller.tenantId === undefined) return { ok: false, denial: "no_tenant" };
  if (need === "admin" && role !== "admin") return { ok: false, denial: "admin_only" };
  return { ok: true, role };
}

export const DENIAL_MESSAGES: Record<Denial, string> = {
  signed_out: "Sign in first.",
  test_sign_in_closed: "Test accounts work only on a local e2e deployment.",
  no_role: "Your account has no role yet. Ask an admin for access.",
  no_tenant: "Your account has no fund yet. Ask an admin for access.",
  admin_only: "Only an admin can do this.",
};
