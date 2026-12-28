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
]);

export { STATEMENT_SOURCES };
