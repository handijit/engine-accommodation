import type { StatementSource } from "@handijitcom/domain-party";
import { ACCOMMODATION_RECORD_TYPES } from "@handijitcom/engine-accommodation";

/** How a statement names the rows an account of ours wrote, and what a row opens. */
const STATEMENT_SOURCES = new Map<string, StatementSource>([
  [
    ACCOMMODATION_RECORD_TYPES.folio,
    (documentId, row) => ({
      document: "folio",
      documentId,
      number: row.documentLabel,
      label: row.documentLabel,
    }),
  ],
  [
    ACCOMMODATION_RECORD_TYPES.charge,
    // What the row opens is the debt itself, to put it right.
    (documentId) => ({
      document: "charge",
      documentId,
      number: "",
      label: "Borç",
    }),
  ],
]);

export { STATEMENT_SOURCES };
