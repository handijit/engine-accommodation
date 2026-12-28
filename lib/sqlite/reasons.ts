import { createDataContext, createStore } from "@handijitcom/data/sqlite";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import { COMMERCIAL_DOCUMENT_TABLES } from "@handijitcom/domain-commercial-document/sqlite";

/** The reason every line without VAT was given before 1.0.6; no screen let one be chosen. */
const WRITTEN_REASON = "351";

/**
 * The migration step of 1.0.6: a sales invoice still a draft loses the reason nobody chose, and is
 * asked for it when it is issued. An issued, a cancelled and a return invoice stay as they are.
 */
const forgetWrittenReasons = (db: SqlConnection): void => {
  const found = db
    .prepare(
      `SELECT l.id AS id, l.version AS version
       FROM commercialdocument_document d JOIN commercialdocument_line l ON l.document_id = d.id
       WHERE d.type = 'sales_invoice' AND d.status = 'draft' AND d.deleted_at IS NULL
         AND l.deleted_at IS NULL AND l.vat_rate = 0 AND l.exemption_code = ?`
    )
    .all(WRITTEN_REASON) as { id: string; version: number }[];
  // A new file has none, and its journal is not begun here.
  if (found.length === 0) return;
  const lines = createStore(
    createDataContext(db),
    COMMERCIAL_DOCUMENT_TABLES.line
  );
  for (const { id, version } of found)
    lines.update(id, version, { exemption_code: null });
};

export { forgetWrittenReasons };
