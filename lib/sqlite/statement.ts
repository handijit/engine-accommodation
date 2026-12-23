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

type Ledgers = Pick<AccommodationWorld, "data" | "services">;

/**
 * What the account paid ahead for its other bookings and no night has used yet, by the movement it
 * came with, less what was given back: it stands on their papers alone. A booking that ended leaves none: what is over there
 * is the payer's credit.
 */
const heldElsewhere = (
  { data }: Pick<Ledgers, "data">,
  accountId: string,
  folios: readonly string[]
): ReadonlyMap<string, Kurus> => {
  const own = JSON.stringify(folios);
  const paid = data.db
    .prepare(
      `SELECT f.id AS folio, f.paid - f.charged AS ahead, m.party_movement_id AS movement,
         0 - SUM(l.amount) - COALESCE((SELECT SUM(a.amount) FROM party_allocation a
           JOIN party_movement p ON p.id = a.debit_id AND p.kind = 'payment'
           WHERE a.credit_id = m.party_movement_id AND a.reversed_by IS NULL AND a.reversal_of IS NULL), 0) AS kept
       FROM accommodation_folio f
       JOIN accommodation_booking b ON b.id = f.booking_id
       JOIN accommodation_folio_line l ON l.folio_id = f.id AND l.about = 'money'
       JOIN treasury_movement m ON m.id = l.source_id
       WHERE f.account_id = ?1 AND f.status = 'open' AND f.deleted_at IS NULL AND f.paid > f.charged
         AND b.status IN ('option','expired','confirmed','in_house')
         AND f.booking_id NOT IN (SELECT o.booking_id FROM accommodation_folio o
           WHERE o.id IN (SELECT value FROM json_each(?2)))
       GROUP BY f.id, m.id HAVING kept > 0
       ORDER BY f.id, m.date DESC, m.id DESC`
    )
    .all(accountId, own) as {
    folio: string;
    ahead: number;
    movement: string;
    kept: number;
  }[];
  // The first money is used first: what waits is of the last.
  const left = new Map(paid.map(({ folio, ahead }) => [folio, ahead]));
  return new Map(
    paid.map(({ folio, movement, kept }) => {
      const ahead = left.get(folio) as number;
      const held = Math.min(ahead, kept);
      left.set(folio, ahead - held);
      return [movement, held as Kurus];
    })
  );
};

/**
 * The debt line a payer's paper ends with (ORTAK section 17): what was owed before, the paper's
 * own amount, what was paid for it and what is owed now.
 */
const debtLine = (
  { data, services: { party } }: Ledgers,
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
  const held = heldElsewhere({ data }, accountId, folios);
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
      heldOf: ({ id }) => held.get(id) ?? (0 as Kurus),
    }
  );
};

export { debtLine, STATEMENT_SOURCES };
