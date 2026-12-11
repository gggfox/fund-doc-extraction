import type { z } from "zod";
import type { DocType, Issue } from "./types";
import { W9Schema, W9_INSTRUCTIONS, W9_PROMPT_VERSION } from "./schemas/w9";
import { LPA_INSTRUCTIONS, LPA_KEYWORDS, LPA_PROMPT_VERSION, LpaFeeTermsSchema } from "./schemas/lpa";
import { W9_KEYWORDS } from "./schemas/w9";
import { lpaRules } from "./lpaRules";
import type { FormVariant } from "./lpaVariant";
import { variantHint } from "./lpaVariantProfiles";

export type DocTypeDef = {
  schema: z.ZodType;
  instructions: string;
  promptVersion: string;
  keywords: string[];
  enabled: boolean;
  rules: (doc: unknown, variant?: FormVariant) => Issue[];
};

export function variantInstructions(docType: DocType, instructions: string, variant: FormVariant | undefined): string {
  return docType === "lpa" ? `${instructions}${variantHint(variant)}` : instructions;
}

const w9Rules = (doc: unknown): Issue[] => {
  const d = W9Schema.parse(doc);
  const issues: Issue[] = [];
  if (d.signed.value === false) {
    issues.push({ path: "signed", code: "rule_unsigned", message: "Form is not signed." });
  }
  if (d.name.value === null) {
    issues.push({ path: "name", code: "rule_missing_name", message: "Name is required." });
  }
  return issues;
};

export const DOC_TYPE_DEFS: Record<Exclude<DocType, "other">, DocTypeDef> = {
  w9: {
    schema: W9Schema,
    instructions: W9_INSTRUCTIONS,
    promptVersion: W9_PROMPT_VERSION,
    keywords: W9_KEYWORDS,
    enabled: true,
    rules: w9Rules,
  },
  lpa: {
    schema: LpaFeeTermsSchema,
    instructions: LPA_INSTRUCTIONS,
    promptVersion: LPA_PROMPT_VERSION,
    keywords: LPA_KEYWORDS,
    enabled: true,
    rules: lpaRules,
  },
};
