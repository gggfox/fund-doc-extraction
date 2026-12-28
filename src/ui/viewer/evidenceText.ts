import { COPY } from "../copy";
import type { Located } from "./locateEvidence";

export function evidenceText(located: Located): string {
  switch (located.kind) {
    case "none":
      return COPY.viewer.noEvidence;
    case "missing_page":
      return COPY.viewer.missingPage(located.page);
    case "no_text":
      return COPY.viewer.noText(located.page);
    case "not_found":
      return COPY.viewer.notFound(located.page);
    case "shown":
      return COPY.viewer.shown(located.page);
  }
}
