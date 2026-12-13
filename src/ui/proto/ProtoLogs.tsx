import { useState } from "react";
import { formatClock, formatDuration } from "../format";
import { COPY } from "../copy";
import { Panel } from "../kit/Panel";
import { PROTO_JOBS, type ProtoJob, type ProtoStep } from "./protoData";
import "./proto.css";

export type ProtoSearch = { m?: string; p?: string; open?: string };

const STATE_TEXT = { succeeded: "Done", failed: "Failed", running: "Running", pending: "Pending" } as const;
const stateText = (s: ProtoStep) => STATE_TEXT[s.state];
const cost = (s: ProtoStep) => (s.costUsd === null ? "-" : `$${s.costUsd.toFixed(4)}`);
const when = (s: ProtoStep) => (s.startedAt === 0 ? "-" : formatClock(s.startedAt));

function Facts({ s }: { s: ProtoStep }) {
  const rows: [string, string][] = [
    ["Status", stateText(s)],
    ["Attempts", String(s.attempts)],
    ["Error code", s.errorCode ?? "-"],
    ["Model served", s.model ?? "-"],
    ["Started", when(s)],
    ["Duration", s.durationMs === 0 ? "-" : formatDuration(s.durationMs)],
    ["Cost", cost(s)],
    ["Tokens", s.tokens === null ? "-" : String(s.tokens)],
  ];
  return (
    <dl className="pl-facts">
      {rows.map(([k, v]) => (
        <div key={k} className={k === "Error code" && s.errorCode ? "bad" : undefined}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Guards({ s }: { s: ProtoStep }) {
  if (s.guards.length === 0) return null;
  return (
    <ul className="pl-chips">
      {s.guards.map((g) => (
        <li key={g.name} className={g.passed ? "ok" : "bad"}>{`${g.name} ${g.passed ? "passed" : "failed"}`}</li>
      ))}
    </ul>
  );
}

function ModalA({ s, job }: { s: ProtoStep; job: ProtoJob }) {
  return (
    <>
      <p className="pl-sub">{job.filename}</p>
      {s.error && <p className="pl-err">{s.error}</p>}
      <Facts s={s} />
      <Guards s={s} />
    </>
  );
}

function logLines(s: ProtoStep): { t: string; lvl: string; msg: string }[] {
  const out = [{ t: when(s), lvl: "info", msg: `step ${s.step} started (attempt 1)` }];
  for (let a = 2; a <= s.attempts; a += 1) out.push({ t: when(s), lvl: "warn", msg: `attempt ${a - 1} failed: ${s.errorCode ?? "error"}; retry ${a}` });
  if (s.model) out.push({ t: when(s), lvl: "info", msg: `model served: ${s.model}` });
  for (const g of s.guards) out.push({ t: when(s), lvl: g.passed ? "info" : "error", msg: `guard ${g.name} ${g.passed ? "passed" : "failed"}` });
  out.push({ t: when(s), lvl: s.state === "failed" ? "error" : "info", msg: s.error ?? `step ${s.step} finished in ${formatDuration(s.durationMs)}` });
  return out;
}

function ModalB({ s, job }: { s: ProtoStep; job: ProtoJob }) {
  return (
    <>
      <p className="pl-sub">{job.filename}</p>
      <ol className="pl-log" aria-label="Log lines">
        {logLines(s).map((l, i) => (
          <li key={i} className={l.lvl}>
            <time>{l.t}</time>
            <b>{l.lvl}</b>
            <span>{l.msg}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

function ModalC({ s, job }: { s: ProtoStep; job: ProtoJob }) {
  const [tab, setTab] = useState("Summary");
  const tabs = ["Summary", "Attempts", "Raw"];
  return (
    <>
      <p className="pl-sub">{job.filename}</p>
      <div className="pl-tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      {tab === "Summary" && <Facts s={s} />}
      {tab === "Attempts" && (
        <ol className="pl-attempts">
          {Array.from({ length: s.attempts }, (_, i) => (
            <li key={i} className={i + 1 === s.attempts && s.state === "failed" ? "bad" : "ok"}>
              <b>{`Attempt ${i + 1}`}</b>
              <span>{i + 1 === s.attempts ? stateText(s) : "Failed, retried"}</span>
              <span>{s.errorCode ?? "-"}</span>
            </li>
          ))}
        </ol>
      )}
      {tab === "Raw" && <pre className="pl-raw">{JSON.stringify(s, null, 2)}</pre>}
    </>
  );
}

const MODALS = { "1": ModalA, "2": ModalB, "3": ModalC } as const;
const MODAL_TITLES = { "1": "A1 Facts card", "2": "A2 Log lines", "3": "A3 Tabs" } as const;

function pick<T extends object>(table: T, key: string | undefined): T[keyof T] {
  const first = Object.values(table)[0];
  return Object.entries(table).find(([k]) => k === key)?.[1] ?? first;
}

function Modal({ variant, s, job, onClose }: { variant: string; s: ProtoStep; job: ProtoJob; onClose: () => void }) {
  const Body = pick(MODALS, variant);
  return (
    <div className="pl-backdrop">
      <div className="pl-modal" role="dialog" aria-modal="true" aria-label={`${COPY.steps[s.step]} logs`}>
        <header>
          <h2>{`${COPY.steps[s.step]} logs`}</h2>
          <span className={`pl-state ${s.state}`}>{stateText(s)}</span>
          <button type="button" onClick={onClose}>Close</button>
        </header>
        <Body s={s} job={job} />
      </div>
    </div>
  );
}

function allRows() {
  return PROTO_JOBS.flatMap((job) => job.steps.filter((s) => s.state !== "pending").map((s) => ({ job, s }))).sort((a, b) => b.s.startedAt - a.s.startedAt);
}

function Filters({ errorsOnly }: { errorsOnly: boolean }) {
  return (
    <div className="pl-filters" role="group" aria-label="Filters">
      <button type="button" aria-pressed={errorsOnly}>Errors only</button>
      <button type="button" aria-pressed="false">All steps</button>
      <select aria-label="Step"><option>Any step</option></select>
      <select aria-label="Time"><option>Last 24 hours</option></select>
    </div>
  );
}

function PageA({ onOpen }: { onOpen: (j: string, s: string) => void }) {
  return (
    <>
      <Filters errorsOnly={false} />
      <table className="pl-table">
        <thead><tr><th>Time</th><th>Document</th><th>Step</th><th>State</th><th>Tries</th><th>Model</th><th>Error code</th></tr></thead>
        <tbody>
          {allRows().slice(0, 14).map(({ job, s }) => (
            <tr key={job.id + s.step} className={s.state} onClick={() => onOpen(job.id, s.step)}>
              <td>{when(s)}</td><td>{job.filename}</td><td>{COPY.steps[s.step]}</td><td>{stateText(s)}</td><td>{s.attempts}</td><td>{s.model ?? "-"}</td><td>{s.errorCode ?? "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function PageB({ onOpen }: { onOpen: (j: string, s: string) => void }) {
  return (
    <ul className="pl-jobs">
      {PROTO_JOBS.map((job) => {
        const bad = job.steps.find((s) => s.state === "failed");
        return (
          <li key={job.id} className={bad ? "bad" : "ok"}>
            <div className="pl-jobhead">
              <b>{job.filename}</b>
              <span>{formatClock(job.at)}</span>
              <span>{bad ? `Failed at ${COPY.steps[bad.step]}: ${bad.errorCode}` : "All steps done"}</span>
            </div>
            <div className="pl-strip">
              {job.steps.map((s) => (
                <button key={s.step} type="button" className={s.state} onClick={() => onOpen(job.id, s.step)} aria-label={`${COPY.steps[s.step]} ${stateText(s)}`}>
                  {COPY.steps[s.step]}
                </button>
              ))}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function PageC({ onOpen }: { onOpen: (j: string, s: string) => void }) {
  const bad = allRows().filter((r) => r.s.state === "failed");
  return (
    <>
      <div className="pl-tiles">
        <div><b>{bad.length}</b><span>Failed steps, 24 h</span></div>
        <div><b>{bad.filter((r) => r.s.errorCode === "llm_timeout").length}</b><span>llm_timeout</span></div>
        <div><b>3</b><span>Worst: attempts on Extract</span></div>
      </div>
      <ul className="pl-feed">
        {bad.map(({ job, s }) => (
          <li key={job.id + s.step}>
            <button type="button" onClick={() => onOpen(job.id, s.step)}>
              <b>{`${COPY.steps[s.step]}: ${s.errorCode}`}</b>
              <span>{job.filename}</span>
              <span>{s.error}</span>
              <time>{when(s)}</time>
            </button>
          </li>
        ))}
      </ul>
      <p className="pl-sub">Show all steps (2 more)</p>
    </>
  );
}

const PAGES = { "1": PageA, "2": PageB, "3": PageC } as const;
const PAGE_TITLES = { "1": "B1 Table", "2": "B2 By document", "3": "B3 Errors first" } as const;

function Bar({ m, p, set }: { m: string; p: string; set: (k: "m" | "p", v: string) => void }) {
  return (
    <div className="pl-bar" role="group" aria-label="Prototype options">
      <span>Modal</span>
      {Object.entries(MODAL_TITLES).map(([k, t]) => (
        <button key={k} type="button" aria-pressed={m === k} onClick={() => set("m", k)}>{t}</button>
      ))}
      <span>Page</span>
      {Object.entries(PAGE_TITLES).map(([k, t]) => (
        <button key={k} type="button" aria-pressed={p === k} onClick={() => set("p", k)}>{t}</button>
      ))}
    </div>
  );
}

export function ProtoLogs({ search, onSearch }: { search: ProtoSearch; onSearch: (s: ProtoSearch) => void }) {
  const m = search.m ?? "1";
  const p = search.p ?? "1";
  const [jobId, stepId] = (search.open ?? "").split(":");
  const job = PROTO_JOBS.find((j) => j.id === jobId);
  const step = job?.steps.find((s) => s.step === stepId);
  const Page = pick(PAGES, p);
  const open = (j: string, s: string) => onSearch({ ...search, open: `${j}:${s}` });
  return (
    <>
      <h1>Logs (prototype)</h1>
      <p className="lede">Throwaway. Mock data. Pick a modal and a page with the bar at the bottom.</p>
      <Panel title="Logs">
        <Page onOpen={open} />
      </Panel>
      {job && step && <Modal variant={m} s={step} job={job} onClose={() => onSearch({ m, p })} />}
      <Bar m={m} p={p} set={(k, v) => onSearch({ ...search, [k]: v })} />
    </>
  );
}
