import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import { COPY } from "../copy";
import { Panel } from "../kit/Panel";
import { LogFilters, type Filters } from "./LogFilters";
import { LogModal } from "./LogModal";
import { LogTable } from "./LogTable";
import { StepFacts, type LogRow } from "./StepFacts";

const EVERYTHING: Filters = { errorsOnly: false, step: undefined, range: "all", since: 0 };

function Logs() {
  const [filters, setFilters] = useState(EVERYTHING);
  const [open, setOpen] = useState<LogRow | null>(null);
  const { errorsOnly, step, since } = filters;
  const found = useQuery(api.stepLogs.recent, { since, errorsOnly, ...(step === undefined ? {} : { step }) });
  return (
    <Panel title={COPY.logs.panel}>
      <LogFilters value={filters} onChange={setFilters} />
      {found === undefined && <p role="status">{COPY.logs.loading}</p>}
      {found?.rows.length === 0 && <p>{COPY.logs.empty}</p>}
      {found && found.rows.length > 0 && <LogTable rows={found.rows} onOpen={setOpen} />}
      {found?.limitReached && <p className="muted hint">{COPY.logs.limit(found.limit)}</p>}
      {open && (
        <LogModal title={COPY.logs.title(COPY.steps[open.step])} filename={open.filename} onClose={() => setOpen(null)}>
          <StepFacts row={open} />
        </LogModal>
      )}
    </Panel>
  );
}

export function LogsPage() {
  const me = useQuery(api.users.me);
  return (
    <>
      <h1>{COPY.headings.logs}</h1>
      <p className="lede">{COPY.logs.lede}</p>
      {me === undefined && <p role="status">{COPY.logs.loading}</p>}
      {me && (me.role === "admin" ? <Logs /> : <p>{COPY.logs.adminOnly}</p>)}
    </>
  );
}
