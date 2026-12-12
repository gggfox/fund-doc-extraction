import { COPY } from "../copy";
import { Badge } from "../Badge";
import { formatTime } from "../format";
import { shapeClass } from "../kit/Shape";

export type JobItem = { _id: string; filename: string; status: string; docType?: string | undefined; formVariant?: string | undefined; _creationTime: number };

export function JobList({ jobs, selected, onSelect }: { jobs: JobItem[]; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <ul className="job-grid" aria-label={COPY.pipeline.jobs}>
      {jobs.map((j) => (
        <li key={j._id}>
          <button
            type="button"
            className={shapeClass("cut", true, "job")}
            aria-pressed={j._id === selected}
            onClick={() => onSelect(j._id)}
          >
            <span className="name">{j.filename}</span>
            <span className="meta">
              <Badge value={j.status} />
              {j.docType && <span>{j.docType}</span>}
              {j.formVariant && <span>{j.formVariant}</span>}
              <span>{formatTime(j._creationTime)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
