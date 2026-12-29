import type {
  AccountId,
  CustomerStatement,
  StatementAbout,
  StatementSource,
} from "@handijitcom/domain-party";
import { customerStatement } from "@handijitcom/domain-party/sqlite";
import {
  ACCOMMODATION_RECORD_TYPES,
  PAYMENT_WAYS,
} from "@handijitcom/engine-accommodation";

import { FOLIO, roomsOfBooking } from "./folios";
import { shownDay } from "./money";
import type { AccommodationWorld } from "./world";

type Range = { readonly from?: string; readonly to?: string };
/** The account of a card over a range; without days, all there is. */
type Statement = (account: AccountId, range: Range) => CustomerStatement;
type Stay = {
  readonly id: string;
  readonly code: string;
  readonly from: string;
  readonly to: string;
  readonly rooms: string | null;
};

/** What a statement's rows stand under where they say the booking. */
const STATEMENT_ABOUT = "Rezervasyon";
/** The rows of money that moved, each a movement of the till. */
const MONEY: readonly string[] = ["collection", "payment"];

/**
 * A card's statement, each row in words of the house: the booking it is of, the stay it was
 * charged for, how money came or went.
 */
const createStatement = ({ data, services }: AccommodationWorld): Statement => {
  const { party, treasury } = services;
  const { ledger } = party;
  const stays = data.db.prepare(
    `SELECT b.id AS id, b.code AS code, b.arrival_on AS "from", b.departure_on AS "to",
       ${roomsOfBooking("b.id")} AS rooms
     FROM accommodation_folio f JOIN accommodation_booking b ON b.id = f.booking_id
     WHERE f.id = ?`
  );
  const paidFor = data.db.prepare(
    `SELECT DISTINCT folio_id AS folio FROM accommodation_folio_line
     WHERE source_id = ? AND about = 'money' AND reverses_id IS NULL`
  );
  const stayOf = (folio: string): Stay => stays.get(folio) as Stay;
  const aboutOf = ({ id, code, rooms }: Stay): StatementAbout => ({
    label: rooms === null ? code : `${code}, oda ${rooms}`,
    document: "booking",
    documentId: id,
  });
  /** The one booking money was paid for; money for more than one is of none. */
  const paidAbout = (movement: string): StatementAbout | null => {
    const paid = new Map(
      (paidFor.all(movement) as { folio: string }[]).map(({ folio }) => {
        const stay = stayOf(folio);
        return [stay.id, stay];
      })
    );
    const [stay] = paid.values();
    return stay === undefined || paid.size > 1 ? null : aboutOf(stay);
  };
  const sources = new Map<string, StatementSource>([
    [
      FOLIO,
      (documentId, { documentLabel: number }) => {
        const stay = stayOf(documentId);
        return {
          document: "folio",
          documentId,
          number,
          label: `Konaklama ${number}`,
          type: "Konaklama",
          about: aboutOf(stay),
          description: `${shownDay(stay.from)} – ${shownDay(stay.to)}`,
        };
      },
    ],
    [
      ACCOMMODATION_RECORD_TYPES.charge,
      // Each of its rows opens the debt itself, to put it right; one taken back opens nothing.
      (documentId, { description = "" }) => ({
        document:
          ledger.sourceDebts({
            sourceType: ACCOMMODATION_RECORD_TYPES.charge,
            sourceId: documentId,
          }).length === 0
            ? "movement"
            : "charge",
        documentId,
        number: "",
        label: "Borç",
        type: "Borç",
        description,
      }),
    ],
  ]);
  return (account, range) => {
    const statement = customerStatement({ ledger, sources }, account, range);
    return {
      ...statement,
      rows: statement.rows.map((row) => {
        if (!MONEY.includes(row.document)) return row;
        const { method } = treasury.getMovement(row.documentId as never);
        const about = paidAbout(row.documentId);
        return {
          ...row,
          about,
          description: [
            PAYMENT_WAYS.find(({ value }) => value === method)?.label,
            // Taken on a booking's account, the till wrote that account's name alone.
            row.document === "collection" && about !== null
              ? null
              : row.description,
          ]
            .filter(Boolean)
            .join(", "),
        };
      }),
    };
  };
};

export { createStatement, STATEMENT_ABOUT };
