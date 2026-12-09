import { useQuery } from "convex/react";
import { useState } from "react";
import { reviewItems } from "../lib/reviewQueue";
import { parseIssues } from "../lib/types";
import { api } from "../../convex/_generated/api";
import { COPY } from "./copy";
import { Panel } from "./kit/Panel";
import { JobList } from "./pipeline/JobList";
import { ReviewWorkspace } from "./review/ReviewWorkspace";

export function ReviewPage() {
  const jobs = useQuery(api.jobs.list);
  const [selected, setSelected] = useState<string | null>(null);
  if (jobs === undefined) return <p role="status">{COPY.review.loading}</p>;
  const queue = jobs.filter((j) => j.status === "needs_review" && reviewItems(j.fields, parseIssues(j.issues)).length > 0);
  const chosen = queue.find((j) => j._id === selected) ?? queue[0];
  return (
    <>
      <h1>{COPY.headings.review}</h1>
      <p className="lede">{COPY.review.lede}</p>
      {queue.length === 0 && <p>{COPY.review.empty}</p>}
      {chosen && (
        <div className="stack">
          <Panel title={COPY.review.queue} tabWidth={260}>
            <JobList jobs={queue} selected={chosen._id} onSelect={setSelected} />
          </Panel>
          <ReviewWorkspace key={chosen._id} job={chosen} />
        </div>
      )}
    </>
  );
}
