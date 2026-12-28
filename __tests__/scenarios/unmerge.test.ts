// A merge taken back (ORTAK section 17): two guests and two agencies with rows in every part of the
// engine.
import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { everyRow } from "../support/every-row";
import { on, smallHotel, tl } from "../support/house";
import type { Row, Values } from "../support/house";

const ACCOUNT = "party.account";

const twoPairs = () => {
  const house = smallHotel();
  const { add, book, call, standard, want } = house;
  const { db } = house.engine().data;
  const card = (name: string, more: Values): Row =>
    add(ACCOUNT, { name, opening_balance: tl(100), ...more });
  const guests = [
    card("Nil Er", { allergy: "Fıstık", phone: "0532 100 00 01" }),
    card("Nil Eren", {
      diet: "Vegan",
      blacklisted: true,
      phone: "0533 200 00 02",
    }),
  ] as const;
  const agencies = [
    card("Örnek Tur", { kind: "agency" }),
    card("Örnek Turizm", { kind: "agency", opening_balance: tl(250) }),
  ] as const;

  const stays: string[] = [];

  /** In the house with money on the account, invoiced, and a booking still to come. */
  const stayOf = (guest: Row, index: number): void => {
    const booking = book([want(standard, 0, 2)], { guest: guest.id });
    stays.push(
      house.checkIn(booking, house.rooms[index] as Row, [
        house.person(String(guest["name"])),
      ])
    );
    call("billing.collect", {
      booking: booking.id,
      amount: tl(1_000),
      method: "cash",
    });
    // Said by the card's own name: a merge writes the other's on it, on its account and on the draft.
    const next = book([want(standard, 10 + index * 5, 2)], {
      guest: guest.id,
      contactName: guest["name"],
      phone: guest["phone"],
    });
    call("billing.collect", {
      booking: next.id,
      amount: tl(500),
      method: "card",
    });
    call("billing.collect", {
      guest: guest.id,
      amount: tl(40),
      method: "cash",
      accept: ["over_debt"],
    });
    call("messaging.task.add", {
      of: { guest: guest.id },
      title: `${String(guest["name"])} aranacak`,
      dueDate: on(3),
    });
    db.prepare(
      `INSERT INTO attachment_document
         (id, entity_type, entity_id, category, title, file_name, created_at, updated_at)
       VALUES (?, 'party.account', ?, 'Kimlik', 'Kimlik', 'belge.pdf', ?, ?)`
    ).run(randomUUID(), guest.id, house.clock.now, house.clock.now);
  };
  guests.forEach(stayOf);

  /** A contract with prices and rooms kept, a channel that pays, and a booking on each. */
  const sellsBy = (agency: Row, index: number): void => {
    const contract = add("agency.contract", {
      account: agency.id,
      name: `Kış ${String(index)}`,
      starts_on: on(0),
      ends_on: on(60),
    });
    const tariff = call<Row>("pricing.tariff.save", {
      contract: contract.id,
      effectiveFrom: on(0),
      version: null,
      lines: [
        {
          roomTypeId: standard.id,
          board: "BB",
          season: null,
          price: tl(2_000),
          weekend: null,
          single: null,
          extra: tl(500),
          minNights: 1,
        },
      ],
    });
    call("pricing.tariff.publish", {
      revision: tariff.id,
      version: tariff.version,
    });
    call("agency.contract.activate", { contract: contract.id });
    call("agency.allotment.setRange", {
      contract: contract.id,
      roomType: standard.id,
      from: on(30),
      to: on(33),
      rooms: 1,
    });
    stays.push(
      house.checkIn(
        book([want(standard, 0, 2)], { contract: contract.id }),
        house.room(standard, `30${String(index)}`)
      )
    );
    add("channels.channel", {
      name: `Örnek Site ${String(index)}`,
      account: agency.id,
      commission_pct: 1_500,
    });
    call("billing.collect", {
      guest: agency.id,
      amount: tl(30),
      method: "cash",
    });
  };
  agencies.forEach(sellsBy);
  house.days(2);
  // Everybody leaves: the invoices are drafted, the agencies owe theirs.
  for (const stay of stays) house.checkOut([stay], { withInvoice: true });
  for (const { id } of db
    .prepare("SELECT id FROM accommodation_folio WHERE kind = 'agency'")
    .all() as { id: string }[])
    call("folio.close", { folio: id });

  const merge = ([keep, going]: readonly [Row, Row]): void => {
    call("party.duplicates.merge", {
      keep: keep.id,
      merge: going.id,
      version: house.get(ACCOUNT, going.id).version,
    });
  };
  const merged = ([keep]: readonly [Row, Row]) =>
    call<{ id: string; name: string } | null>("party.duplicates.merged", {
      guest: keep.id,
    });
  const unmerge = (pair: readonly [Row, Row]) =>
    call("party.duplicates.unmerge", {
      merge: (merged(pair) as { id: string }).id,
    });
  const balances = () =>
    [...guests, ...agencies].map(
      ({ id }) =>
        call<{ balance: number }>("party.account.state", { guest: id }).balance
    );
  const rows = () => everyRow(db);
  return {
    ...house,
    agencies,
    balances,
    guests,
    merge,
    merged,
    rows,
    unmerge,
  };
};

/** The search texts of a table's rows that have these words. */
const searchesOf = (
  rows: Readonly<Record<string, string[]>>,
  table: string,
  words: string
): string[] =>
  (rows[table] as string[])
    .map((row) => (JSON.parse(row) as { search: string }).search)
    .filter((search) => search.includes(words));

describe("a merge taken back", { timeout: 60_000 }, () => {
  it.each([
    [
      "guests",
      "Nil Eren",
      [
        "accommodation_booking",
        "accommodation_folio",
        "accommodation_guest",
        "accommodation_stay_guest",
        "attachment_document",
        "commercialdocument_document",
        "movements",
        "party_account",
        "party_contact",
        "reminder_task",
        "treasury_movement",
      ],
    ],
    [
      "agencies",
      "Örnek Turizm",
      [
        "accommodation_agency_contract",
        "accommodation_booking",
        "accommodation_channel",
        "accommodation_folio",
        "commercialdocument_document",
        "movements",
        "party_account",
        "party_contact",
        "treasury_movement",
      ],
    ],
  ] as const)(
    "leaves both %s as they were, in every table",
    (which, name, touched) => {
      const house = twoPairs();
      const pair = house[which];
      expect(house.merged(pair)).toBeNull();
      const before = house.rows();
      const owed = house.balances();
      house.merge(pair);
      const joined = house.rows();
      // What is compared is there to be moved.
      expect(
        Object.keys(before).filter(
          (table) => String(before[table]) !== String(joined[table])
        )
      ).toEqual(expect.arrayContaining([...touched]));
      // The search text among it: each living row is found by the card it is of now.
      if (which === "guests")
        for (const table of [
          "accommodation_booking",
          "accommodation_folio",
          "commercialdocument_document",
        ])
          expect(searchesOf(joined, table, "nil eren").length, table).toBe(
            searchesOf(before, table, "nil eren").length - 1
          );
      expect(house.unmerge(pair)).toEqual({ name });
      expect(house.rows()).toEqual(before);
      expect(house.balances()).toEqual(owed);
      expect(house.merged(pair)).toBeNull();
      // And once more: a merge taken back is as good as none.
      house.merge(pair);
      house.unmerge(pair);
      expect(house.rows()).toEqual(before);
    }
  );

  it("is not stopped by the morning's jobs or a reminder ticked off; each guest has their own again", () => {
    const { call, days, guests, merge, unmerge } = twoPairs();
    type Task = { id: string; title: string; version: number };
    const tasksOf = ({ id }: Row): Task[] =>
      call<Task[]>("messaging.task.list", { of: { guest: id } });
    merge(guests);
    days(1);
    call("folio.postNights");
    call("housekeeping.plan");
    expect(tasksOf(guests[0])).toHaveLength(2);
    const done = tasksOf(guests[0]).find(
      ({ title }) => title === "Nil Eren aranacak"
    ) as Task;
    call("messaging.task.complete", { id: done.id, version: done.version });
    expect(unmerge(guests)).toEqual({ name: "Nil Eren" });
    expect(tasksOf(guests[0]).map(({ title }) => title)).toEqual([
      "Nil Er aranacak",
    ]);
    expect(tasksOf(guests[1]).filter(({ id }) => id !== done.id)).toEqual([]);
  });

  it("is refused with its reason once the card that stayed was worked with", () => {
    const { call, guests, issue, merge, merged, rows } = twoPairs();
    merge(guests);
    const { id } = merged(guests) as { id: string };
    call("billing.collect", {
      guest: guests[0].id,
      amount: tl(10),
      method: "cash",
      accept: ["over_debt"],
    });
    const after = rows();
    expect(
      issue("party.duplicates.unmerge", {
        merge: id,
      }).message
    ).toMatch(/24\.12\.2026/);
    expect(rows()).toEqual(after);
  });
});
