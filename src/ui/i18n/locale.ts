import { useSyncExternalStore } from "react";

export const LOCALES = ["en", "es"] as const;
export type Locale = (typeof LOCALES)[number];

export const INTL_TAG: Record<Locale, string> = { en: "en-US", es: "es-MX" };
export const LOCALE_NAME: Record<Locale, string> = { en: "English", es: "Español" };

const KEY = "locale";
let current: Locale = "en";
const listeners = new Set<() => void>();

export function isLocale(value: unknown): value is Locale {
  return LOCALES.some((l) => l === value);
}

export function detectLocale(stored: string | null, languages: readonly string[]): Locale {
  if (isLocale(stored)) return stored;
  const first = languages[0]?.toLowerCase() ?? "en";
  return first.startsWith("es") ? "es" : "en";
}

function emit(): void {
  if (typeof document !== "undefined") document.documentElement.lang = current;
  for (const l of listeners) l();
}

function readStored(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function initLocale(): void {
  const stored = readStored();
  const languages = window.navigator.languages.length > 0 ? window.navigator.languages : [window.navigator.language];
  current = detectLocale(stored, languages);
  emit();
}

export function setLocale(next: Locale): void {
  current = next;
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    if (typeof document !== "undefined") document.documentElement.dataset["prefs"] = "session";
  }
  emit();
}

export const getLocale = (): Locale => current;

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const useLocale = (): Locale => useSyncExternalStore(subscribe, getLocale, () => "en");
