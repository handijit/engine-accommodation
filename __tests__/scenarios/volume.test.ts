// S12: 200 rooms and 100,000 bookings with their stays, guests, notices, accounts (2,000,000 lines),
// payments and invoices. Run by hand
// (`VOLUME=1 npx vitest run volume`).
import { performance } from "node:perf_hooks";

import { LIST_COUNT_LIMIT } from "@handijitcom/engine-kit";
import type { OpenedReport } from "@handijitcom/report";
import type {
  Account,
  AccountId,
  Contact,
  ContactInput,
} from "@handijitcom/domain-party";
import { expect, it } from "vitest";

import { followRenamedCards } from "../../lib/sqlite/names";
import { on, openHouse, tl } from "../support/house";
import type { House, Row, Values } from "../support/house";

const ROOMS = 200;
const BOOKINGS = Number(process.env["VOLUME_BOOKINGS"] ?? 100_000);
const GUESTS = Number(process.env["VOLUME_GUESTS"] ?? 20_000);
const NIGHTS = 3;
/** The lines of an account: its nights with their tax, what it had besides, its payment. */
const EXTRAS = 13;
/** Each room's bookings still to come. */
const AHEAD = 15;
const NAMES = ["Aydın", "Bereket", "Çınar", "Demir", "Güneş", "İpek", "Şahin"];
const nameOf = (index: number): [string, string] => [
  NAMES[index % 7] as string,
  NAMES[(index * 3 + Math.floor(index / 7)) % 7] as string,
];
const say = (text: string): void => {
  process.stdout.write(`${text}\n`);
};
const phoneOf = (index: number): string =>
  `+90533${String(index).padStart(7, "0")}`;

/** Everything about a stay but its days, its people and its ids, as the operations wrote it. */
const modelStay = (house: House, type: Row) => {
  const room = house.room(type, "999");
  const booking = house.book([house.want(type, 0, 1)]);
  const { invoices } = house.checkOut([house.checkIn(booking, room)], {
    withInvoice: true,
  });
  const { id: invoice, version } = invoices[0] as Row;
  house.call("billing.invoice.issue", { invoice, version });
  const { db } = house.engine().data;
  const rows = (table: string, where = "TRUE"): Values[] =>
    db.prepare(`SELECT * FROM ${table} WHERE ${where}`).all() as Values[];
  const one = (table: string, where?: string): Values =>
    rows(table, where)[0] as Values;
  return {
    folio: one("accommodation_folio"),
    night: one("accommodation_folio_line", "kind = 'room'"),
    tax: one("accommodation_folio_line", "kind = 'lodging_tax'"),
    payment: one("accommodation_folio_line", "kind = 'payment'"),
    debt: one("party_movement", "side = 'debit'"),
    credit: one("party_movement", "side = 'credit'"),
    money: one("treasury_movement"),
    invoice: one("commercialdocument_document"),
    invoiceLine: one("commercialdocument_line"),
    invoiceTaxes: rows("commercialdocument_tax"),
  };
};

it.runIf(process.env["VOLUME"] === "1")(
  "answers the calendar, the search, the lists and the reports of a large file in time",
  () => {
    const [types, rooms, guests]: [Row[], Row[], Row[]] = [[], [], []];
    let started = performance.now();
    const house = openHouse({
      isWatched: false,
      sector: {
        sample: (call) => {
          const add = (channel: string, values: object): Row =>
            call<{ row: Row }>(`${channel}:save`, values).row;
          for (const name of ["Standart", "Deluxe", "Aile", "Süit"])
            types.push(
              add("rooms.room-type", {
                code: name.slice(0, 3),
                name,
                max_adults: 3,
              })
            );
          for (let index = 0; index < ROOMS; index += 1)
            rooms.push(
              add("rooms.room", {
                code: String(101 + index),
                room_type: (types[index % 4] as Row).id,
                floor: String(1 + Math.floor(index / 40)),
              })
            );
          for (let index = 0; index < GUESTS; index += 1)
            guests.push(
              add("party.account", {
                name: nameOf(index).join(" "),
                phone: phoneOf(index),
              })
            );
        },
      },
    });
    house.call("sample.load");
    house.prices(types.map(({ id }) => ({ roomTypeId: id, price: tl(3_000) })));
    // Twenty agencies, each with its prices and its rooms of every type, half a year long.
    const contracts = Array.from({ length: 20 }, (_, index) => {
      const agency = house.add("party.account", {
        name: `Acenta ${String(index)}`,
        kind: "agency",
        phone: null,
      });
      const contract = house.add("agency.contract", {
        account: agency.id,
        name: "Yıllık",
        starts_on: on(0),
        ends_on: on(180),
      });
      const saved = house.call<Row>("pricing.tariff.save", {
        contract: contract.id,
        effectiveFrom: on(0),
        version: null,
        lines: types.map(({ id }) => ({
          roomTypeId: id,
          board: "BB",
          season: null,
          price: tl(2_500),
          weekend: null,
          single: null,
          extra: null,
          minNights: 1,
        })),
      });
      house.call("pricing.tariff.publish", {
        revision: saved.id,
        version: saved.version,
      });
      house.call("agency.contract.activate", { contract: contract.id });
      for (const { id } of types)
        house.call("agency.allotment.setRange", {
          contract: contract.id,
          roomType: id,
          from: on(0),
          to: on(180),
          rooms: 1,
        });
      return contract.id;
    });
    const { data } = house.engine();
    const { db } = data;
    const now = data.now();
    const model = modelStay(house, types[0] as Row);
    const copies = new Map<string, ReturnType<typeof db.prepare>>();
    /** A row like the model's, with what is its own. */
    const copy = (table: string, row: Values, own: Values): string => {
      const id = crypto.randomUUID();
      const written = { ...row, ...own, id };
      const columns = Object.keys(written);
      let statement = copies.get(table);
      if (statement === undefined) {
        statement = db.prepare(
          `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
        );
        copies.set(table, statement);
      }
      statement.run(...(Object.values(written) as string[]));
      return id;
    };
    /** The account of a stay: its nights with their tax, extras, and once over its money and invoice. */
    const account = (of: {
      readonly index: number;
      readonly booking: string;
      readonly bookingRoom: string;
      readonly guest: string;
      readonly name: string;
      readonly nights: readonly string[];
      readonly leftOn: string | null;
    }): void => {
      const { booking: booked, guest: account_id, index, leftOn, name } = of;
      const [night, tax, extra] = [tl(3_000), tl(27.27), tl(100)];
      const total = of.nights.length * (night + tax) + EXTRAS * extra;
      const first = of.nights[0] as string;
      const no = String(index).padStart(6, "0");
      const words = name.toLocaleLowerCase("tr").replaceAll("ı", "i");
      const folio_id = copy("accommodation_folio", model.folio, {
        code: `HS-9${no}`,
        code_key: `HS-9${no}`,
        booking_id: booked,
        account_id,
        title: name,
        opened_on: first,
        charged_on: first,
        status: leftOn === null ? "open" : "closed",
        closed_on: leftOn,
        charged: total,
        paid: leftOn === null ? 0 : total,
        search: `hs 9${no} ${words}`,
      });
      const line = (row: Values, own: Values): string =>
        copy("accommodation_folio_line", row, { folio_id, ...own });
      for (const day of of.nights) {
        const source_id = line(model.night, {
          business_date: day,
          night_on: day,
          source_id: of.bookingRoom,
          amount: night,
        });
        line(model.tax, {
          business_date: day,
          night_on: day,
          source_id,
          amount: tax,
        });
      }
      for (let at = 0; at < EXTRAS; at += 1)
        line(model.night, {
          kind: "extra",
          about: "extra",
          description: "Minibar",
          business_date: of.nights[at % of.nights.length],
          night_on: null,
          source_type: "",
          source_id: null,
          amount: extra,
        });
      copy("party_movement", model.debt, {
        account_id,
        date: first,
        due_date: first,
        amount: total,
        amount_base: total,
        source_id: folio_id,
      });
      if (leftOn === null) return;
      const number = `TH-2026-9${no}`;
      const money = copy("treasury_movement", model.money, {
        number,
        date: leftOn,
        amount: total,
        amount_base: total,
        party_account_id: account_id,
        party_name: name,
        party_movement_id: null,
        search: `th 2026 9${no} hs 9${no} ${words}`,
      });
      copy("party_movement", model.credit, {
        account_id,
        date: leftOn,
        due_date: leftOn,
        amount: total,
        amount_base: total,
        source_id: money,
        reference: number,
      });
      line(model.payment, {
        business_date: leftOn,
        source_id: money,
        amount: -total,
      });
      const document_id = copy("commercialdocument_document", model.invoice, {
        number: `SFT2026900${no}`,
        date: leftOn,
        account_id,
        party_name: name,
      });
      copy("commercialdocument_line", model.invoiceLine, {
        document_id,
        origin_id: folio_id,
      });
      for (const row of model.invoiceTaxes)
        copy("commercialdocument_tax", row, { document_id });
    };
    const head = "id, version, created_at, updated_at";
    const insert = (table: string, columns: string) =>
      db.prepare(
        `INSERT INTO accommodation_${table} (${head}, ${columns})
         VALUES (?, 1, '${now}', '${now}', ${columns
           .split(",")
           .map(() => "?")
           .join(", ")})`
      );
    const booking = insert(
      "booking",
      "code, code_key, status, contact_name, phone_e164, channel, booked_at, arrival_on, departure_on, room_count, total, currency, search, account_id"
    );
    const bookedRoom = insert(
      "booking_room",
      "booking_id, room_type_id, room_id, arrival_on, departure_on, adults, board_code, nights_json, total, currency, status, posted_until"
    );
    const stay = insert(
      "stay",
      "booking_room_id, room_id, entered_on, night_from, left_on, checked_in_at, checked_out_at"
    );
    const guest = insert(
      "stay_guest",
      "stay_id, entered_on, first_name, last_name, nationality, id_kind, id_no, is_primary, search"
    );
    const notice = insert(
      "guest_notice",
      "stay_guest_id, kind, due_on, status, done_on"
    );
    const per = Math.ceil(BOOKINGS / ROOMS);
    db.exec("BEGIN");
    for (let index = 0; index < BOOKINGS; index += 1) {
      const place = Math.floor(index / per);
      const from = ((index % per) - (per - AHEAD)) * NIGHTS - (place % NIGHTS);
      const isOver = from + NIGHTS <= 0;
      const status = isOver ? "checked_out" : from <= 0 ? "in_house" : "active";
      const [arrival, departure] = [on(from), on(from + NIGHTS)];
      const person = index % GUESTS;
      const [first, last] = nameOf(person);
      const code = `RZ-${String(index).padStart(6, "0")}`;
      const [id, roomId] = [crypto.randomUUID(), crypto.randomUUID()];
      const { id: room, room_type: type } = rooms[place] as Row;
      booking.run(
        id,
        code,
        code.toLowerCase(),
        status === "active" ? "confirmed" : status,
        `${first} ${last}`,
        phoneOf(person),
        "phone",
        now,
        arrival,
        departure,
        1,
        tl(9_000),
        "TRY",
        `${code} ${first} ${last} ${phoneOf(person)}`
          .toLocaleLowerCase("tr")
          .replaceAll("ı", "i")
          .replaceAll("ç", "c")
          .replaceAll("ş", "s")
          .replaceAll("ü", "u"),
        (guests[person] as Row).id
      );
      bookedRoom.run(
        roomId,
        id,
        type as string,
        room,
        arrival,
        departure,
        2,
        "BB",
        JSON.stringify(
          Array.from({ length: NIGHTS }, (_, night) => ({
            on: on(from + night),
            amount: tl(3_000),
          }))
        ),
        tl(9_000),
        "TRY",
        status,
        from > 0 ? null : on(Math.min(from + NIGHTS, 0))
      );
      if (from > 0) continue;
      const over = Math.min(NIGHTS, -from);
      if (over > 0)
        account({
          index,
          booking: id,
          bookingRoom: roomId,
          guest: (guests[person] as Row).id,
          name: `${first} ${last}`,
          nights: Array.from({ length: over }, (_, night) => on(from + night)),
          leftOn: isOver ? departure : null,
        });
      const [stayId, guestId] = [crypto.randomUUID(), crypto.randomUUID()];
      stay.run(
        stayId,
        roomId,
        room,
        arrival,
        arrival,
        isOver ? departure : null,
        now,
        isOver ? now : null
      );
      guest.run(
        guestId,
        stayId,
        arrival,
        first,
        last,
        "TR",
        "tckn",
        "10000000146",
        1,
        `${first} ${last} 10000000146`.toLocaleLowerCase("tr")
      );
      for (const [kind, due] of [
        ["check_in", arrival],
        ["check_out", departure],
      ] as const)
        if (kind === "check_in" || isOver)
          notice.run(
            crypto.randomUUID(),
            guestId,
            kind,
            due,
            from > -5 ? "pending" : "manual_done",
            from > -5 ? null : due
          );
    }
    db.exec("COMMIT");
    const lines = db
      .prepare("SELECT COUNT(*) AS count FROM accommodation_folio_line")
      .get() as { count: number };
    say(`${String(lines.count)} account lines`);
    say(`written in ${((performance.now() - started) / 1_000).toFixed(0)} s`);

    const read =
      (channel: string, input: object = {}) =>
      (): unknown =>
        house.call(channel, input);
    const listed = (channel: string, search: string, filters: object = {}) =>
      read(`${channel}:list`, {
        search,
        filters,
        limit: 100,
        countLimit: LIST_COUNT_LIMIT,
      });
    const report = (id: string, filters: object = {}) =>
      read("dashboard.report.page", { id, request: { filters } });
    const someone = (where: string): string =>
      (
        db
          .prepare(`SELECT id FROM accommodation_folio WHERE ${where} LIMIT 1`)
          .get() as { id: string }
      ).id;
    const inHouse = db
      .prepare(
        "SELECT id FROM accommodation_stay WHERE left_on IS NULL LIMIT 1"
      )
      .get() as { id: string };
    const channel = house.add("channels.channel", { name: "Örnek Kanal" }).id;
    const closed = { state: ["waiting", "overdue", "paid"] };
    const year = { period: { from: "2026-01-01", to: "2026-12-31" } };
    const limits: [string, number, () => unknown][] = [
      [
        "calendar, 31 days",
        300,
        read("rooms.calendar", { from: on(0), days: 31 }),
      ],
      [
        "calendar, 31 days gone",
        300,
        read("rooms.calendar", { from: on(-60), days: 31 }),
      ],
      [
        "places for an agency",
        300,
        read("rooms.availability", {
          arrivalOn: on(20),
          departureOn: on(27),
          adults: 2,
          contract: contracts[0],
        }),
      ],
      [
        "a month's allotment",
        300,
        read("agency.allotment.usage", {
          contract: contracts[0],
          from: on(0),
          days: 31,
        }),
      ],
      [
        "a channel's list, 1.000 rows",
        3_000,
        read("channels.import.preview", {
          channel,
          rows: Array.from({ length: 1_000 }, (_, index) => [
            `K-${String(index)}`,
            nameOf(index).join(" "),
            on(20 + (index % 200)),
            on(22 + (index % 200)),
            "Deluxe",
            6_000,
          ]),
          mapping: {
            reference: 0,
            name: 1,
            arrival: 2,
            departure: 3,
            roomType: 4,
            price: 5,
          },
        }),
      ],
      [
        "nights to close, three months",
        300,
        read("channels.closeList", { from: on(0), to: on(91) }),
      ],
      ["contracts of a name", 300, listed("agency.contract", "acenta 1")],
      ["agency sales, a year", 2_000, report("agency-sales", year)],
      ["search, a name", 150, read("shell.search", { text: "çınar demir" })],
      ["search, a room", 150, read("shell.search", { text: "101" })],
      ["search, a phone", 150, read("shell.search", { text: "05330001234" })],
      ["search, a booking", 150, read("shell.search", { text: "RZ-000012" })],
      ["search, nobody", 150, read("shell.search", { text: "qqqq" })],
      ["bookings", 300, read("bookings.booking:list", { limit: 100 })],
      ["bookings of a name", 300, listed("bookings.booking", "çınar demir")],
      ["bookings of nobody", 300, listed("bookings.booking", "qqqq")],
      [
        "bookings in the house",
        300,
        listed("bookings.booking", "", { state: ["in_house"] }),
      ],
      ["guests in the register", 300, read("stays.guest:list", { limit: 100 })],
      ["register of a name", 300, listed("stays.guest", "demir")],
      ["register of a room", 300, listed("stays.guest", "101")],
      ["register of nobody", 300, listed("stays.guest", "qqqq")],
      ["notices", 300, listed("stays.notice", "", { open: true })],
      ["guest cards", 300, read("party.account:list", { limit: 100 })],
      ["rooms", 300, read("rooms.room:list", { limit: 100 })],
      ["open accounts", 300, listed("folio.folio", "", { state: ["open"] })],
      ["closed accounts", 300, listed("folio.folio", "", closed)],
      ["accounts of a name", 300, listed("folio.folio", "demir", closed)],
      ["accounts of nobody", 300, listed("folio.folio", "qqqq", closed)],
      [
        "an account",
        150,
        read("folio.detail", { folio: someone("status = 'closed'") }),
      ],
      ["an account to move to", 300, read("folio.search", { text: "demir" })],
      [
        "what a check-out finds",
        150,
        read("stays.checkOut.preview", { stays: [inHouse.id] }),
      ],
      ["the nights, none new", 1_000, read("folio.postNights")],
      ["the day to close", 1_000, read("nightaudit.read")],
      ["payments", 300, listed("billing.payment", "")],
      ["payments of a name", 300, listed("billing.payment", "demir")],
      ["payments of nobody", 300, listed("billing.payment", "qqqq")],
      ["invoices", 300, listed("billing.invoice", "")],
      ["invoices of a name", 300, listed("billing.invoice", "demir")],
      ["invoices of nobody", 300, listed("billing.invoice", "qqqq")],
      ["the day's till", 300, read("treasury.session.read")],
      ["the book, a year", 2_000, read("billing.book.read", year.period)],
      ["income, a year", 2_000, report("income", year)],
      ["collections, a year", 2_000, report("collections", year)],
      ["issued invoices, a year", 2_000, report("issued-invoices", year)],
      ["open accounts, all", 2_000, report("open-accounts")],
      ["seasons, a year", 2_000, report("seasons", year)],
      ["today", 1_000, read("dashboard.today")],
      ["occupancy, a year", 2_000, report("occupancy", year)],
      ["upcoming", 2_000, report("upcoming")],
      [
        "cancellations, a year",
        2_000,
        report("cancellations", { cancelled_on: year.period }),
      ],
      ["nationalities, a year", 2_000, report("nationalities", year)],
      // The period can be cleared: every one that has it is asked of all there is too.
      ...[
        "agency-sales",
        "income",
        "collections",
        "seasons",
        "occupancy",
        "cancellations",
        "nationalities",
      ].map((id): [string, number, () => unknown] => [
        `${id}, every day`,
        2_000,
        report(id),
      ]),
      // Row by row, and by each choice: one of few rows must not walk through every day for them.
      ...house
        .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
        .flatMap(({ reports }) => reports)
        .flatMap(({ id }): [string, number, () => unknown][] => {
          const { definition } = house.call<OpenedReport>(
            "dashboard.report.get",
            { id }
          );
          const flat = (name: string, filters: object = {}, limit = 3_000) =>
            [
              `${id}, ${name}`,
              limit,
              read("dashboard.report.page", {
                id,
                request: { filters, grouping: null },
              }),
            ] satisfies [string, number, () => unknown];
          return [
            flat("row by row"),
            ...(definition.filters ?? []).flatMap((filter) =>
              filter.type === "choice"
                ? (filter.options ?? []).flatMap(({ value }) => {
                    const name = `${filter.key} ${String(value)}`;
                    const asked = { [filter.key]: value };
                    // Of every day there is, and of the month most of them open with.
                    return [
                      flat(name, asked),
                      ...(definition.filters?.some(
                        ({ key }) => key === "period"
                      ) === true
                        ? [
                            flat(
                              `${name}, a month`,
                              {
                                ...asked,
                                period: { from: on(-31), to: on(-1) },
                              },
                              1_000
                            ),
                          ]
                        : []),
                    ];
                  })
                : []
            ),
          ];
        }),
    ];
    // A guest's name goes to what is living of theirs; the file's step looks at every living row.
    const renamed = guests[GUESTS - 1] as Row;
    let turn = 0;
    limits.push(
      [
        "a guest's new name",
        150,
        () => {
          turn += 1;
          return house.change("party.account", renamed, {
            name: `Yeni Ad ${String(turn)}`,
          });
        },
      ],
      [
        "the step that follows renamed cards",
        1_000,
        () => {
          followRenamedCards(db);
        },
      ]
    );
    const over: string[] = [];
    for (const [name, limit, run] of limits) {
      run();
      const took = Array.from({ length: 5 }, () => {
        started = performance.now();
        run();
        return performance.now() - started;
      }).toSorted((left, right) => left - right)[2] as number;
      say(`${name}: ${took.toFixed(0)} ms (limit ${String(limit)})`);
      if (took > limit) over.push(name);
    }
    // An old file: a thousand cards renamed with nothing beside them following, put right once.
    const { party } = house.engine().services;
    for (const { id } of guests.slice(0, 1_000)) {
      const { contactId } = party.accounts.get(id as AccountId) as Account;
      const card = party.contacts.get(contactId) as Contact;
      party.contacts.save({
        ...card,
        name: `Eski ${card.name}`,
      } as ContactInput);
    }
    started = performance.now();
    followRenamedCards(db);
    const took = performance.now() - started;
    say(
      `the step, a thousand cards renamed: ${took.toFixed(0)} ms (limit 5000)`
    );
    if (took > 5_000) over.push("the step, a thousand cards renamed");
    expect(over).toEqual([]);
  },
  1_800_000
);
