import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import { humanCountFor } from "../../lib/pipelineGraph";
import type { Stage } from "../../lib/stageNames";
import { COPY } from "../copy";
import { Panel } from "../kit/Panel";
import { Tile } from "../kit/Tile";
import { PipelineStepModal } from "../logs/PipelineStepModal";
import { UploadPanel } from "../UploadPanel";
import { JobList } from "./JobList";
import { PipelineGraph } from "./PipelineGraph";

type Props = { selected: string | undefined; onSelect: (id: string) => void };

function GraphPanel({ job }: { job: Doc<"jobs"> }) {
  const view = useQuery(api.progress.forJob, { jobId: job._id });
  const isAdmin = useQuery(api.users.me)?.role === "admin";
  const [open, setOpen] = useState<Stage | null>(null);
  if (view === undefined) return <p role="status">{COPY.pipeline.loading}</p>;
  if (view === null) return <p>{COPY.pipeline.noJob}</p>;
  return (
    <>
      <PipelineGraph view={view} humanCount={humanCountFor(job.status, job.issues)} onOpenStep={isAdmin ? setOpen : null} />
      {open && <PipelineStepModal jobId={job._id} filename={job.filename} step={open} onClose={() => setOpen(null)} />}
    </>
  );
}

const count = (jobs: Doc<"jobs">[], statuses: string[]) => jobs.filter((j) => statuses.includes(j.status)).length;

type Jobs = Doc<"jobs">[] | undefined;

function Tiles({ jobs, running }: { jobs: Jobs; running: number }) {
  const dedupe = jobs ? jobs.reduce((n, j) => n + (j.dedupeHits ?? 0), 0) : 0;
  return (
    <div className="tiles pipeline-tiles">
      <Tile hero label={COPY.pipeline.tiles.running} value={running}>
        <span className="sub">{COPY.pipeline.tiles.scope}</span>
      </Tile>
      <Tile label={COPY.pipeline.tiles.review} value={jobs ? count(jobs, ["needs_review"]) : 0} />
      <Tile label={COPY.pipeline.tiles.held} value={jobs ? count(jobs, ["scan_hold", "quarantined"]) : 0} />
      <Tile label={COPY.pipeline.tiles.failed} value={jobs ? count(jobs, ["failed"]) : 0} />
      <Tile label={COPY.pipeline.summary.dedupe} value={dedupe} />
    </div>
  );
}

function JobsPanel({ jobs, selected, onSelect }: { jobs: Jobs; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <Panel title={COPY.pipeline.jobs}>
      {jobs === undefined && <p role="status">{COPY.pipeline.loading}</p>}
      {jobs?.length === 0 && <p>{COPY.pipeline.jobsEmpty}</p>}
      {jobs && jobs.length > 0 && <JobList jobs={jobs} selected={selected} onSelect={onSelect} />}
    </Panel>
  );
}

export function PipelinePage({ selected, onSelect }: Props) {
  const jobs = useQuery(api.jobs.list);
  const active = useQuery(api.progress.active);
  const chosen = jobs?.find((j) => j._id === selected) ?? jobs?.find((j) => j._id === active?.[0]?.jobId) ?? jobs?.[0];
  const title = chosen ? `${COPY.pipeline.graph}: ${chosen.filename}` : COPY.pipeline.graph;
  return (
    <>
      <h1>{COPY.headings.pipeline}</h1>
      <p className="lede">{COPY.pipeline.lede}</p>
      <Tiles jobs={jobs} running={active?.length ?? 0} />
      <div className="stack">
        <Panel title={COPY.upload.panel}>
          <UploadPanel />
        </Panel>
        <JobsPanel jobs={jobs} selected={chosen?._id ?? null} onSelect={onSelect} />
        <Panel title={title} tabWidth={420}>
          {chosen ? <GraphPanel key={chosen._id} job={chosen} /> : <p>{COPY.pipeline.noJob}</p>}
        </Panel>
      </div>
    </>
  );
}
