import type { DocStatus } from "./docStatus";

export const SOURCE_FILE_PATH = "/documents/source";

const NOT_SCANNED = new Set<DocStatus>(["uploaded", "scanning", "scan_hold", "quarantined"]);

export function sourceViewable(job: { status: DocStatus; pageCount?: number | undefined }): boolean {
  return !NOT_SCANNED.has(job.status) && job.pageCount !== undefined;
}

export function sourceFileUrl(siteUrl: string, jobId: string): string {
  const url = new URL(SOURCE_FILE_PATH, siteUrl);
  url.searchParams.set("job", jobId);
  return url.href;
}
