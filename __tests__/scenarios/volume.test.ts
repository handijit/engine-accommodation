// S12: 200 rooms and 100,000 bookings with their stays, guests and notices. Run by hand
// (`VOLUME=1 npx vitest run volume`).
import { performance } from "node:perf_hooks";

import { LIST_COUNT_LIMIT } from "@handijitcom/engine-kit";
import { expect, it } from "vitest";

import { on, openHouse, tl } from "../support/house";
import type { Row } from "../support/house";

const ROOMS = 200;
const BOOKINGS = Number(process.env["VOLUME_BOOKINGS"] ?? 100_000);
const GUESTS = Number(process.env["VOLUME_GUESTS"] ?? 20_000);
const NIGHTS = 3;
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

it.runIf(process.env["VOLUME"] === "1")(
  "answers the calendar, the search, the lists and the reports of a large file in time",
  () => {
    const [types, rooms, guests]: [Row[], Row[], Row[]] = [[], [], []];
    let started = performance.now();
    const house = openHouse({
      now: () => Date.now(),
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
    const { data } = house.engine();
    const { db } = data;
    const now = data.now();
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
      "booking_id, room_type_id, room_id, arrival_on, departure_on, adults, board_code, nights_json, total, currency, status"
    );
    const stay = insert(
      "stay",
      "booking_room_id, room_id, entered_on, left_on, checked_in_at, checked_out_at"
    );
    const guest = insert(
      "stay_guest",
      "stay_id, first_name, last_name, nationality, id_kind, id_no, is_primary, search"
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
        status
      );
      if (from > 0) continue;
      const [stayId, guestId] = [crypto.randomUUID(), crypto.randomUUID()];
      stay.run(
        stayId,
        roomId,
        room,
        arrival,
        isOver ? departure : null,
        now,
        isOver ? now : null
      );
      guest.run(
        guestId,
        stayId,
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
    const year = { period: { from: "2026-01-01", to: "2026-12-31" } };
    const limits: readonly [string, number, () => unknown][] = [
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
      ["today", 1_000, read("dashboard.today")],
      ["occupancy, a year", 2_000, report("occupancy", year)],
      ["upcoming", 2_000, report("upcoming")],
      [
        "cancellations, a year",
        2_000,
        report("cancellations", { cancelled_on: year.period }),
      ],
      ["nationalities, a year", 2_000, report("nationalities", year)],
    ];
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
    expect(over).toEqual([]);
  },
  1_800_000
);
