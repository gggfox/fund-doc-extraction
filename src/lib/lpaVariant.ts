import { CONFIG } from "../config";
import type { PageFooter } from "./types";

export const FORM_VARIANTS = ["form_a", "form_b", "form_c", "form_d"] as const;
export type KnownVariant = (typeof FORM_VARIANTS)[number];

export const ALL_VARIANTS = [...FORM_VARIANTS, "unknown"] as const;
export type FormVariant = (typeof ALL_VARIANTS)[number];

export const UNKNOWN_VARIANT_CODE = "unknown_form_variant";

export function isFormVariant(s: string): s is FormVariant {
  return ALL_VARIANTS.some((v) => v === s);
}

export const VARIANT_PATTERNS: Record<KnownVariant, RegExp> = {
  form_a: /\bform\s+lpa-?a\b/i,
  form_b: /\bb-lpa\s*\d{4}\b/i,
  form_c: /\blp\s+agreement\s+form\s+c\b/i,
  form_d: /\bfund\s+form\s+d-?\d+\b/i,
};

const DASHES = /[\u2010-\u2015\u2212]/g;
const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff]/g;

export function normalizeFooter(text: string): string {
  return text.normalize("NFKC").replace(INVISIBLE, "").replace(DASHES, "-").replace(/\s+/g, " ");
}

export type VariantDetection = { variant: FormVariant; pages: number };

const UNKNOWN: VariantDetection = { variant: "unknown", pages: 0 };

export function detectVariant(footers: readonly PageFooter[]): VariantDetection {
  const { maxFooterChars, maxPages } = CONFIG.limits;
  const pagesBy = new Map<KnownVariant, number>();
  for (const f of footers.slice(0, maxPages)) {
    const text = normalizeFooter(f.text.slice(0, maxFooterChars));
    for (const v of FORM_VARIANTS) {
      if (VARIANT_PATTERNS[v].test(text)) pagesBy.set(v, (pagesBy.get(v) ?? 0) + 1);
    }
  }
  const [first, ...rest] = [...pagesBy];
  if (!first || rest.length > 0) return UNKNOWN;
  return { variant: first[0], pages: first[1] };
}
