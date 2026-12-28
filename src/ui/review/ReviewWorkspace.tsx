import { useMutation } from "convex/react";
import { useCallback, useMemo, useRef, useState } from "react";
import { variantIssue, type ReviewItem } from "../../lib/reviewQueue";
import { parseIssues } from "../../lib/types";
import { collectFields } from "../../lib/verify";
import { api } from "../../../convex/_generated/api";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import { COPY } from "../copy";
import { LabelList } from "../golden/LabelList";
import { sampleKeyForSha } from "../../lib/golden";
import { Panel } from "../kit/Panel";
import { shapeClass } from "../kit/Shape";
import { DocumentViewer } from "../viewer/DocumentViewer";
import { Beam } from "./Beam";
import { FieldList } from "./FieldList";
import { GoldenBar } from "./GoldenBar";
import { issueText } from "./issueText";

const TAB_WIDTH = 300;

function allItems(job: Doc<"jobs">): ReviewItem[] {
  const issues = parseIssues(job.issues);
  return collectFields(job.fields).map(([path, field]) => ({ path, field, issues: issues.filter((i) => i.path === path) }));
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
  const [picked, setPicked] = useState({ path: first?.path ?? null });
  const selected = picked.path;
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLButtonElement>(null);
  const sourceRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<HTMLElement | null>(null);
  const [mark, setMark] = useState<HTMLElement | null>(null);
  const current = items.find((i) => i.path === selected);
  const evidence = current?.field.evidence ?? null;
  const selection = useMemo(() => (picked.path === null ? null : { path: picked.path, evidence }), [picked, evidence]);
  const onSelect = useCallback((path: string) => setPicked({ path }), []);
  const onShow = useCallback(() => {
    sourceRef.current?.scrollIntoView({ block: "start" });
    view?.focus({ preventScroll: true });
  }, [view]);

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
            <FieldList jobId={job._id} items={items} selected={selected} checked={checked} rowRef={rowRef} onSelect={onSelect} onShow={onShow} onChecked={onChecked} />
          </div>
          <div className="source" ref={sourceRef}>
            <DocumentViewer jobId={job._id} selection={selection} startPage={job.pageRange?.start} viewRef={setView} markRef={setMark} onBack={() => rowRef.current?.focus()} />
          </div>
          <Beam rootRef={rootRef} rowRef={rowRef} mark={mark} view={view} watch={`${selected ?? ""}:${checked.size}:${items.length}`} />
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
