import { useAuthToken } from "@convex-dev/auth/react";
import { useQuery } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { openPdf, SignedOutError, type OpenPdf } from "./openPdf";

export type PdfState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "failed"; signedOut: boolean }
  | { status: "ready"; pdf: OpenPdf };

export function usePdf(jobId: Id<"jobs">): { state: PdfState; retry: () => void } {
  const source = useQuery(api.sourceFile.locate, { jobId });
  const token = useAuthToken();
  const latestToken = useRef(token);
  const [state, setState] = useState<PdfState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const url = source?.url;
  const signedIn = token !== null;

  useEffect(() => {
    latestToken.current = token;
  }, [token]);

  useEffect(() => {
    const current = latestToken.current;
    if (url === undefined || !signedIn || current === null) return;
    const abort = new AbortController();
    setState({ status: "loading" });
    openPdf(url, current, abort.signal).then(
      (pdf) => {
        if (!abort.signal.aborted) setState({ status: "ready", pdf });
      },
      (error: unknown) => {
        if (!abort.signal.aborted) setState({ status: "failed", signedOut: error instanceof SignedOutError });
      },
    );
    return () => abort.abort();
  }, [url, signedIn, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state: source === null ? { status: "unavailable" } : state, retry };
}
