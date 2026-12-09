import { HeadContent, Outlet, Scripts, createRootRoute } from "@tanstack/react-router";
import { ConvexProvider } from "convex/react";
import type { ReactNode } from "react";
import { getConvexClient } from "../ui/convexClient";
import { AppShell } from "../ui/kit/AppShell";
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
        <AppShell>
          <Outlet />
        </AppShell>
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
    <html lang="en" data-mode="dark" data-motion="on">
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
