import { HeadContent, Outlet, Scripts, createRootRoute } from "@tanstack/react-router";
import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { useEffect, type ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { AdminNav, AuthGate, SignOutButton } from "../ui/AuthGate";
import { getConvexClient } from "../ui/convexClient";
import { COPY } from "../ui/copy";
import { useLocale } from "../ui/i18n/locale";
import { AppShell } from "../ui/kit/AppShell";
import appCss from "../ui/styles/app.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "color-scheme", content: "light dark" },
      { title: COPY.shell.brand },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  component: RootComponent,
  notFoundComponent: () => <p>{COPY.shell.pageNotFound}</p>,
});

function RootComponent() {
  const locale = useLocale();
  useEffect(() => {
    document.title = COPY.shell.brand;
  }, [locale]);
  return (
    <RootDocument>
      <ConvexGate>
        <AppShell tools={<SignOutButton />} extraNav={<AdminNav />}>
          <AuthGate>
            <Outlet />
          </AuthGate>
        </AppShell>
      </ConvexGate>
    </RootDocument>
  );
}

const AUTH_API = { refreshSession: api.auth.refreshSession, signOut: api.auth.signOut, isAuthenticated: api.auth.isAuthenticated };

function ConvexGate({ children }: { children: ReactNode }) {
  if (typeof window === "undefined") return <>{children}</>;
  return (
    <ConvexAuthProvider client={getConvexClient()} api={AUTH_API}>
      {children}
    </ConvexAuthProvider>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  const locale = useLocale();
  return (
    <html lang={locale} data-mode="dark" data-motion="on">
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
