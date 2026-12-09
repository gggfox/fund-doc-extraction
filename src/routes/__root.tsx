import { HeadContent, Link, Outlet, Scripts, createRootRoute } from "@tanstack/react-router";
import { ConvexProvider } from "convex/react";
import type { ReactNode } from "react";
import { getConvexClient } from "../ui/convexClient";
import { COPY } from "../ui/copy";
import appCss from "../ui/styles/app.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "color-scheme", content: "light dark" },
      { title: "Document extraction" },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  component: RootComponent,
  notFoundComponent: () => <p>Page not found.</p>,
});

function RootComponent() {
  return (
    <RootDocument>
      <ConvexGate>
        <a className="skip-link" href="#main">Skip to content</a>
        <header className="site-header">
          <span className="brand">Document extraction</span>
          <nav aria-label={COPY.nav.label}>
            <Link to="/" activeOptions={{ exact: true }}>{COPY.nav.documents}</Link>
            <Link to="/review">{COPY.nav.review}</Link>
            <Link to="/runs">{COPY.nav.runs}</Link>
          </nav>
        </header>
        <main id="main" tabIndex={-1}>
          <Outlet />
        </main>
      </ConvexGate>
    </RootDocument>
  );
}

function ConvexGate({ children }: { children: ReactNode }) {
  if (typeof window === "undefined") return <>{children}</>;
  return <ConvexProvider client={getConvexClient()}>{children}</ConvexProvider>;
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
