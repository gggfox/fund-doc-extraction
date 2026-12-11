import { CONFIG } from "../config";
import type { KnownVariant } from "./lpaVariant";

export type FeeBasis = "committed_capital" | "invested_capital" | "nav" | "other";
export type SectionRef = { topic: string; heading: string };
export type VariantProfile = {
  layout: string;
  sections: readonly SectionRef[];
  allowedBases: readonly FeeBasis[];
  maxFeeSteps: number;
  mfnExpected: boolean;
};

export const VARIANT_PROFILES: Record<KnownVariant, VariantProfile> = {
  form_a: {
    layout: "Short form. One fee clause. The fee often moves to a lower rate when the Investment Period ends.",
    sections: [
      { topic: "management fee", heading: "1.1 Management Fee" },
      { topic: "carried interest and hurdle", heading: "1.2 Distributions" },
    ],
    allowedBases: ["committed_capital", "invested_capital"],
    maxFeeSteps: 3,
    mfnExpected: false,
  },
  form_b: {
    layout: "Fee terms are in numbered articles. The fee has one rate or one step-down.",
    sections: [
      { topic: "management fee", heading: "Article 5 Management Fee" },
      { topic: "carried interest and hurdle", heading: "Article 6 Distributions" },
      { topic: "side letters", heading: "Article 12 Side Letters" },
    ],
    allowedBases: ["committed_capital"],
    maxFeeSteps: 2,
    mfnExpected: false,
  },
  form_c: {
    layout: "Long form. Fee rates are in a schedule table. The text points to the schedule.",
    sections: [
      { topic: "management fee rates", heading: "Schedule 2 Fee Schedule" },
      { topic: "carried interest and hurdle", heading: "Section 8 Waterfall" },
      { topic: "most favored nation", heading: "Section 14 Side Letters and MFN" },
    ],
    allowedBases: ["committed_capital", "invested_capital", "nav"],
    maxFeeSteps: 4,
    mfnExpected: true,
  },
  form_d: {
    layout: "Fund form with defined terms. The fee refers to defined terms in the definitions section.",
    sections: [
      { topic: "defined terms", heading: "Section 1 Definitions" },
      { topic: "management fee", heading: "Section 7 Fees and Expenses" },
      { topic: "carried interest and hurdle", heading: "Section 9 Allocations" },
      { topic: "most favored nation", heading: "Section 15 Investor Rights" },
    ],
    allowedBases: ["invested_capital", "nav"],
    maxFeeSteps: 3,
    mfnExpected: true,
  },
};

export function variantHint(variant: string | undefined): string {
  const profile = Object.entries(VARIANT_PROFILES).find(([k]) => k === variant)?.[1];
  if (!profile) return "";
  const sections = profile.sections
    .slice(0, CONFIG.limits.maxVariantSections)
    .map((s) => `  - ${s.topic}: "${s.heading}"`)
    .join("\n");
  return `\nForm layout hint for this form variant (${variant}):\n- ${profile.layout}\n- Where to look:\n${sections}\n- This hint helps you find the text. Report only what the document states.`.slice(
    0,
    CONFIG.limits.maxVariantHintChars,
  );
}
