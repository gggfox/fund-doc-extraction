import { z } from "zod";
import { CONFIG } from "../config";
import type { Env } from "./env";
import { PROMPT_VERSIONS } from "./versions";

export type EventFields = Record<string, unknown>;
export const WideEventSchema = z.looseObject({
  timestamp: z.string(),
  kind: z.literal("job"),
  event: z.enum(["pipeline_step", "document_run", "packet_split"]),
  request_id: z.string(),
  service: z.string(),
  environment: z.string(),
  commit_hash: z.string(),
  prompt_version: z.string(),
  duration_ms: z.number(),
  outcome: z.enum(["success", "error"]),
});
export type WideEvent = z.infer<typeof WideEventSchema>;

export type Sink = (event: WideEvent) => Promise<void>;

export type EventBase = {
  event: WideEvent["event"];
  requestId: string;
  env: Pick<Env, "ENVIRONMENT" | "COMMIT_HASH">;
  startMs: number;
  nowMs: () => number;
};

export type Enricher = (fields: EventFields) => void;

const SERVICE = "fund-doc-extraction";

function errorFields(e: unknown): EventFields {
  const err = e instanceof Error ? e : new Error(String(e));
  return {
    error: {
      type: err.name,
      message: err.message.slice(0, CONFIG.limits.eventErrorChars),
      retriable: true,
    },
  };
}

export function buildEvent(base: EventBase, fields: EventFields, error?: unknown): WideEvent {
  return {
    ...fields,
    ...(error === undefined ? {} : errorFields(error)),
    timestamp: new Date(base.startMs).toISOString(),
    kind: "job",
    event: base.event,
    request_id: base.requestId,
    service: SERVICE,
    environment: base.env.ENVIRONMENT,
    commit_hash: base.env.COMMIT_HASH,
    prompt_version: PROMPT_VERSIONS,
    duration_ms: base.nowMs() - base.startMs,
    outcome: error === undefined ? "success" : "error",
  };
}

export async function instrument<T>(
  base: Omit<EventBase, "startMs" | "nowMs"> & { nowMs?: () => number },
  initial: EventFields,
  sink: Sink,
  run: (enrich: Enricher) => Promise<T>,
): Promise<T> {
  const nowMs = base.nowMs ?? Date.now;
  const full: EventBase = { ...base, nowMs, startMs: nowMs() };
  const fields: EventFields = { ...initial };
  const enrich: Enricher = (f) => Object.assign(fields, f);
  let failure: unknown;
  try {
    return await run(enrich);
  } catch (e) {
    failure = e ?? new Error("Unknown error");
    throw e;
  } finally {
    await sink(buildEvent(full, fields, failure)).catch(() => undefined);
  }
}

type FetchFn = typeof fetch;

function jobIdOf(event: WideEvent): string {
  const job = event["job"];
  if (typeof job === "object" && job !== null && "id" in job && typeof job.id === "string") return job.id;
  return event.request_id;
}

export function posthogSink(env: Env, fetchFn: FetchFn = fetch, log: (line: string) => void = console.log): Sink {
  return async (event) => {
    const key = env.POSTHOG_API_KEY;
    if (!key) {
      log(JSON.stringify(event));
      return;
    }
    try {
      const res = await fetchFn(`${env.POSTHOG_HOST}/capture/`, {
        method: "POST",
        signal: AbortSignal.timeout(CONFIG.limits.eventTimeoutMs),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: key,
          event: event.event,
          distinct_id: jobIdOf(event),
          timestamp: event.timestamp,
          properties: { ...event, $process_person_profile: false },
        }),
      });
      if (!res.ok) log(JSON.stringify({ event: "wide_event_send_failed", status_code: res.status }));
    } catch (e) {
      log(JSON.stringify({ event: "wide_event_send_failed", error: e instanceof Error ? e.name : "unknown" }));
    }
  };
}

export const verifyModelFields = (configured: string, served: string) => ({ models: { verify: configured, verify_served: served } });
