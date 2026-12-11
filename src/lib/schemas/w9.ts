import { z } from "zod";
import { fieldSchema } from "../types";

export const TAX_CLASSIFICATIONS = [
  "individual_sole_proprietor",
  "c_corporation",
  "s_corporation",
  "partnership",
  "trust_estate",
  "llc",
  "other",
] as const;

export const W9Schema = z.object({
  name: fieldSchema(z.string()),
  business_name: fieldSchema(z.string()),
  tax_classification: fieldSchema(z.enum(TAX_CLASSIFICATIONS)),
  address: fieldSchema(z.string()),
  tin_type: fieldSchema(z.enum(["ssn", "ein"])),
  signed: fieldSchema(z.boolean()),
});
export type W9 = z.infer<typeof W9Schema>;

export const W9_PROMPT_VERSION = "2026-12-10.1";

export const W9_INSTRUCTIONS = `Extract fields from an IRS Form W-9.
- name: line 1.
- business_name: line 2, if present.
- tax_classification: the box that is checked on line 3a.
- address: line 5 and 6 together.
- tin_type: "ssn" or "ein", from the Part I box that holds a number. Never output the number itself.
- signed: true only when Part II shows a signature.`;

export const W9_KEYWORDS: string[] = [];
