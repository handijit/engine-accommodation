import type { Kurus } from "@handijitcom/decimal";
import { accountLine } from "@handijitcom/domain-party";
import type {
  AccountId,
  AccountLine,
  StatementSource,
} from "@handijitcom/domain-party";
import { customerStatement } from "@handijitcom/domain-party/sqlite";
import { ACCOMMODATION_RECORD_TYPES } from "@handijitcom/engine-accommodation";

import type { AccommodationWorld } from "./world";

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

/**
 * The debt line a payer's paper ends with (ORTAK section 17): what was owed before, the paper's
 * own amount, what was paid for it and what is owed now.
 */
const debtLine = (
  { data, services: { party } }: Pick<AccommodationWorld, "data" | "services">,
  accountId: string,
  document: number,
  folios: readonly string[]
): AccountLine => {
  const paidFor = new Set(
    folios.flatMap((folio) =>
      (
        data.db
          .prepare(
            `SELECT m.party_movement_id AS id FROM accommodation_folio_line l
             JOIN treasury_movement m ON m.id = l.source_id
             WHERE l.folio_id = ? AND l.about = 'money'`
          )
          .all(folio) as { id: string }[]
      ).map(({ id }) => id)
    )
  );
  return accountLine(
    customerStatement(
      { ledger: party.ledger, sources: STATEMENT_SOURCES },
      accountId as AccountId,
      {}
    ),
    {
      document: document as Kurus,
      own: folios,
      isOwnPayment: ({ id }) => paidFor.has(id),
    }
  );
};

export { debtLine, STATEMENT_SOURCES };
