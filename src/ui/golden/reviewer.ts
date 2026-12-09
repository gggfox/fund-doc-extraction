import { useSyncExternalStore } from "react";

const KEY = "reviewer-name";
const listeners = new Set<() => void>();

function read(): string {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

let current: string | null = null;

function snapshot(): string {
  current ??= read();
  return current;
}

export function setReviewer(name: string): void {
  current = name;
  try {
    window.localStorage.setItem(KEY, name);
  } catch {
    current = name;
  }
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useReviewer(): string {
  return useSyncExternalStore(subscribe, snapshot, () => "");
}
