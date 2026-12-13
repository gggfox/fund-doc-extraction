import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import type { FieldDiff, FieldSide, RunSide, VersionKey } from "../lib/compareRuns";
import { VERSION_KEYS } from "../lib/compareRuns";
import { Badge } from "./Badge";
import { COPY } from "./copy";
import { formatTime } from "./format";
import { Panel } from "./kit/Panel";
import { Pill } from "./kit/Pill";
import { shapeClass } from "./kit/Shape";
import { TableBox } from "./kit/TableBox";
import { Tile } from "./kit/Tile";

type Result = FunctionReturnType<typeof api.views.compare>;
type Ok = Extract<Result, { ok: true }>;

const HASH_CHARS = 12;

function sideValue(side: RunSide, key: VersionKey): string {
  const value = side[key];
  if (value === null) return COPY.compare.noHash;
  return key === "promptHash" || key === "schemaHash" ? String(value).slice(0, HASH_CHARS) : String(value);
}

function VersionsTable({ a, b, differing }: { a: RunSide; b: RunSide; differing: VersionKey[] }) {
  return (
    <TableBox label={COPY.compare.versionsHelp}>
      <table>
        <caption className="visually-hidden">{COPY.compare.versions}</caption>
        <thead>
          <tr>
            <th scope="col">{COPY.compare.property}</th>
            <th scope="col">{COPY.compare.runA}</th>
            <th scope="col">{COPY.compare.runB}</th>
            <th scope="col">{COPY.compare.changed}</th>
          </tr>
        </thead>
        <tbody>
          {VERSION_KEYS.map((k) => (
            <tr key={k}>
              <th scope="row">{COPY.compare.keys[k]}</th>
              <td><code>{sideValue(a, k)}</code></td>
              <td><code>{sideValue(b, k)}</code></td>
              <td>{differing.includes(k) ? <Pill tone="review" icon="person">{COPY.compare.changed}</Pill> : <span className="muted">{COPY.compare.same}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableBox>
  );
}

function Cell({ side }: { side: FieldSide | null }) {
  if (!side) return <span className="muted">-</span>;
  return (
    <span className="cmp-cell">
      <span className="fval">{side.value === "" ? COPY.compare.empty : side.value}</span>
      <Badge value={side.status} />
    </span>
  );
}

const kindLabel = (kind: FieldDiff["kind"]): string => {
  switch (kind) {
    case "changed":
      return COPY.compare.kindChanged;
    case "added":
      return COPY.compare.kindAdded;
    case "removed":
      return COPY.compare.kindRemoved;
  }
};

function DiffTable({ diffs }: { diffs: FieldDiff[] }) {
  return (
    <TableBox label={COPY.compare.fieldsHelp}>
      <table>
        <caption className="visually-hidden">{COPY.compare.fields}</caption>
        <thead>
          <tr>
            <th scope="col">{COPY.compare.field}</th>
            <th scope="col">{COPY.compare.runA}</th>
            <th scope="col">{COPY.compare.runB}</th>
            <th scope="col">{COPY.compare.kind}</th>
          </tr>
        </thead>
        <tbody>
          {diffs.map((d) => (
            <tr key={d.path}>
              <th scope="row"><code>{d.path}</code></th>
              <td><Cell side={d.a} /></td>
              <td><Cell side={d.b} /></td>
              <td><Pill tone="bad" icon="alert">{kindLabel(d.kind)}</Pill></td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableBox>
  );
}

function Loaded({ data }: { data: Ok }) {
  const { comparison: c } = data;
  return (
    <>
      <nav aria-label={COPY.detail.breadcrumb} className="crumbs">
        <Link to="/documents/$id" params={{ id: data.jobId }}>{data.filename}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{COPY.headings.compare}</span>
      </nav>
      <h1>{COPY.headings.compare}</h1>
      <p className="lede">{COPY.compare.lede}</p>
      <div className="tiles four">
        <Tile hero label={COPY.compare.fields} value={c.diffs.length}>
          <span className="sub">{c.total} {COPY.compare.summary}</span>
        </Tile>
        <Tile label={COPY.compare.runA} value={<Badge value={c.a.status} />}>
          <span className="sub">{formatTime(c.a.createdAt)}</span>
        </Tile>
        <Tile label={COPY.compare.runB} value={<Badge value={c.b.status} />}>
          <span className="sub">{formatTime(c.b.createdAt)}</span>
        </Tile>
      </div>
      <div className="stack">
        <Panel title={COPY.compare.versions}>
          <VersionsTable a={c.a} b={c.b} differing={c.differing} />
        </Panel>
        <Panel title={COPY.compare.fields}>
          {c.diffs.length === 0 ? <p>{COPY.compare.noDiff}</p> : <DiffTable diffs={c.diffs} />}
          {c.truncated && <p className="muted hint">{COPY.compare.limit}</p>}
        </Panel>
      </div>
    </>
  );
}

export function ComparePage({ a, b }: { a: string; b: string }) {
  const data = useQuery(api.views.compare, { a, b });
  if (data === undefined) return <p role="status">{COPY.compare.loading}</p>;
  if (!data.ok) {
    return (
      <>
        <h1>{COPY.headings.compare}</h1>
        <p role="alert" className="error">{COPY.compare.errors[data.error]}</p>
        <Link className={shapeClass("cut", true, "btn")} to="/runs">{COPY.headings.runs}</Link>
      </>
    );
  }
  return <Loaded data={data} />;
}
