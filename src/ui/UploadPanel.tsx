import { useMutation, useQuery } from "convex/react";
import { useMachine } from "@xstate/react";
import { useId, useMemo, useRef } from "react";
import { fromPromise } from "xstate";
import { z } from "zod";
import { canRescan, statusKey } from "../lib/scanFault";
import { uploadMachine, type UploadError } from "../lib/uploadMachine";
import { api } from "../../convex/_generated/api";
import { COPY } from "./copy";
import { isJobId, isStorageId } from "./ids";
import { Badge } from "./Badge";
import { RetryButton } from "./RetryButton";
import { Icon } from "./kit/Icons";
import { Shape, shapeClass } from "./kit/Shape";

const UploadReply = z.object({ storageId: z.string() });

function errorText(error: UploadError): string {
  switch (error.code) {
    case "too_large":
      return COPY.upload.tooLarge;
    case "not_pdf":
      return COPY.upload.notPdf;
    case "failed":
      return error.message;
  }
}

function scanText(status: string, errorCode: string | undefined): string {
  const notes: Record<string, string> = COPY.upload.scanNote;
  return notes[statusKey(status, errorCode)] ?? COPY.upload.scanNote.clear;
}

function ScanNote({ jobId, deduped }: { jobId: string; deduped: boolean }) {
  const job = useQuery(api.jobs.get, isJobId(jobId) ? { jobId } : "skip");
  if (!job) return null;
  return (
    <div className="scan-note" role="status">
      <span className="fname" title={job.filename}>{job.filename}</span>
      <Badge value={job.status} errorCode={job.errorCode} />
      <span className="muted">{deduped && !canRescan(job.status) ? COPY.upload.deduped : scanText(job.status, job.errorCode)}</span>
      {canRescan(job.status) && <RetryButton jobId={job._id} filename={job.filename} rescan />}
    </div>
  );
}

export function UploadPanel() {
  const generateUploadUrl = useMutation(api.jobs.generateUploadUrl);
  const register = useMutation(api.jobs.register);
  const deps = useRef({ generateUploadUrl, register });
  deps.current = { generateUploadUrl, register };
  const machine = useMemo(
    () =>
      uploadMachine.provide({
        actors: {
          send: fromPromise(async ({ input }) => {
            const { file } = input;
            if (!(file instanceof Blob)) throw new Error("No file.");
            const res = await fetch(await deps.current.generateUploadUrl(), {
              method: "POST",
              headers: { "Content-Type": file.type },
              body: file,
            });
            const reply = UploadReply.parse(await res.json());
            if (!isStorageId(reply.storageId)) throw new Error("Upload failed.");
            return deps.current.register({ storageId: reply.storageId, filename: input.file.name });
          }),
        },
      }),
    [],
  );
  const [snap, send] = useMachine(machine);
  const labelId = useId();
  const hintId = useId();
  const errorId = useId();
  const busy = snap.matches("uploading");
  const { error, result } = snap.context;
  return (
    <div>
      <Shape as="label" kind="cut" className="upload-zone" aria-busy={busy}>
        <span className={shapeClass("cut", false, "btn primary")}>
          <Icon name="upload" />
          {busy ? COPY.upload.uploading : COPY.upload.panel}
        </span>
        <span id={labelId} className="visually-hidden">
          {COPY.upload.label}
        </span>
        <span id={hintId} className="hint">
          {COPY.upload.hint}
        </span>
        <input
          type="file"
          accept="application/pdf"
          disabled={busy}
          aria-labelledby={labelId}
          aria-describedby={error ? `${hintId} ${errorId}` : hintId}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) send({ type: "PICK", file });
            e.target.value = "";
          }}
        />
      </Shape>
      {busy && (
        <p role="status" className="muted">
          {COPY.upload.uploading}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="error">
          {errorText(error)}
        </p>
      )}
      {result && <ScanNote jobId={result.jobId} deduped={result.deduped} />}
    </div>
  );
}
