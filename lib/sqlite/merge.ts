import type { DataContext } from "@handijitcom/data/sqlite";
import { createStore } from "@handijitcom/data/sqlite";
import type { Row, TableDefinition } from "@handijitcom/data";

import { ACCOMMODATION_TABLE } from "./schema";

/** A package's face that moves what it keeps about a merged card (ORTAK section 17). */
type SubjectMover = {
  readonly moveSubject: (type: string, from: string, to: string) => unknown;
};

/** A ledger package's face that moves an account's entries to the account that stays. */
type AccountMover = {
  readonly movePartyAccount: (from: never, to: never) => unknown;
};

/** What a merge of two cards moves. */
type CardMovers = {
  /** Every package with a `moveSubject`, the follow-ups among them. */
  readonly subjects: readonly SubjectMover[];
  /** The packages that keep money by account. */
  readonly accounts: readonly AccountMover[];
};

/** Moves every package's rows of one card's record (`party.contact`, `party.account`, the engine's own). */
type CardMove = (type: string, from: string, to: string) => void;

/**
 * The one place a merge calls the packages from. The movers are read on every call: the party
 * store is made first and the packages over it. A package whose tables are in the chain and whose
 * face is missing here fails the merge test (`auditPartyMerge`).
 */
const createCardMove =
  (movers: () => CardMovers): CardMove =>
  (type, from, to) => {
    const { subjects, accounts } = movers();
    if (type === "party.account")
      for (const mover of accounts)
        mover.movePartyAccount(from as never, to as never);
    for (const mover of subjects) mover.moveSubject(type, from, to);
  };

/** A column naming another table's records. */
type Reference = { readonly table: string; readonly column: string };

/** The columns of these tables that name `target`'s records, by their foreign keys. */
const referencesTo = (
  tables: readonly TableDefinition[],
  target: string
): readonly Reference[] =>
  tables.flatMap((table) =>
    Object.entries(table.columns).flatMap(([column, { references }]) =>
      references === target ? [{ table: table.name, column }] : []
    )
  );

/** The engine's own mover: its rows name the record that stays, each in the journal. */
const moveReferences = (
  data: DataContext,
  references: readonly Reference[],
  from: string,
  to: string
): void => {
  for (const { table, column } of references) {
    const rows = data.db
      .prepare(`SELECT id FROM ${table} WHERE ${column} = ?`)
      .all(from) as { id: string }[];
    for (const { id } of rows) {
      data.db
        .prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`)
        .run(to, id);
      data.journal.append({
        table,
        rowId: id,
        op: "update",
        version: null,
        changes: { [column]: [from, to] },
        reason: null,
      });
    }
  }
};

/** What a card says of its guest: the one that stays keeps its own, and takes what it lacks. */
const GUEST_TEXTS = [
  "nationality",
  "pillow",
  "allergy",
  "diet",
  "celebration",
] as const;

/** Two guests' own rows become one: on the black list, or asked a deposit, when either was. */
const foldGuest = (data: DataContext, from: string, to: string): void => {
  const store = createStore(data, ACCOMMODATION_TABLE.guest);
  const rowOf = (accountId: string): Row | undefined =>
    store.list({ where: "account_id = ?", params: [accountId] })[0];
  const goes = rowOf(from);
  const stays = rowOf(to);
  if (goes === undefined || stays === undefined) return;
  store.remove(goes["id"] as string, goes["version"] as number);
  store.update(stays["id"] as string, stays["version"] as number, {
    blacklisted: stays["blacklisted"] === 1 || goes["blacklisted"] === 1,
    deposit_required:
      stays["deposit_required"] === 1 || goes["deposit_required"] === 1,
    ...Object.fromEntries(
      GUEST_TEXTS.map((column) => [
        column,
        stays[column] === "" ? goes[column] : stays[column],
      ])
    ),
  });
};

export type { CardMove, CardMovers };
export { createCardMove, foldGuest, moveReferences, referencesTo };
