import { getLocale, INTL_TAG, type Locale } from "./i18n/locale";

const tag = (locale: Locale | undefined): string => INTL_TAG[locale ?? getLocale()];

export function formatTime(ms: number, locale?: Locale): string {
  return new Intl.DateTimeFormat(tag(locale), { dateStyle: "medium", timeStyle: "short" }).format(ms);
}

export function formatClock(ms: number, locale?: Locale): string {
  return new Intl.DateTimeFormat(tag(locale), { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(ms);
}

export function formatConfidence(c: number, locale?: Locale): string {
  return new Intl.NumberFormat(tag(locale), { style: "percent", maximumFractionDigits: 0 }).format(c);
}

export function formatPercent(n: number | null, fallback: string, locale?: Locale): string {
  if (n === null) return fallback;
  return new Intl.NumberFormat(tag(locale), { style: "percent", maximumFractionDigits: 1 }).format(n);
}

export function formatNumber(n: number, locale?: Locale): string {
  return new Intl.NumberFormat(tag(locale)).format(n);
}

export function formatUsd(n: number, locale?: Locale): string {
  return new Intl.NumberFormat(tag(locale), { style: "currency", currency: "USD", minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(n);
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}
