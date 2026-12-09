import { z } from "zod";
import { CONFIG } from "../config";

export type ScanOutcome =
  | { status: "clean"; sha256: string; detectedType: string }
  | { status: "rejected"; reason: "infected"; signature: string; sha256: string }
  | { status: "rejected"; reason: "type_not_allowed"; detectedType: string; sha256: string }
  | { status: "rejected"; reason: "file_too_large" }
  | { status: "hold"; reason: string; retryAfterSeconds: number | null };

export type ScanClientOptions = {
  baseUrl: string;
  apiKey: string;
  allowedTypes?: readonly string[];
  maxBytes?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

const ResponseSchema = z.object({
  result: z.enum(["clean", "infected"]),
  signature: z.string().nullable(),
  sha256: z.string(),
  detectedType: z.string(),
});

const ErrorSchema = z.object({ error: z.string() });

function retryAfter(res: Response): number | null {
  const value = Number(res.headers.get("retry-after"));
  return Number.isFinite(value) && value > 0 ? value : null;
}

async function errorCode(res: Response): Promise<string> {
  const parsed = ErrorSchema.safeParse(await res.json().catch(() => undefined));
  return parsed.success ? parsed.data.error : `http_${res.status}`;
}

export async function scanFile(bytes: Blob, options: ScanClientOptions): Promise<ScanOutcome> {
  const maxBytes = options.maxBytes ?? CONFIG.limits.maxFileBytes;
  if (bytes.size > maxBytes) return { status: "rejected", reason: "file_too_large" };
  const fetchImpl = options.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(new URL("/v1/scan", options.baseUrl), {
      method: "POST",
      redirect: "error",
      headers: { authorization: `Bearer ${options.apiKey}`, "content-type": "application/octet-stream" },
      body: bytes,
      signal: AbortSignal.timeout(options.timeoutMs ?? CONFIG.limits.scanTimeoutMs),
    });
  } catch (e) {
    const timedOut = e instanceof DOMException && e.name === "TimeoutError";
    return { status: "hold", reason: timedOut ? "client_timeout" : "network_error", retryAfterSeconds: null };
  }
  if (res.status === 413) return { status: "rejected", reason: "file_too_large" };
  if (!res.ok) return { status: "hold", reason: await errorCode(res), retryAfterSeconds: retryAfter(res) };
  const body = ResponseSchema.safeParse(await res.json().catch(() => undefined));
  if (!body.success) return { status: "hold", reason: "bad_response", retryAfterSeconds: null };
  const { result, signature, sha256, detectedType } = body.data;
  if (result === "infected") return { status: "rejected", reason: "infected", signature: signature ?? "unknown", sha256 };
  const allowed: readonly string[] = options.allowedTypes ?? CONFIG.scan.allowedTypes;
  if (!allowed.includes(detectedType)) return { status: "rejected", reason: "type_not_allowed", detectedType, sha256 };
  return { status: "clean", sha256, detectedType };
}

export type ScanDecision = { event: "SCAN_CLEAN" | "SCAN_HOLD" | "QUARANTINE"; verdict: string; message: string | null };

export function decideScan(outcome: ScanOutcome): ScanDecision {
  if (outcome.status === "clean") return { event: "SCAN_CLEAN", verdict: "clean", message: null };
  if (outcome.status === "hold") return { event: "SCAN_HOLD", verdict: `hold:${outcome.reason}`, message: null };
  if (outcome.reason === "infected") {
    return { event: "QUARANTINE", verdict: "infected", message: `Quarantined: malware found (${outcome.signature}).` };
  }
  if (outcome.reason === "type_not_allowed") {
    return {
      event: "QUARANTINE",
      verdict: "type_not_allowed",
      message: `Quarantined: file type ${outcome.detectedType} is not allowed.`,
    };
  }
  return { event: "QUARANTINE", verdict: "file_too_large", message: "Quarantined: file is too large." };
}
