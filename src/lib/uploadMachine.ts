import { assign, fromPromise, setup } from "xstate";
import { CONFIG } from "../config";

export type UploadFile = { name: string; size: number; type: string };
export type UploadResult = { jobId: string; deduped: boolean };
export type UploadErrorCode = "too_large" | "not_pdf" | "failed";
export type UploadError = { code: UploadErrorCode; message: string };

export type UploadContext = { file: UploadFile | null; result: UploadResult | null; error: UploadError | null };
export type UploadEvent = { type: "PICK"; file: UploadFile } | { type: "RESET" };

const sampleEvent = (): UploadEvent => ({ type: "RESET" });
const EMPTY: UploadContext = { file: null, result: null, error: null };

export function checkFile(file: UploadFile): UploadError | null {
  if (file.size > CONFIG.limits.maxFileBytes) return { code: "too_large", message: "File is too large." };
  if (file.type !== "application/pdf") return { code: "not_pdf", message: "Only PDF files are allowed." };
  return null;
}

const onPick = [
  { guard: "fileRejected", target: "failed", actions: "rejectFile" },
  { target: "uploading", actions: "rememberFile" },
] as const;

export const uploadMachine = setup({
  types: { context: EMPTY, events: sampleEvent() },
  actors: {
    send: fromPromise<UploadResult, { file: UploadFile }>(async () => {
      throw new Error("No upload actor was provided.");
    }),
  },
  guards: {
    fileRejected: ({ event }) => event.type === "PICK" && checkFile(event.file) !== null,
  },
  actions: {
    rememberFile: assign(({ event }) => (event.type === "PICK" ? { file: event.file, result: null, error: null } : {})),
    rejectFile: assign(({ event }) =>
      event.type === "PICK" ? { file: event.file, result: null, error: checkFile(event.file) } : {},
    ),
    reset: assign(() => EMPTY),
  },
}).createMachine({
  id: "upload",
  initial: "idle",
  context: EMPTY,
  states: {
    idle: { on: { PICK: onPick } },
    uploading: {
      invoke: {
        src: "send",
        input: ({ context }) => ({ file: context.file ?? { name: "", size: 0, type: "" } }),
        onDone: { target: "done", actions: assign(({ event }) => ({ result: event.output })) },
        onError: {
          target: "failed",
          actions: assign(({ event }) => ({
            error: { code: "failed" as const, message: event.error instanceof Error ? event.error.message : String(event.error) },
          })),
        },
      },
    },
    done: { on: { PICK: onPick, RESET: { target: "idle", actions: "reset" } } },
    failed: { on: { PICK: onPick, RESET: { target: "idle", actions: "reset" } } },
  },
});
