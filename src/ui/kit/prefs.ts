import { useSyncExternalStore } from "react";

export type Mode = "dark" | "light";
type Prefs = { mode: Mode; paused: boolean };

const KEY = "display-prefs";
let prefs: Prefs = { mode: "dark", paused: false };
const listeners = new Set<() => void>();

function apply(): void {
  document.documentElement.dataset["mode"] = prefs.mode;
  document.documentElement.dataset["motion"] = prefs.paused ? "off" : "on";
}

function emit(): void {
  apply();
  for (const l of listeners) l();
}

export function initPrefs(): void {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "null");
    if (raw && typeof raw === "object") {
      const mode = "mode" in raw && raw.mode === "light" ? "light" : "dark";
      const paused = "paused" in raw && raw.paused === true;
      prefs = { mode, paused };
    }
  } catch {
    prefs = { mode: "dark", paused: false };
  }
  emit();
  document.documentElement.dataset["ready"] = "true";
}

function update(next: Prefs): void {
  prefs = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    window.document.documentElement.dataset["prefs"] = "session";
  }
  emit();
}

export const toggleMode = (): void => update({ ...prefs, mode: prefs.mode === "light" ? "dark" : "light" });
export const togglePaused = (): void => update({ ...prefs, paused: !prefs.paused });

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const useMode = (): Mode => useSyncExternalStore(subscribe, () => prefs.mode, () => "dark");
export const usePaused = (): boolean => useSyncExternalStore(subscribe, () => prefs.paused, () => false);

const REDUCED = "(prefers-reduced-motion: reduce)";
const subscribeReduced = (cb: () => void): (() => void) => {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

export function useMotionOff(): boolean {
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCED).matches, () => false);
  return reduced || usePaused();
}
