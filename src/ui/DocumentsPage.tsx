import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { CONFIG } from "../config";
import type { Id } from "../../convex/_generated/dataModel";
import { api } from "../../convex/_generated/api";
import { Badge } from "./Badge";
import { COPY } from "./copy";
import { formatTime } from "./format";

export function DocumentsPage() {
  const jobs = useQuery(api.jobs.list);
  function content() {
    if (jobs === undefined) return <p role="status">Loading...</p>;
    if (jobs.length === 0) return <p>No documents yet. Upload a PDF to start.</p>;
    return (
      <div className="table-wrap">
        <table>
          <caption className="visually-hidden">Documents</caption>
          <thead>
            <tr>
              <th scope="col">File</th>
              <th scope="col">Status</th>
              <th scope="col">Type</th>
              <th scope="col">Created</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j._id}>
                <th scope="row">
                  <Link to="/documents/$id" params={{ id: j._id }}>{j.filename}</Link>
                </th>
                <td><Badge value={j.status} /></td>
                <td>{j.docType ?? "-"}</td>
                <td>{formatTime(j._creationTime)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <>
      <h1>{COPY.headings.documents}</h1>
      <UploadForm />
      {content()}
    </>
  );
}

function UploadForm() {
  const generateUploadUrl = useMutation(api.jobs.generateUploadUrl);
  const register = useMutation(api.jobs.register);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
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
      await register({ storageId, filename: file.name });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card upload">
      <label htmlFor="pdf-upload">{COPY.upload.label}</label>
      <input
        id="pdf-upload"
        type="file"
        accept="application/pdf"
        disabled={busy}
        aria-describedby={error ? "upload-error" : undefined}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
          e.target.value = "";
        }}
      />
      {busy && <p role="status">Uploading...</p>}
      {error && <p id="upload-error" role="alert" className="error">{error}</p>}
    </div>
  );
}
