const HOLD_CODE = /\bhold:[a-z_]+/;

export type ScanFault = "unauthorized" | "unavailable";

export function errorCodeOf(message: string): string | undefined {
  return HOLD_CODE.exec(message)?.[0];
}

export function scanFaultOf(errorCode: string | undefined): ScanFault | null {
  if (!errorCode?.startsWith("hold:")) return null;
  return errorCode === "hold:unauthorized" ? "unauthorized" : "unavailable";
}

export function canRescan(status: string): boolean {
  return status === "quarantined" || status === "scan_hold";
}

export function statusKey(status: string, errorCode: string | undefined): string {
  const fault = status === "quarantined" ? scanFaultOf(errorCode) : null;
  return fault ? `scan_${fault}` : status;
}
