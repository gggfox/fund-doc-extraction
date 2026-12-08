import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { CONFIG } from "../config";
import { collectFields } from "../lib/verify";
import type { Issue } from "../lib/types";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

export function App() {
  const jobs = useQuery(api.jobs.list);
  const generateUploadUrl = useMutation(api.jobs.generateUploadUrl);
  const register = useMutation(api.jobs.register);
  const [selected, setSelected] = useState<Id<"jobs"> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File) {
    setError(null);
    if (file.size > CONFIG.limits.maxFileBytes) return setError("File is too large.");
    setBusy(true);
    try {
      const res = await fetch(await generateUploadUrl(), {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      const { jobId } = await register({ storageId, filename: file.name });
      setSelected(jobId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <h1>Document extraction</h1>
      <input
        type="file"
        accept="application/pdf"
        disabled={busy}
        onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])}
      />
      {error && <p className="error">{error}</p>}
      <div className="layout">
        <ul>
          {jobs?.map((j) => (
            <li key={j._id}>
              <button onClick={() => setSelected(j._id)} aria-current={j._id === selected}>
                {j.filename} <span className={`badge ${j.status}`}>{j.status}</span>
              </button>
            </li>
          ))}
        </ul>
        {selected && <JobDetail jobId={selected} />}
      </div>
    </main>
  );
}

function JobDetail({ jobId }: { jobId: Id<"jobs"> }) {
  const job = useQuery(api.jobs.get, { jobId });
  if (!job) return <section>Loading...</section>;
  const issues = (job.issues ?? []) as Issue[];
  const issuesByPath = new Map<string, Issue[]>();
  for (const i of issues) issuesByPath.set(i.path, [...(issuesByPath.get(i.path) ?? []), i]);
  const fields = collectFields(job.fields);
  const classification = job.classification as { confidence: number } | undefined;

  return (
    <section>
      <h2>{job.filename}</h2>
      <p>
        Status: <span className={`badge ${job.status}`}>{job.status}</span> | Stage: {job.stage ?? "none"} | Cost: ${(job.usage?.costUsd ?? 0).toFixed(4)}
      </p>
      {job.error && <p className="error">{job.error}</p>}
      {job.docType && (
        <p>
          Document type: <strong>{job.docType}</strong>
          {classification && ` (confidence ${classification.confidence})`}
        </p>
      )}
      {issues.length > 0 && (
        <ul className="issues">
          {issues.map((i, n) => (
            <li key={n}>
              {i.path}: {i.message}
            </li>
          ))}
        </ul>
      )}
      {fields.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Field</th>
              <th>Value</th>
              <th>Status</th>
              <th>Conf.</th>
              <th>Evidence</th>
              <th>Checks</th>
            </tr>
          </thead>
          <tbody>
            {fields.map(([path, f]) => (
              <tr key={path}>
                <td>{path}</td>
                <td>{f.value === null ? "-" : typeof f.value === "string" ? f.value : JSON.stringify(f.value)}</td>
                <td>{f.status}</td>
                <td>{f.confidence}</td>
                <td>{f.evidence ? `"${f.evidence.quote}" (page ${f.evidence.page})` : "-"}</td>
                <td>{issuesByPath.has(path) ? "FAIL" : "ok"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
