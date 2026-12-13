import { Link } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { COPY } from "../copy";
import { Icon } from "./Icons";
import { initPrefs, toggleMode, togglePaused, useMode, usePaused } from "./prefs";

const LINKS = [
  { to: "/", label: COPY.nav.documents, exact: true },
  { to: "/pipeline", label: COPY.nav.pipeline, exact: false },
  { to: "/review", label: COPY.nav.review, exact: false },
  { to: "/runs", label: COPY.nav.runs, exact: false },
  { to: "/costs", label: COPY.nav.costs, exact: false },
  { to: "/evals", label: COPY.nav.evals, exact: false },
  { to: "/queue", label: COPY.nav.queue, exact: false },
  { to: "/settings", label: COPY.nav.settings, exact: false },
] as const;

export function AppShell({ children, tools }: { children: ReactNode; tools?: ReactNode }) {
  useEffect(initPrefs, []);
  const mode = useMode();
  const paused = usePaused();
  return (
    <>
      <a className="skip-link" href="#main">
        {COPY.shell.skip}
      </a>
      <header className="site-header">
        <div className="wrap topbar">
          <span className="brand">{COPY.shell.brand}</span>
          <div className="dock">
            <nav aria-label={COPY.nav.label}>
              {LINKS.map((l) => (
                <Link key={l.to} to={l.to} activeOptions={{ exact: l.exact }}>
                  {l.label}
                </Link>
              ))}
            </nav>
            <div className="tools" role="group" aria-label={COPY.shell.display}>
              <button type="button" aria-pressed={mode === "light"} onClick={toggleMode}>
                <Icon name={mode === "light" ? "sun" : "moon"} />
                <span className="tl">{COPY.shell.lightMode}</span>
              </button>
              <button type="button" aria-pressed={paused} onClick={togglePaused}>
                <Icon name={paused ? "play" : "pause"} />
                <span className="tl">{COPY.shell.pauseMotion}</span>
              </button>
              {tools}
            </div>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="wrap">
        {children}
      </main>
    </>
  );
}
