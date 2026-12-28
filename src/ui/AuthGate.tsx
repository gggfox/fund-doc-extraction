import { useAuthActions } from "@convex-dev/auth/react";
import { useOauth, useSignInWithGithub } from "@convex-dev/auth/methods/github/react";
import { useSignUpWithUsernamePassword } from "@convex-dev/auth/methods/username-password/react";
import { Link } from "@tanstack/react-router";
import { useConvexAuth, useQuery } from "convex/react";
import { useState, type ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { COPY } from "./copy";
import { Icon } from "./kit/Icons";
import { Panel } from "./kit/Panel";
import { shapeClass } from "./kit/Shape";

const A = COPY.auth;

function TestSignIn() {
  const { signUp, pending } = useSignUpWithUsernamePassword(api.auth);
  const [failed, setFailed] = useState(false);
  const run = async () => {
    setFailed(false);
    const result = await signUp({ username: `e2e-${crypto.randomUUID()}`, password: crypto.randomUUID() });
    if (result.status !== "complete") setFailed(true);
  };
  return (
    <div className="auth-test">
      <p className="hint">{A.testNote}</p>
      <button type="button" className={shapeClass("cut", true, "btn")} disabled={pending} onClick={() => void run()}>
        {A.testUser}
      </button>
      {failed && <p role="alert">{A.testFailed}</p>}
    </div>
  );
}

export function SignInPage() {
  const { signIn } = useSignInWithGithub(api.auth);
  const { flowError } = useOauth();
  const testOpen = useQuery(api.users.testSignIn);
  const [startFailed, setStartFailed] = useState(false);
  const start = async () => {
    setStartFailed(false);
    const result = await signIn();
    if (result.status !== "redirect") setStartFailed(true);
  };
  return (
    <div className="auth-page">
      <h1>{A.title}</h1>
      <Panel title={A.title}>
        <p>{A.lede}</p>
        <button type="button" className={shapeClass("cut", true, "btn primary")} onClick={() => void start()}>
          {A.github}
        </button>
        {flowError !== null && <p role="alert">{A.flowFailed}</p>}
        {startFailed && <p role="alert">{A.startFailed}</p>}
        {testOpen === true && <TestSignIn />}
      </Panel>
    </div>
  );
}

function SignOut() {
  const { isAuthenticated } = useConvexAuth();
  const { signOut } = useAuthActions();
  if (!isAuthenticated) return null;
  return (
    <button type="button" onClick={() => void signOut()}>
      <Icon name="person" />
      <span className="tl">{A.signOut}</span>
    </button>
  );
}

function LogsLink() {
  const { isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  return me?.role === "admin" && me.hasTenant ? <Link to="/logs">{COPY.nav.logs}</Link> : null;
}

function RoleGate({ children }: { children: ReactNode }) {
  const me = useQuery(api.users.me);
  if (me === undefined) return <p role="status">{A.checking}</p>;
  if (me.role !== null && me.hasTenant) return <>{children}</>;
  return (
    <div className="auth-page">
      <h1>{A.noAccessTitle}</h1>
      <Panel title={A.noAccessTitle}>
        <p>{A.noAccess}</p>
      </Panel>
    </div>
  );
}

function ClientAuthGate({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  if (isLoading) return <p role="status">{A.checking}</p>;
  if (!isAuthenticated) return <SignInPage />;
  return <RoleGate>{children}</RoleGate>;
}

const onServer = () => typeof window === "undefined";

export function SignOutButton() {
  return onServer() ? null : <SignOut />;
}

export function AdminNav() {
  return onServer() ? null : <LogsLink />;
}

export function AuthGate({ children }: { children: ReactNode }) {
  if (onServer()) return <p role="status">{A.checking}</p>;
  return <ClientAuthGate>{children}</ClientAuthGate>;
}
