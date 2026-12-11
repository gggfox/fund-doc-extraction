import { setupGithub } from "@convex-dev/auth/methods/github/server";
import { setupUsernamePassword } from "@convex-dev/auth/methods/username-password/server";
import { setupConvexAuth } from "@convex-dev/auth/server";
import { components, internal } from "./_generated/api";
import { env } from "./_generated/server";
import { markPublic } from "./lib/guard";

const auth = setupConvexAuth({ component: components.auth });

export const signOut = markPublic(auth.signOut);
export const refreshSession = markPublic(auth.refreshSession);
export const isAuthenticated = markPublic(auth.isAuthenticated);

const github = setupGithub(auth, {
  component: components.authGithub,
  allowedRedirectOrigins: [env.SITE_URL ?? "http://localhost:5173"],
}).attachUserCallbacks({ createUser: internal.users.createGithubUser });

export const startSignInWithGithub = markPublic(github.startSignInWithGithub);
export const completeSignInWithGithub = markPublic(github.completeSignInWithGithub);

const testAccounts = setupUsernamePassword(auth, {
  component: components.authPassword,
  usernameComponent: components.authUsername,
}).attachUserCallbacks({ createUser: internal.users.createTestUser, onSignIn: internal.users.checkTestSignIn });

export const signUpWithUsernamePassword = markPublic(testAccounts.signUpWithUsernamePassword);
export const signInWithUsernamePassword = markPublic(testAccounts.signInWithUsernamePassword);
export const changePassword = markPublic(testAccounts.changePassword);
