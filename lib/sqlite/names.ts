import type { TableDefinition } from "@handijitcom/data";
import { createDataContext, createStore } from "@handijitcom/data/sqlite";
import type {
  DataContext,
  JournalEntry,
  SqlConnection,
} from "@handijitcom/data/sqlite";
import { COMMERCIAL_DOCUMENT_TABLES } from "@handijitcom/domain-commercial-document/sqlite";

import { ACCOMMODATION_TABLE } from "./schema";

/** What a row copies of its account's card, by its column, and when it still follows the card. */
type Copy = {
  readonly table: TableDefinition;
  readonly columns: Readonly<Record<string, string>>;
  readonly living: string;
  /** What a card without a value takes away; a booking keeps the phone the guest is reached by. */
  readonly isBlankTaken: boolean;
};

/** A guest who left, a booking given up, a closed account and an issued invoice keep what they said. */
const COPIES = {
  booking: {
    table: ACCOMMODATION_TABLE.booking,
    columns: { contact_name: "name", phone_e164: "phone_e164", email: "email" },
    living: "t.status IN ('option','confirmed','in_house')",
    isBlankTaken: false,
  },
  folio: {
    table: ACCOMMODATION_TABLE.folio,
    columns: { title: "name" },
    living: "t.status = 'open'",
    isBlankTaken: false,
  },
  draft: {
    table: COMMERCIAL_DOCUMENT_TABLES.document,
    columns: {
      party_name: "name",
      party_tax_number: "tax_number",
      party_tax_office: "tax_office",
      party_address: "address",
      party_district: "district",
      party_city: "city",
      party_country: "country",
      party_postal_code: "postal_code",
      party_email: "email",
      party_phone: "phone_e164",
    },
    living: "t.type = 'sales_invoice' AND t.status = 'draft'",
    isBlankTaken: true,
  },
} as const satisfies Readonly<Record<string, Copy>>;

type Values = Readonly<Record<string, string | null>>;
type Card = Values & { readonly id: string };
type Living = Values & {
  readonly id: string;
  readonly version: number;
  readonly account_id: string;
};

const ALL = Number.MAX_SAFE_INTEGER;
const cardOf = ({ db }: Pick<DataContext, "db">, account: string): Card =>
  db
    .prepare(
      "SELECT c.* FROM party_account a JOIN party_contact c ON c.id = a.contact_id WHERE a.id = ?"
    )
    .get(account) as Card;

/**
 * Whether a row (`table`, `row`) is proven to say `value` because its card did: the journal says a
 * card of the row gave the value up after the row last wrote it. The card is its account's own, or,
 * when a merge moved the row, one that became it. Without the proof it was typed by hand.
 */
const createProof = (data: Pick<DataContext, "db" | "journal">) => {
  const { db, journal } = data;
  const read = (table: string, rowId: string): readonly JournalEntry[] =>
    journal.read({ table, rowId, limit: ALL });
  const gone = db.prepare(
    `WITH RECURSIVE gone (id) AS (
       SELECT old_id FROM data_merge_map
         WHERE table_name = 'party_contact' AND new_id = ? AND deleted_at IS NULL
       UNION SELECT m.old_id FROM data_merge_map m JOIN gone g ON m.new_id = g.id
         WHERE m.table_name = 'party_contact' AND m.deleted_at IS NULL)
     SELECT c.* FROM gone g JOIN party_contact c ON c.id = g.id`
  );
  /** When a card last gave a value up: by a change of it, or as it became another card. */
  const gaveUp = (
    card: Card,
    column: string,
    value: string,
    isGone: boolean
  ): number =>
    read("party_contact", card.id).findLast(
      ({ op, changes }) =>
        (op === "update" &&
          (changes[column] as readonly unknown[] | undefined)?.[0] === value) ||
        (isGone && op === "delete" && card[column] === value)
    )?.seq ?? 0;

  return (
    card: Card,
    { table, row }: { readonly table: string; readonly row: string },
    /** The row's columns that say the value, and the card's column it came from. */
    {
      said,
      of,
      value,
    }: {
      readonly said: readonly string[];
      readonly of: string;
      readonly value: string;
    }
  ): boolean => {
    const entries = read(table, row);
    // A merge moves a row without a new version of it; whoever writes it makes one.
    const wrote =
      entries.findLast(
        ({ changes, version }) =>
          version !== null &&
          [...said, "account_id", "contact_id"].some((column) =>
            Object.hasOwn(changes, column)
          )
      )?.seq ?? ALL;
    const isMoved = entries.some(
      ({ changes, version }) =>
        version === null &&
        ["account_id", "contact_id"].some((column) =>
          Object.hasOwn(changes, column)
        )
    );
    return (
      gaveUp(card, of, value, false) > wrote ||
      (isMoved &&
        (gone.all(card.id) as Card[]).some(
          (each) => gaveUp(each, of, value, true) > wrote
        ))
    );
  };
};
type Proof = ReturnType<typeof createProof>;

/** What the card of an account is called now, when `name` is proven to be what it was called then. */
const calledNow = (
  data: Pick<DataContext, "db" | "journal">,
  account: string,
  name: string,
  row: { readonly table: string; readonly row: string }
): string | null => {
  const card = cardOf(data, account);
  return card["name"] !== name &&
    createProof(data)(card, row, {
      said: ["first_name", "last_name"],
      of: "name",
      value: name,
    })
    ? (card["name"] as string)
    : null;
};

/** Writes on a living row what its card says now, where the row says what the card said before. */
const follow = (
  data: DataContext,
  isProven: Proof,
  { table, columns, isBlankTaken }: Copy,
  row: Living
): void => {
  const card = cardOf(data, row.account_id);
  const patch = Object.fromEntries(
    Object.entries(columns).flatMap(([column, of]) => {
      const [value, now] = [row[column] ?? "", card[of] as string];
      return value !== now &&
        (isBlankTaken || (value !== "" && now !== "")) &&
        isProven(
          card,
          { table: table.name, row: row.id },
          { said: [column], of, value }
        )
        ? [[column, now === "" ? null : now]]
        : [];
    })
  );
  if (Object.keys(patch).length > 0)
    createStore(data, table).update(row.id, row.version, patch);
};

/** The living rows of a copy that a condition finds. */
const livingOf = (
  { db }: Pick<DataContext, "db">,
  { table, living }: Copy,
  condition: string,
  ...params: readonly string[]
): readonly Living[] =>
  db
    .prepare(
      `SELECT t.* FROM ${table.name} t
       WHERE ${living} AND t.deleted_at IS NULL AND t.account_id IS NOT NULL AND ${condition}`
    )
    .all(...params) as Living[];

/** A row that lives again says what its card says now, when the card changed meanwhile. */
const followCard = (
  data: DataContext,
  kind: "booking" | "folio",
  id: string
): void => {
  const copy = COPIES[kind];
  for (const row of livingOf(data, copy, "t.id = ?", id))
    follow(data, createProof(data), copy, row);
};

/**
 * The migration step of 1.0.6: the living rows whose card was changed, or became another one,
 * before they followed it. The accounts are put right by domain-party's own step, which runs before.
 */
const followRenamedCards = (db: SqlConnection): void => {
  const found = Object.values(COPIES).flatMap((copy: Copy) =>
    livingOf(
      { db },
      copy,
      `EXISTS (SELECT 1 FROM party_account a JOIN party_contact c ON c.id = a.contact_id
         WHERE a.id = t.account_id AND (${Object.entries(copy.columns)
           .map(([column, of]) => `COALESCE(t.${column}, '') <> c.${of}`)
           .join(" OR ")}))`
    ).map((row) => ({ copy, row }))
  );
  // A new file has none, and its journal is not begun here.
  if (found.length === 0) return;
  const data = createDataContext(db);
  const isProven = createProof(data);
  for (const { copy, row } of found) follow(data, isProven, copy, row);
};

export { calledNow, COPIES, followCard, followRenamedCards };
