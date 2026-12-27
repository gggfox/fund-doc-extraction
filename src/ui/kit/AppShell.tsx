import { Link } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";
import { COPY } from "../copy";
import { initLocale, LOCALE_NAME, LOCALES, setLocale, useLocale } from "../i18n/locale";
import { Icon } from "./Icons";
import { initPrefs, toggleMode, togglePaused, useMode, usePaused } from "./prefs";

const links = () =>
  [
  { to: "/", label: COPY.nav.documents, exact: true },
  { to: "/pipeline", label: COPY.nav.pipeline, exact: false },
  { to: "/review", label: COPY.nav.review, exact: false },
  { to: "/runs", label: COPY.nav.runs, exact: false },
  { to: "/costs", label: COPY.nav.costs, exact: false },
  { to: "/evals", label: COPY.nav.evals, exact: false },
  { to: "/queue", label: COPY.nav.queue, exact: false },
  { to: "/settings", label: COPY.nav.settings, exact: false },
  ] as const;

function useHeaderHeight() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const header = ref.current;
    if (!header) return;
    const root = document.documentElement;
    const sync = () => root.style.setProperty("--header-h", `${header.getBoundingClientRect().height}px`);
    sync();
    const watch = new ResizeObserver(sync);
    watch.observe(header);
    return () => {
      watch.disconnect();
      root.style.removeProperty("--header-h");
    };
  }, []);
  return ref;
}

type ShellProps = { children: ReactNode; tools?: ReactNode; extraNav?: ReactNode };

export function AppShell({ children, tools, extraNav }: ShellProps) {
  const headerRef = useHeaderHeight();
  useEffect(initPrefs, []);
  useEffect(initLocale, []);
  const locale = useLocale();
  const mode = useMode();
  const paused = usePaused();
  return (
    <>
      <a className="skip-link" href="#main">
        {COPY.shell.skip}
      </a>
      <header className="site-header" ref={headerRef}>
        <div className="wrap topbar">
          <span className="brand">{COPY.shell.brand}</span>
          <div className="dock">
            <nav aria-label={COPY.nav.label}>
              {links().map((l) => (
                <Link key={l.to} to={l.to} activeOptions={{ exact: l.exact }}>
                  {l.label}
                </Link>
              ))}
              {extraNav}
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
              <div className="lang" role="group" aria-label={COPY.shell.language}>
                {LOCALES.map((l) => (
                  <button key={l} type="button" lang={l} aria-pressed={locale === l} onClick={() => setLocale(l)}>
                    {LOCALE_NAME[l]}
                  </button>
                ))}
              </div>
              {tools}
            </div>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="wrap" key={locale}>
        {children}
      </main>
    </>
  );
}
