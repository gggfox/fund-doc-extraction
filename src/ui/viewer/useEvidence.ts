import type { PDFPageProxy } from "pdfjs-dist";
import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { evidenceTarget } from "../../lib/evidenceTarget";
import { boxFor } from "../../lib/pageLayout";
import type { Evidence } from "../../lib/types";
import { locateEvidence, type Located } from "./locateEvidence";

export type Selection = { path: string; evidence: Evidence | null };
export type Finding = { path: string; located: Located };

export function useEvidence(jobId: Id<"jobs">, selection: Selection | null, pages: readonly PDFPageProxy[]): Finding | null {
  const boxes = useQuery(api.views.evidenceBoxes, { jobId });
  const [finding, setFinding] = useState<Finding | null>(null);
  const path = selection?.path ?? null;
  const page = selection?.evidence?.page;
  const quote = selection?.evidence?.quote;
  const box = boxFor(boxes, path);
  const ready = boxes !== undefined && pages.length > 0;

  useEffect(() => {
    if (!ready || path === null) {
      setFinding(null);
      return;
    }
    let live = true;
    const evidence = page === undefined || quote === undefined ? null : { page, quote };
    const show = (located: Located) => {
      if (live) setFinding({ path, located });
    };
    locateEvidence(evidenceTarget(evidence, box, pages.length), pages).then(show, () => show({ kind: "not_found", page: page ?? 1 }));
    return () => {
      live = false;
    };
  }, [ready, path, page, quote, box, pages]);

  return finding;
}
