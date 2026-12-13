import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { variantIssue, type ReviewItem } from "../../lib/reviewQueue";
import { boxFor, sheetOf } from "../../lib/pageLayout";
import { parseIssues, type Evidence, type EvidenceBox } from "../../lib/types";
import { collectFields } from "../../lib/verify";
import { api } from "../../../convex/_generated/api";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import { COPY } from "../copy";
import { LabelList } from "../golden/LabelList";
import { sampleKeyForSha } from "../../lib/golden";
import { Panel } from "../kit/Panel";
import { shapeClass } from "../kit/Shape";
import { PageView } from "../PageView";
import { Beam } from "./Beam";
import { FieldList } from "./FieldList";
import { GoldenBar } from "./GoldenBar";
import { issueText } from "./issueText";

const TAB_WIDTH = 300;

function allItems(job: Doc<"jobs">): ReviewItem[] {
  const issues = parseIssues(job.issues);
  return collectFields(job.fields).map(([path, field]) => ({ path, field, issues: issues.filter((i) => i.path === path) }));
}

function useScrollToMark(markRef: RefObject<HTMLElement | null>, viewRef: RefObject<HTMLElement | null>, key: string) {
  useEffect(() => {
    const mark = markRef.current;
    const view = viewRef.current;
    if (!mark || !view) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset["motion"] === "off";
    const m = mark.getBoundingClientRect();
    const v = view.getBoundingClientRect();
    view.scrollTo({ top: view.scrollTop + (m.top - v.top) - v.height / 2 + m.height / 2, behavior: still ? "auto" : "smooth" });
  }, [markRef, viewRef, key]);
}

function DecisionActions({ jobId }: { jobId: Id<"jobs"> }) {
  const approve = useMutation(api.review.approve);
  const reject = useMutation(api.review.reject);
  const [error, setError] = useState<string | null>(null);

  async function run(action: typeof approve) {
    setError(null);
    try {
      await action({ jobId });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="decision">
      <div className="row">
        <button type="button" className={shapeClass("cut", true, "btn primary")} onClick={() => void run(approve)}>{COPY.review.approve}</button>
        <button type="button" className={shapeClass("cut", true, "btn")} onClick={() => void run(reject)}>{COPY.review.reject}</button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}

type PagePaneProps = {
  path: string | null;
  evidence: Evidence | null;
  pages: Doc<"pages">[] | undefined;
  viewRef: RefObject<HTMLDivElement | null>;
  markRef: RefObject<HTMLElement | null>;
  box: EvidenceBox | null;
};

function PagePane({ path, evidence, pages, viewRef, markRef, box }: PagePaneProps) {
  if (!path) return <p className="paper-empty">{COPY.review.noPage}</p>;
  if (!evidence) return <p className="paper-empty">{COPY.review.noEvidence}</p>;
  const pageText = pages?.find((p) => p.page === evidence.page)?.text;
  if (pageText === undefined) return <p className="paper-empty">{pages === undefined ? COPY.review.pageLoading : COPY.review.pageMissing}</p>;
  const sheet = sheetOf(pages ?? [], evidence.page, box);
  return <PageView page={evidence.page} text={pageText} quote={evidence.quote} scrollRef={viewRef} markRef={markRef} sheet={sheet} />;
}

function DocumentChecks({ job }: { job: Doc<"jobs"> }) {
  const issue = variantIssue(parseIssues(job.issues));
  if (!job.formVariant && !issue) return null;
  return (
    <Panel title={COPY.review.document} tabWidth={TAB_WIDTH}>
      {job.formVariant && <p>{COPY.review.formVariant}: <code>{job.formVariant}</code></p>}
      {issue && <p role="note" className="error">{issueText(issue)}</p>}
    </Panel>
  );
}

export function ReviewWorkspace({ job }: { job: Doc<"jobs"> }) {
  const items = useMemo(() => allItems(job), [job]);
  const first = items.find((i) => i.issues.length > 0) ?? items[0];
  const [selected, setSelected] = useState<string | null>(first?.path ?? null);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLButtonElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLElement>(null);
  const pages = useQuery(api.views.pages, { jobId: job._id });
  const boxes = useQuery(api.views.evidenceBoxes, { jobId: job._id });
  const current = items.find((i) => i.path === selected);
  const evidence = current?.field.evidence ?? null;
  const key = `${selected ?? ""}:${evidence?.page ?? 0}:${evidence?.quote ?? ""}`;
  useScrollToMark(markRef, viewRef, `${key}:${pages === undefined}`);

  const onChecked = useCallback((path: string, on: boolean) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (on) next.add(path);
      else next.delete(path);
      return next;
    });
  }, []);

  return (
    <div className="stack">
      <DocumentChecks job={job} />
      <Panel title={COPY.review.fields} tabWidth={TAB_WIDTH} className="split">
        <div className="split-grid" ref={rootRef}>
          <div className="side">
            <FieldList jobId={job._id} items={items} selected={selected} checked={checked} rowRef={rowRef} onSelect={setSelected} onChecked={onChecked} />
          </div>
          <div className="paper-col">
            <PagePane path={selected} evidence={evidence} pages={pages} viewRef={viewRef} markRef={markRef} box={boxFor(boxes, selected)} />
          </div>
          <Beam rootRef={rootRef} rowRef={rowRef} markRef={markRef} viewRef={viewRef} watch={`${key}:${pages?.length ?? -1}:${checked.size}:${items.length}`} />
        </div>
      </Panel>
      <Panel title={COPY.review.decision} tabWidth={220}>
        <p className="muted">{COPY.review.decisionHint}</p>
        <GoldenBar jobId={job._id} checked={[...checked]} />
        <DecisionActions jobId={job._id} />
      </Panel>
      <Panel title={COPY.golden.labels} tabWidth={240}>
        <LabelList sample={sampleKeyForSha(job.sha256)} />
      </Panel>
    </div>
  );
}
