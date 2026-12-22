import type { Contact } from "@handijitcom/domain-party";
import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import type { AccommodationWorld } from "@handijitcom/engine-accommodation/sqlite";
import { createTestWorld } from "@handijitcom/engine-accommodation/testing";
import { describe, expect, it, onTestFinished } from "vitest";

import {
  createCardMove,
  moveReferences,
  referencesTo,
} from "../../lib/sqlite/merge";

type Card = Contact & { readonly account: string };

/** Columns that by their name could be a card and never are (ORTAK section 17). */
const DOCUMENT = "the record the money or the paper came from, never a card";
const EXEMPT = {
  // The program has no users: `access` is here for its day lock alone.
  "access_scope_assignment.value_id": "a user's scope; none is written",
  "accommodation_room_block.source_id": "the fault it was closed for",
  "accommodation_folio_line.source_id": "the room, the line or the movement",
  "commercialdocument_document.origin_id": DOCUMENT,
  "commercialdocument_line.origin_id": DOCUMENT,
  "treasury_account.owner_id": "a staff member's own till",
  "treasury_deposit.source_id": DOCUMENT,
  "treasury_expected_receipt.source_id": DOCUMENT,
  "treasury_movement.source_id": DOCUMENT,
} as const;

/** The open file's services. */
const open = (): AccommodationWorld => {
  let engine: AccommodationWorld | undefined;
  const world = createTestWorld({
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
  });
  onTestFinished(world.close);
  return engine as AccommodationWorld;
};

describe("a merge of two cards", () => {
  // Every table of the chain: a package without its face in `party.ts`, or a new column that
  // names a card, fails here. A column that never names one is exempt, with the reason (ORTAK
  // section 17).
  it("moves every column that names a card", () => {
    const {
      data,
      services: { party },
    } = open();
    expect(auditPartyMerge({ data, party, exempt: EXEMPT }).problems).toEqual(
      []
    );
  });

  it("leaves one card with one account", () => {
    const {
      data,
      services: { party },
    } = open();
    const [keep, gone] = ["Veli Can", "Veli C."].map((name) => {
      const card = party.contacts.save({ kind: "customer", name });
      return { ...card, account: party.accounts.ensure(card.id).id };
    }) as [Card, Card];
    party.contacts.merge({
      keepId: keep.id,
      mergeId: gone.id,
      mergeVersion: gone.version,
    });
    expect(party.contacts.get(keep.id)?.name).toBe("Veli Can");
    for (const id of [gone.id, gone.account])
      expect(findPartyReferences(data.db, id)).toEqual([]);
  }, 60_000); // grows with the engine: one merge for every column of every package

  it("calls the ledgers for an account, and every package for both", () => {
    const calls: string[] = [];
    const move = createCardMove(() => ({
      subjects: [
        {
          moveSubject: (type, from, to) => calls.push(`${type} ${from}>${to}`),
        },
      ],
      accounts: [
        { movePartyAccount: (from, to) => calls.push(`${from}>${to}`) },
      ],
    }));
    move("party.contact", "a", "b");
    move("party.account", "c", "d");
    expect(calls).toEqual(["party.contact a>b", "c>d", "party.account c>d"]);
  });

  it("moves the engine's own rows, each in the journal", () => {
    const {
      data,
      services: { party },
    } = open();
    const [from, to] = ["Veli C.", "Veli Can"].map(
      (name) => party.contacts.save({ kind: "customer", name }).id
    ) as [string, string];
    data.db.exec(
      "CREATE TABLE accommodation_visit (id TEXT PRIMARY KEY, contact_id TEXT, note TEXT)"
    );
    data.db
      .prepare("INSERT INTO accommodation_visit VALUES ('1', ?, '')")
      .run(from);
    const references = referencesTo(
      [
        {
          name: "accommodation_visit",
          columns: {
            contact_id: { type: "id", references: "party_contact" },
            note: { type: "text" },
          },
        } as never,
      ],
      "party_contact"
    );
    expect(references).toEqual([
      { table: "accommodation_visit", column: "contact_id" },
    ]);
    moveReferences(data, references, from, to);
    expect(findPartyReferences(data.db, to)).toContain(
      "accommodation_visit.contact_id"
    );
    expect(data.journal.verify().ok).toBe(true);
  });
});
