import { createActor, fromPromise, waitFor } from "xstate";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import { checkFile, uploadMachine } from "../src/lib/uploadMachine";

const pdf = { name: "a.pdf", size: 10, type: "application/pdf" };

function actorWith(send: () => Promise<{ jobId: string; deduped: boolean }>) {
  const actor = createActor(uploadMachine.provide({ actors: { send: fromPromise(send) } }));
  actor.start();
  return actor;
}

describe("uploadMachine", () => {
  it("rejects a file that is too large or not a PDF", () => {
    expect(checkFile({ ...pdf, size: CONFIG.limits.maxFileBytes + 1 })?.code).toBe("too_large");
    expect(checkFile({ ...pdf, type: "image/png" })?.code).toBe("not_pdf");
    expect(checkFile(pdf)).toBeNull();
  });

  it("fails fast on a rejected file and does not upload", () => {
    const actor = actorWith(() => Promise.reject(new Error("must not run")));
    actor.send({ type: "PICK", file: { ...pdf, type: "text/plain" } });
    expect(actor.getSnapshot().value).toBe("failed");
    expect(actor.getSnapshot().context.error?.code).toBe("not_pdf");
  });

  it("goes idle, uploading, done and keeps the result", async () => {
    const actor = actorWith(() => Promise.resolve({ jobId: "j1", deduped: false }));
    expect(actor.getSnapshot().value).toBe("idle");
    actor.send({ type: "PICK", file: pdf });
    expect(actor.getSnapshot().value).toBe("uploading");
    const done = await waitFor(actor, (s) => s.matches("done"));
    expect(done.context.result).toEqual({ jobId: "j1", deduped: false });
  });

  it("reports an upload error and allows a new pick", async () => {
    const actor = actorWith(() => Promise.reject(new Error("boom")));
    actor.send({ type: "PICK", file: pdf });
    const failed = await waitFor(actor, (s) => s.matches("failed"));
    expect(failed.context.error).toEqual({ code: "failed", message: "boom" });
    actor.send({ type: "PICK", file: pdf });
    expect(actor.getSnapshot().value).toBe("uploading");
  });

  it("resets to idle", () => {
    const actor = actorWith(() => Promise.resolve({ jobId: "j", deduped: true }));
    actor.send({ type: "PICK", file: { ...pdf, size: CONFIG.limits.maxFileBytes + 1 } });
    actor.send({ type: "RESET" });
    expect(actor.getSnapshot().value).toBe("idle");
    expect(actor.getSnapshot().context.error).toBeNull();
  });
});
