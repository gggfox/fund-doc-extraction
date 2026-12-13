import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { COPY } from "./copy";
import { shapeClass } from "./kit/Shape";

type Props = { jobId: Id<"jobs">; filename: string; rescan?: boolean };

export function RetryButton({ jobId, filename, rescan = false }: Props) {
  const reprocess = useMutation(api.jobs.reprocess);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const q = COPY.queue;
  const words = rescan
    ? { idle: q.rescan, busy: q.rescanning, started: q.rescanStarted, notStarted: q.rescanNotStarted }
    : { idle: q.retry, busy: q.retrying, started: q.started, notStarted: q.notStarted };
  async function onRetry() {
    setBusy(true);
    try {
      const res = await reprocess({ jobId });
      setNote(`${res.started ? words.started : words.notStarted} ${filename}.`);
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className={shapeClass("cut", true, "btn primary")} disabled={busy} onClick={() => void onRetry()}>
        {busy ? words.busy : words.idle}
        <span className="visually-hidden"> {filename}</span>
      </button>
      {note && <p role="status" className="muted hint">{note}</p>}
    </>
  );
}
