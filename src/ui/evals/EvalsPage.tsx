import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { EvalOverview } from "../../lib/evalOverview";
import { formatEvalCost } from "../../lib/evalReport";
import { formatPercent } from "../../lib/percent";
import { COPY } from "../copy";
import { formatDuration, formatTime } from "../format";
import { Panel } from "../kit/Panel";
import { Pill } from "../kit/Pill";
import { Tile } from "../kit/Tile";
import { ConfusionMatrix, VariantMatrix } from "./ConfusionMatrix";
import { FieldsPanel } from "./FieldsPanel";
import { GoldenSlot } from "./GoldenSlot";
import { ModelsPanel } from "./ModelsPanel";
import { TrendPanel } from "./TrendPanel";

const E = COPY.evals;

function RunMeta({ run }: { run: EvalOverview }) {
  const versions = Object.entries(run.schemaVersions).map(([k, v]) => `${k} v${v}`).join(", ");
  return (
    <div className="run-meta">
      {run.gate.passed ? <Pill tone="ok" icon="check">{`${E.run.gate}: ${E.run.passed}`}</Pill> : <Pill tone="bad" icon="alert">{`${E.run.gate}: ${E.run.failed}`}</Pill>}
      <span>{formatTime(run.startedAt)}</span>
      <span>{E.run.layer[run.layer]}, {E.run.mode[run.mode].toLowerCase()}</span>
      <span>prompt <code>{run.promptVersion}</code></span>
      <span>schema <code>{versions}</code></span>
      {run.models && <span>models <code>{run.models.classify}</code> <code>{run.models.extract}</code></span>}
      <span>commit <code>{run.gitSha.slice(0, 7)}</code></span>
    </div>
  );
}

function Tiles({ run }: { run: EvalOverview }) {
  return (
    <div className="tiles">
      <Tile hero label={E.tiles.precision} value={formatPercent(run.precision, E.tiles.none)}>
        <span className="sub">{E.tiles.previous}: {formatPercent(run.previousPrecision, E.tiles.none)}</span>
        <span className="sub">{run.labels} {E.tiles.labels}</span>
      </Tile>
      <Tile label={E.tiles.recall} value={formatPercent(run.recall, E.tiles.none)} />
      <Tile label={E.tiles.classify} value={formatPercent(run.confusion?.accuracy ?? null, E.tiles.none)} />
      <Tile label={E.tiles.cost} value={formatEvalCost(run.costUsd, run.costUnknownCases, COPY.runs.unknown)} />
      <Tile label={E.tiles.latency} value={formatDuration(run.avgLatencyMs)} />
    </div>
  );
}

function Body({ run }: { run: EvalOverview }) {
  return (
    <>
      <RunMeta run={run} />
      {run.gate.problems.length > 0 && (
        <ul className="issues">
          {run.gate.problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      <Tiles run={run} />
      <div className="stack">
        <ConfusionMatrix confusion={run.confusion} />
        <VariantMatrix variants={run.variants} />
        <FieldsPanel fields={run.fields} />
        <TrendPanel trend={run.trend} />
        <ModelsSlot />
        <GoldenSlot />
      </div>
    </>
  );
}

function ModelsSlot() {
  const rows = useQuery(api.evals.byModel);
  if (rows === undefined || rows.length === 0) return null;
  return <ModelsPanel rows={rows} />;
}

export function EmptyState() {
  return (
    <Panel title={E.summary} tabWidth={150}>
      <p>{E.empty}</p>
    </Panel>
  );
}

function Content() {
  const run = useQuery(api.evals.overview);
  if (run === undefined) return <p role="status">{E.loading}</p>;
  if (run === null) return <EmptyState />;
  return <Body run={run} />;
}

export function EvalsPage() {
  return (
    <>
      <h1>{COPY.headings.evals}</h1>
      <p className="lede">{E.lede}</p>
      <Content />
    </>
  );
}
