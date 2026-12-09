import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ageMs, type GroupCount, type QueueGroup } from "../lib/queue";
import { Badge } from "./Badge";
import { COPY } from "./copy";
import { formatDuration, formatTime } from "./format";
import { isJobId } from "./ids";
import { Panel } from "./kit/Panel";
import { shapeClass } from "./kit/Shape";
import { Tile } from "./kit/Tile";

type Summary = FunctionReturnType<typeof api.queue.summary>;

function countOf(groups: GroupCount[], group: QueueGroup): GroupCount {
  return groups.find((g) => g.group === group) ?? { group, count: 0, limitReached: false };
}

function GroupTile({ groups, group, hero = false }: { groups: GroupCount[]; group: QueueGroup; hero?: boolean }) {
  const c = countOf(groups, group);
  return (
    <Tile hero={hero} label={COPY.queue.tiles[group]} value={`${c.count}${c.limitReached ? "+" : ""}`}>
      {c.limitReached && <span className="sub">{COPY.queue.limitReached}</span>}
    </Tile>
  );
}

function Tiles({ s }: { s: Summary }) {
  const age = ageMs(s.oldestWaitingAt, Date.now());
  return (
    <div className="tiles queue-tiles">
      <GroupTile hero groups={s.groups} group="waiting" />
      <GroupTile groups={s.groups} group="running" />
      <GroupTile groups={s.groups} group="review" />
      <GroupTile groups={s.groups} group="held" />
      <GroupTile groups={s.groups} group="failed" />
      <GroupTile groups={s.groups} group="finished" />
      <Tile label={COPY.queue.tiles.oldest} value={age === null ? COPY.queue.nothingWaiting : formatDuration(age)}>
        {age !== null && <span className="sub">{COPY.queue.age}</span>}
      </Tile>
    </div>
  );
}

function RetryButton({ jobId, filename }: { jobId: Id<"jobs">; filename: string }) {
  const reprocess = useMutation(api.jobs.reprocess);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function onRetry() {
    setBusy(true);
    try {
      const res = await reprocess({ jobId });
      setNote(`${res.started ? COPY.queue.started : COPY.queue.notStarted} ${filename}.`);
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className={shapeClass("cut", true, "btn primary")} disabled={busy} onClick={() => void onRetry()}>
        {busy ? COPY.queue.retrying : COPY.queue.retry}
        <span className="visually-hidden"> {filename}</span>
      </button>
      {note && <p role="status" className="muted hint">{note}</p>}
    </>
  );
}

function FailedList({ s }: { s: Summary }) {
  if (s.failed.length === 0) return <p>{COPY.queue.failedEmpty}</p>;
  return (
    <ul className="qlist" aria-label={COPY.queue.listFailed}>
      {s.failed.map((f) => (
        <li key={f.jobId} className={shapeClass("cut", false, "qrow bad-row")}>
          <span className="qname">
            <Link to="/documents/$id" params={{ id: f.jobId }}>{f.filename}</Link>
            <span className="muted">{formatTime(f.createdAt)}</span>
          </span>
          <span className="qerr">{f.error ?? COPY.queue.noError}</span>
          {isJobId(f.jobId) && <RetryButton jobId={f.jobId} filename={f.filename} />}
        </li>
      ))}
    </ul>
  );
}

function RunningList({ s }: { s: Summary }) {
  if (s.running.length === 0) return <p>{COPY.queue.runningEmpty}</p>;
  return (
    <ul className="qlist" aria-label={COPY.queue.listRunning}>
      {s.running.map((r) => (
        <li key={r.jobId} className={shapeClass("cut", false, "qrow")}>
          <span className="qname">
            <Link to="/documents/$id" params={{ id: r.jobId }}>{r.filename}</Link>
            <span className="muted">{formatTime(r.createdAt)}</span>
          </span>
          <Badge value={r.status} />
          {r.stage && <span className="muted">{COPY.queue.stage}: {r.stage}</span>}
        </li>
      ))}
    </ul>
  );
}

export function QueuePage() {
  const s = useQuery(api.queue.summary);
  return (
    <>
      <h1>{COPY.headings.queue}</h1>
      <p className="lede">{COPY.queue.lede}</p>
      {s === undefined ? (
        <p role="status">{COPY.queue.loading}</p>
      ) : (
        <>
          <Tiles s={s} />
          <div className="stack">
            <Panel title={COPY.queue.failed}>
              <FailedList s={s} />
            </Panel>
            <Panel title={COPY.queue.runningPanel}>
              <RunningList s={s} />
            </Panel>
          </div>
          <p className="muted hint">{COPY.queue.limitNote} {COPY.queue.shown}</p>
        </>
      )}
    </>
  );
}
