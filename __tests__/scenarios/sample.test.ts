import {
  ALL_RECORDS,
  defineAccommodationProgram,
  MODULE_LIST,
} from "@handijitcom/engine-accommodation";
import {
  ACCOMMODATION_MIGRATION_CHAIN,
  ACCOMMODATION_SAMPLE,
} from "@handijitcom/engine-accommodation/sqlite";
import { moduleTables } from "@handijitcom/engine-kit/sqlite";
import { auditSampleRemoval } from "@handijitcom/engine-kit/testing";
import { describe, expect, it } from "vitest";

import { DAY, on, openHouse, tl } from "../support/house";
import type { House, Row, Values } from "../support/house";

const count = (house: House, record: string, filters = {}): number =>
  house.list(record, { filters }).total;
const WRITTEN = [
  "pricing.extra",
  "rooms.room",
  "rooms.block",
  "bookings.booking",
  "stays.guest",
  "stays.notice",
  "party.account",
  "folio.folio",
  "billing.payment",
  "billing.invoice",
  "staff.employee",
  "housekeeping.lost-item",
];
/** A hotel with one room of its own, and a guest of its own in it since yesterday. */
const ownHouse = () => {
  const house = open();
  const type = house.type("Bizim oda");
  const room = house.room(type, "901");
  house.prices([{ roomTypeId: type.id, price: tl(1_000) }]);
  const booking = house.book([house.want(type, 0, 3)]);
  const stay = house.checkIn(booking, room);
  house.days(1);
  return { ...house, booking, stay };
};
const pay = (house: House, booking: string, amount: number) =>
  house.call<{ id: string }>("billing.collect", {
    booking,
    amount,
    method: "cash",
  });
const cash = (house: House): number =>
  house.engine().services.treasury.accountFor({ method: "cash" }).balance;
const open = (): House =>
  openHouse({ sector: { sample: ACCOMMODATION_SAMPLE } });

describe("the sample (engine document section 10)", { timeout: 60_000 }, () => {
  it("fills a hotel's screens, and goes away without a trace", () => {
    const house = open();
    house.call("sample.load");
    expect(count(house, "rooms.room")).toBe(24);
    expect(count(house, "rooms.room-type")).toBe(4);
    expect(count(house, "bookings.booking")).toBe(62);
    // "Hesaba ekle" has something to pick.
    expect(count(house, "pricing.extra", { active: true })).toBe(3);
    const states = ["checked_out", "in_house", "cancelled", "no_show"];
    expect(
      states.map((state) =>
        count(house, "bookings.booking", { state: [state] })
      )
    ).toEqual([30, 10, 2, 1]);
    // One who came twice has one card.
    const names = house
      .list("party.account", { limit: 100 })
      .rows.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    const { figures, items } = house.today();
    // With the one awaited since yesterday, and the one who should have left.
    expect(figures).toMatchObject({ arrivals: 5, departures: 3 });
    expect(new Set(items.map(({ group }) => group))).toEqual(
      new Set([
        "close-day",
        "expired",
        "late-arrival",
        "not-ready",
        "overdue",
        "overstay",
        "owing",
        "reminder",
        "unassigned",
      ])
    );
    // Its nights are written with it: the coming night finds nothing left of them.
    expect(house.call("folio.postNights")).toEqual({ nights: 0 });
    expect(count(house, "billing.payment", { date: { from: on(0) } })).toBe(1);
    // The morning's rooms are given out, one is ready and one waits for a look.
    const { rows } = house.call<{ rows: Row[] }>("housekeeping.board", {});
    const stand = rows.map(({ state }) => state);
    expect(
      ["dirty", "inspect", "clean", "out_of_order"].map(
        (state) => stand.filter((one) => one === state).length
      )
    ).toEqual([9, 1, 13, 1]);
    expect(
      rows.some(({ staff, task }) => task === "stayover" && staff === null)
    ).toBe(false);
    house.call("sample.clear");
    for (const record of [...WRITTEN, "rooms.room-type"])
      expect(count(house, record)).toBe(0);
  });

  it("gives a guesthouse the same rooms by their names", () => {
    const house = open();
    house.call("core.businessType.apply", { businessType: "guesthouse" });
    house.call("sample.load");
    expect(count(house, "rooms.room")).toBe(24);
    expect(count(house, "bookings.booking")).toBe(62);
    expect(
      house.today().items.some(({ group }) => group === "unassigned")
    ).toBe(false);
    // A room sold by its name is called by that alone on the account.
    const [folio] = house.list("folio.folio").rows as [Row];
    expect(
      house
        .call<{ lines: { description: string }[] }>("folio.detail", {
          folio: folio.id,
        })
        .lines.map(({ description }) => description)
        .filter((said) => said.startsWith("Oda "))
    ).toEqual([]);
    house.call("sample.clear");
    for (const record of WRITTEN) expect(count(house, record)).toBe(0);
  });

  it("leaves the till and the guests of the house as they were", () => {
    const house = ownHouse();
    pay(house, house.booking.id, tl(700));
    for (let round = 0; round < 2; round += 1) {
      house.call("sample.load");
      house.call("sample.clear");
      expect(count(house, "bookings.booking")).toBe(1);
      expect(count(house, "billing.payment")).toBe(1);
      expect(cash(house)).toBe(tl(700));
    }
    // Money taken while the sample is there stays when it goes.
    house.call("sample.load");
    pay(house, house.booking.id, tl(300));
    house.call("sample.clear");
    expect(cash(house)).toBe(tl(1_000));
    expect(
      house.call<Row[]>("folio.ofBooking", { booking: house.booking.id })
    ).toMatchObject([{ charged: tl(1_000) + 909, paid: tl(1_000) }]);
  });

  type Deed = (house: House) => readonly (readonly [string, string])[];
  const inHouse = (house: House): Row =>
    house.list("bookings.booking", { filters: { state: ["in_house"] } })
      .rows[0] as Row;
  const DEEDS: Readonly<Record<string, Deed>> = {
    "takes money for a stay": (house) => {
      const { id } = inHouse(house);
      const paper = pay(house, id, tl(100));
      return [
        ["bookings.booking", id],
        ["billing.payment", paper.id],
      ];
    },
    "writes a minibar on an account": (house) => {
      const { id } = inHouse(house);
      const { folio } = house.call<{ folio: string }>("folio.post", {
        booking: id,
        description: "Minibar",
        unitPrice: tl(50) * 100,
      });
      return [
        ["bookings.booking", id],
        ["folio.folio", folio],
      ];
    },
    "books a room": (house) => {
      const [type] = house.list("rooms.room-type").rows as [Row];
      const { id } = house.book([house.want(type, 40, 2)]);
      return [
        ["bookings.booking", id],
        ["rooms.room-type", type.id],
      ];
    },
    "collects an agency's debt": (house) => {
      const [agency] = house.list("party.account", { search: "Örnek Tur" })
        .rows as [Row];
      house.call("billing.collect", {
        guest: agency.id,
        amount: tl(5_000),
        method: "wire_transfer",
      });
      return [["party.account", agency.id]];
    },
    "gives an invoice back": (house) => {
      const [invoice] = house.list("billing.invoice").rows as [Row];
      const back = house.call<Row>("billing.invoice.return", {
        invoice: invoice.id,
      });
      house.call("billing.invoice.issue", {
        invoice: back.id,
        version: back.version,
      });
      return [
        ["billing.invoice", invoice.id],
        ["billing.invoice", back.id],
      ];
    },
    "hands over what was found": (house) => {
      const [item] = house.list("housekeeping.lost-item", {
        filters: { state: ["stored"] },
      }).rows as [Row];
      house.call("housekeeping.lostItem.close", {
        item: item.id,
        outcome: "returned",
        to: "Ayşe Yılmaz",
      });
      // Nothing of the house stands on it: it goes with the sample.
      return [];
    },
    "gives a room to somebody of its own": (house) => {
      const own = house.add("staff.employee", {
        name: "Bizim Ayla",
        title: "Kat görevlisi",
      });
      house.call("housekeeping.distribute", { staff: [own.id], again: true });
      return [["staff.employee", own.id]];
    },
    "mends a broken room": (house) => {
      const broken = house
        .call<{ rows: Row[] }>("housekeeping.board", {})
        .rows.filter(({ state }) => state === "out_of_order");
      house.call("housekeeping.setStatus", {
        rooms: broken.map(({ id }) => id),
        status: "clean",
      });
      return [];
    },
  };
  it.each(Object.entries(DEEDS))("stays where the house %s", (_deed, work) => {
    const house = open();
    house.call("sample.load");
    const loaded = count(house, "bookings.booking");
    const kept = work(house);
    // No broken link, no record that lost a part, no balance its movements do not give.
    expect(
      auditSampleRemoval({
        data: house.engine().data,
        registry: moduleTables(ACCOMMODATION_MIGRATION_CHAIN),
        clear: () => house.call("sample.clear"),
        // A room, a type and a contract stand without the bookings of the sample.
        holders: [
          "accommodation_agency_contract",
          "accommodation_channel",
          "accommodation_room",
          "accommodation_room_type",
        ],
      })
    ).toEqual([]);
    const { db } = house.engine().data;
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.prepare("SELECT 1 FROM data_sample").all()).toEqual([]);
    for (const [record, id] of kept)
      expect(house.get(record, id)).toMatchObject({ id });
    // Only what was built on is left, and every page of it opens.
    expect(count(house, "bookings.booking")).toBeLessThan(loaded / 2);
    for (const { channel = "" } of ALL_RECORDS)
      for (const { id } of house.list(channel, { limit: 100 }).rows)
        house.get(channel, id);
    for (const booking of house.list("bookings.booking", { limit: 100 }).rows)
      expect(house.detail(booking).rooms.length).toBeGreaterThan(0);
    for (const { id } of house.list("folio.folio", { limit: 100 }).rows)
      house.call("folio.detail", { folio: id });
    for (const { id } of house.list("billing.invoice", { limit: 100 }).rows)
      house.call("outputs.render", { output: "invoice", record: id });
    house.today();
    // Every account says what its lines and its ledger say.
    expect(
      db
        .prepare(
          `SELECT * FROM (SELECT f.id, f.charged - f.paid AS left, (SELECT SUM(l.amount)
              FROM accommodation_folio_line l WHERE l.folio_id = f.id) AS said FROM accommodation_folio f)
           WHERE left <> COALESCE(said, 0)`
        )
        .all()
    ).toEqual([]);
    expect(
      db
        .prepare(
          `SELECT * FROM (SELECT b.debit - b.credit AS balance, (SELECT SUM(CASE m.side WHEN 'debit'
              THEN m.amount ELSE -m.amount END) FROM party_movement m WHERE m.account_id = b.account_id) AS said
            FROM party_balance b) WHERE balance <> COALESCE(said, 0)`
        )
        .all()
    ).toEqual([]);
  });

  it("leaves the file as it was, a year of nights later", () => {
    const house = open();
    const { db } = house.engine().data;
    /** Every row of every table but the journal, which forgets nothing, and the tills' balances. */
    const file = (): Values =>
      Object.fromEntries(
        (
          db
            .prepare(
              `SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT IN ('data_journal', 'treasury_balance')
                 AND name NOT LIKE '%fts%'`
            )
            .all() as { name: string }[]
        ).map(({ name }) => [
          name,
          db
            .prepare(`SELECT * FROM "${name}"`)
            .all()
            .map((row) => ({ ...(row as object), updated_at: null })),
        ])
      );
    /** How many records each full-text index answers for. */
    const indexed = (): readonly unknown[] =>
      (
        db
          .prepare(
            "SELECT name FROM sqlite_schema WHERE type = 'table' AND sql LIKE '%USING fts5%' ORDER BY name"
          )
          .all() as { name: string }[]
      ).map(({ name }) => [
        name,
        db.prepare(`SELECT COUNT(*) AS count FROM "${name}"`).get(),
      ]);
    // The till, the bank and the POS stay the house's once they are opened.
    house.call("treasury.session.read");
    const { treasury } = house.engine().services;
    for (const method of ["card", "wire_transfer"] as const)
      treasury.accountFor({ method });
    const before = file();
    const found = indexed();
    house.call("sample.load");
    for (let week = 0; week < 52; week += 1) {
      house.days(7);
      house.call("folio.postNights");
      house.call("housekeeping.plan");
    }
    house.call("sample.clear");
    expect(file()).toEqual(before);
    expect(indexed()).toEqual(found);
    expect(
      db.prepare("SELECT 1 FROM treasury_balance WHERE balance <> 0").all()
    ).toEqual([]);
  });

  it("writes a copy of any of its records, or refuses it in a sentence", () => {
    const house = open();
    house.call("sample.load");
    let copied = 0;
    for (const { channel = "", fields } of ALL_RECORDS)
      for (const row of house.list(channel, { limit: 30 }).rows) {
        const values = Object.fromEntries(
          Object.entries(fields)
            .filter(([, { readOnly }]) => readOnly !== true)
            .map(([name]) => [name, row[name]])
        );
        const said = house.engine().ops[`${channel}:save`]?.({
          ...values,
          id: null,
          version: null,
        }) as { ok: boolean; message?: string };
        expect(said.ok || (said.message as string).length > 10).toBe(true);
        copied += 1;
      }
    expect(copied).toBeGreaterThan(40);
  });

  it("takes a reminder the house wrote on its booking with it", () => {
    const house = open();
    house.call("sample.load");
    const waiting = () =>
      house
        .today()
        .items.filter(({ group }) => group === "reminder") as unknown as {
        record: string;
      }[];
    const [{ record: booking }] = waiting() as [{ record: string }];
    house.call("messaging.task.add", {
      of: { booking },
      title: "Geri ara",
      dueDate: DAY,
    });
    house.call("sample.clear");
    expect(count(house, "bookings.booking")).toBe(0);
    expect(waiting()).toEqual([]);
    expect(house.read("SELECT id FROM reminder_task")).toEqual([]);
  });

  it("leaves out the channels, the files and the reminders of a program without them", () => {
    const house = openHouse({
      program: defineAccommodationProgram({
        id: "deneme",
        name: "Deneme",
        glyph: "program-frame",
        modules: MODULE_LIST.filter(
          (module) => !["attachments", "channels", "messaging"].includes(module)
        ),
      }),
      sector: { sample: ACCOMMODATION_SAMPLE },
    });
    house.call("sample.load");
    expect(count(house, "bookings.booking")).toBe(60);
  });

  it("writes an extra the house has a card of without a second card", () => {
    const house = open();
    house.add("pricing.extra", { name: "Minibar", sale_price: 90 * 10_000 });
    house.call("sample.load");
    expect(count(house, "pricing.extra")).toBe(3);
    house.call("sample.clear");
    expect(count(house, "pricing.extra")).toBe(1);
  });
});
