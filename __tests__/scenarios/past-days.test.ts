// A day that is over stays as it was: whatever is written later, every report asked for a past
// period, its Excel, the day's own paper and the account's statement answer what they did.
import { expect, it } from "vitest";

import { DAY, on, openHouse, smallHotel, tl } from "../support/house";
import type { Row, Values } from "../support/house";
import { restAfterNinetyDays } from "../support/rest";

const PERIOD = { from: DAY, to: on(2) };
const HOUR = 3_600_000;

/** A house whose first days are over: a room and a suite slept in, a kapora, a service, an expense. */
const pastDays = () => {
  const house = smallHotel();
  const { big, book, call, checkIn, checkOut, days, rooms, standard } = house;
  const agency = house.add("party.account", {
    name: "Örnek Tur",
    kind: "agency",
    phone: null,
  });
  const contract = house.add("agency.contract", {
    account: agency.id,
    name: "Kış",
    starts_on: DAY,
    ends_on: on(60),
  });
  const { id, version } = call<Row>("pricing.tariff.save", {
    contract: contract.id,
    effectiveFrom: DAY,
    version: null,
    lines: [
      {
        roomTypeId: standard.id,
        board: "BB",
        season: null,
        price: tl(2_000),
        weekend: null,
        single: null,
        extra: null,
        minNights: 1,
      },
    ],
  });
  call("pricing.tariff.publish", { revision: id, version });
  call("agency.contract.activate", { contract: contract.id });
  const slept = book([house.want(standard, 0, 2)]);
  const stay = checkIn(slept, rooms[0]);
  const suite = checkIn(book([house.want(house.suite, 0, 2)]), big);
  const sold = checkIn(
    book([house.want(standard, 0, 2)], {
      contract: contract.id,
      channel: "agency",
    }),
    rooms[1]
  );
  const kapora = call<{ id: string }>("billing.collect", {
    booking: slept.id,
    amount: tl(1_000),
    method: "card",
  });
  const spent = call<{ id: string }>("billing.book.add", {
    kind: "expense",
    category: "Personel",
    amount: tl(40),
    method: "wire_transfer",
    note: "",
  });
  days(2);
  for (const one of [stay, suite, sold]) checkOut([one]);
  days(1);
  const [folio] = house.read<{ account_id: string }>(
    "SELECT account_id FROM accommodation_folio WHERE booking_id = ?",
    slept.id
  );
  /** Everything that is asked for a past day or period, by its name. */
  const answers = (): Record<string, unknown> => {
    const report = (name: string, filters: Values): unknown => {
      const { rows, totals } = house.report(name, { ...filters });
      return { rows, totals };
    };
    return {
      ...Object.fromEntries(
        ["day", "month", "type"].map((by) => [
          `occupancy ${by}`,
          report("occupancy", { period: PERIOD, by }),
        ])
      ),
      ...Object.fromEntries(
        ["kind", "day", "month", "channel", "payer"].map((by) => [
          `income ${by}`,
          report("income", { period: PERIOD, by }),
        ])
      ),
      ...Object.fromEntries(
        ["collections", "seasons", "nationalities", "agency-sales"].map(
          (name) => [name, report(name, { period: PERIOD })]
        )
      ),
      cancellations: report("cancellations", { cancelled_on: PERIOD }),
      book: call("billing.book.read", PERIOD),
      statement: call<{ html: string }>("outputs.render", {
        output: "account-statement",
        record: folio?.account_id,
        params: PERIOD,
      }).html,
      breakfast: call<{ html: string }>("outputs.render", {
        output: "breakfast-list",
        record: on(1),
      }).html,
    };
  };
  return { ...house, answers, contract, kapora, slept, spent };
};

it("keeps a past period's figures whatever is written after it", () => {
  const house = pastDays();
  const { answers, book, call, change, checkIn, days, rooms, standard, want } =
    house;
  const was = answers();
  expect(was["occupancy type"]).toMatchObject({
    totals: { sold: 6, amount: tl(6_000 + 12_000 + 4_000) },
  });
  const same = (): void => {
    expect(answers()).toEqual(was);
  };
  days(5);
  const added = house.room(standard, "104");
  same();
  // The only suite is given up, and so is a standard room.
  change("rooms.room", house.big, {
    code: "201",
    room_type: house.suite.id,
    sellable: false,
  });
  change("rooms.room", rooms[1], {
    code: "102",
    room_type: standard.id,
    sellable: false,
  });
  same();
  checkIn(book([want(standard, 8, 3)]), rooms[0]);
  checkIn(book([want(standard, 8, 2)]), added);
  days(1);
  call("folio.postNights");
  same();
  // From the day they changed on, the house is what it is now: 101, 103 and 104.
  expect(
    house
      .report("occupancy", { period: { from: on(7), to: on(9) }, by: "day" })
      .rows.map((row) => [row["day"], row["rooms"], row["sold"]])
  ).toEqual([
    [on(7), 4, 0],
    [on(8), 3, 2],
    [on(9), 3, 2],
  ]);
  // Put on sale again, it is a room of the house as before.
  change("rooms.room", rooms[1], {
    code: "102",
    room_type: standard.id,
    sellable: true,
  });
  expect(
    house.report("occupancy", { period: { from: on(9), to: on(9) }, by: "day" })
      .totals["rooms"]
  ).toBe(4);
  same();
  // And the days it was off sale stay without it.
  days(4);
  change("rooms.room", house.big, {
    code: "201",
    room_type: house.suite.id,
    sellable: true,
  });
  days(1);
  expect(
    house
      .report("occupancy", { period: { from: on(7), to: on(13) }, by: "day" })
      .rows.map((row) => row["rooms"])
  ).toEqual([4, 3, 4, 4, 4, 4, 5]);
  same();
});

it("leaves money taken back later on the day it came, and takes it off the day it went", () => {
  const house = smallHotel();
  const { call, report } = house;
  const add = (kind: string, amount: number): { id: string } =>
    call("billing.book.add", {
      kind,
      category: kind === "income" ? "Diğer gelir" : "Personel",
      amount,
      method: "wire_transfer",
      note: "",
    });
  const booking = house.book([house.want(house.standard, 0, 2)]);
  house.checkIn(booking, house.rooms[0]);
  const paid = call<{ id: string }>("billing.collect", {
    booking: booking.id,
    amount: tl(1_000),
    method: "card",
  });
  const mistaken = call<{ id: string }>("billing.collect", {
    booking: booking.id,
    amount: tl(300),
    method: "card",
  });
  const spent = add("expense", tl(40));
  const back = ({ id }: { id: string }): void => {
    call("billing.collect.reverse", { movement: id, reason: "Yanlış kayıt" });
  };
  house.clock.now += HOUR;
  // A mistake mended on its own day never was.
  back(mistaken);
  const first = { period: { from: DAY, to: DAY } };
  const read = (filters: Values) => ({
    collections: report("collections", filters).totals["net"],
    seasons: report("seasons", filters).totals["net"],
    book: call<{ income: number; expense: number; net: number }>(
      "billing.book.read",
      filters["period"]
    ),
  });
  const was = read(first);
  expect(was.collections).toBe(tl(960));
  expect(was.book).toMatchObject({
    income: tl(1_000),
    expense: tl(40),
    net: tl(960),
  });
  house.days(1);
  back(paid);
  back(spent);
  expect(read(first)).toEqual(was);
  const next = read({ period: { from: on(1), to: on(1) } });
  expect(next.collections).toBe(-tl(960));
  expect(next.book.net).toBe(-tl(960));
  const whole = read({ period: { from: DAY, to: on(1) } });
  expect([whole.collections, whole.book.net]).toEqual([0, 0]);
});

it("leaves a counted day's money on it, and gives it back on the day it went", () => {
  const house = smallHotel();
  const { call, days, report } = house;
  const booking = house.book([house.want(house.standard, 0, 2)]);
  house.checkIn(booking, house.rooms[0]);
  const paid = call<{ id: string }>("billing.collect", {
    booking: booking.id,
    amount: tl(1_000),
    method: "cash",
  });
  const add = (kind: string, category: string, amount: number) =>
    call<{ id: string }>("billing.book.add", {
      kind,
      category,
      amount,
      method: "cash",
      note: "",
    });
  const spent = add("expense", "Personel", tl(40));
  const earned = add("income", "Diğer gelir", tl(60));
  const { summary } = call<{
    tills: [{ summary: { expected: number; session: { id: string } } }];
  }>("treasury.session.read").tills[0];
  call("treasury.session.close", {
    counts: [{ sessionId: summary.session.id, counted: summary.expected }],
  });
  const read = (from: string, to: string) => {
    const period = { from, to };
    const book = call<{
      rows: { name: string; total: number }[];
      income: number;
      expense: number;
    }>("billing.book.read", period);
    return {
      collections: report("collections", { period }).rows.map((row) => [
        row["kind"],
        row["income"],
        row["expense"],
      ]),
      seasons: report("seasons", { period }).totals["expense"],
      book: [book.income, book.expense],
      names: book.rows.map(({ name, total }) => [name, total]),
    };
  };
  const was = read(DAY, DAY);
  expect(was).toMatchObject({
    seasons: tl(40),
    book: [tl(1_060), tl(40)],
  });
  days(1);
  for (const { id } of [paid, spent, earned])
    call("billing.collect.reverse", { movement: id, reason: "Yanlış kayıt" });
  expect(read(DAY, DAY)).toEqual(was);
  // What was collected goes out; what was spent or earned is less of its own kind.
  const next = read(on(1), on(1));
  expect(next).toMatchObject({
    seasons: -tl(40),
    book: [-tl(60), tl(1_000) - tl(40)],
  });
  expect(next.collections).toEqual(
    expect.arrayContaining([
      ["Tahsilat iadesi", 0, tl(1_000)],
      ["Gider", 0, -tl(40)],
      ["Gelir", -tl(60), 0],
    ])
  );
  expect(next.names).toEqual(
    expect.arrayContaining([
      ["Tahsilat iadesi", -tl(1_000)],
      ["Personel", tl(40)],
      ["Diğer gelir", -tl(60)],
    ])
  );
});

/** A guest of three nights at 1.000 each, and what an account owed at the end of a day. */
const threeNights = () => {
  const house = openHouse();
  const { call } = house;
  const standard = house.type("Standart");
  house.setting("folio.lodgingTax", []);
  house.prices([{ roomTypeId: standard.id, price: tl(1_000) }]);
  const room = house.room(standard, "101");
  const booking = house.book([house.want(standard, 0, 3)]);
  house.checkIn(booking, room);
  const { id: folio } = call<Row>("folio.open", { booking: booking.id });
  const [{ account_id: guest }] = house.read<{ account_id: string }>(
    "SELECT account_id FROM accommodation_folio WHERE id = ?",
    folio
  ) as [{ account_id: string }];
  /** The line of a kind that stands on an account, the first of them. */
  const line = (of: string, about: string): string =>
    (
      call<{ lines: { about: string; id: string; isStanding: boolean }[] }>(
        "folio.detail",
        { folio: of }
      ).lines.find((one) => one.about === about && one.isStanding) as {
        id: string;
      }
    ).id;
  const extra = (of: string, amount: number): void => {
    call("folio.post", {
      folio: of,
      description: "Transfer",
      unitPrice: amount * 100,
    });
  };
  const statement = (guest: string, to = on(60)) =>
    house.call<{
      closing: number;
      rows: { date: string; debit: number; credit: number }[];
    }>("party.account.statement", { guest, to });
  const owedOn = (guest: string, many: number): readonly number[] =>
    Array.from({ length: many }, (_, day) => statement(guest, on(day)).closing);
  return { ...house, extra, folio, guest, line, owedOn, statement };
};

it("owes for each night on its own day, one debt with the age of the first", () => {
  const { call, days, guest, owedOn, statement } = threeNights();
  const seen: number[][] = [];
  for (let night = 0; night < 3; night += 1) {
    days(1);
    call("folio.postNights");
    seen.push([...owedOn(guest, night + 1)]);
  }
  expect(seen).toEqual([
    [tl(1_000)],
    [tl(1_000), tl(2_000)],
    [tl(1_000), tl(2_000), tl(3_000)],
  ]);
  expect(statement(guest).rows.map(({ date }) => date)).toEqual([
    DAY,
    on(1),
    on(2),
  ]);
  expect(call("party.account.state", { guest })).toMatchObject({
    debts: [{ date: DAY, open: tl(3_000) }],
  });
});

it("writes the nights of the days nobody opened the program on their own days too", () => {
  const { call, days, guest, owedOn, statement } = threeNights();
  days(3);
  call("folio.postNights");
  expect(owedOn(guest, 3)).toEqual([tl(1_000), tl(2_000), tl(3_000)]);
  expect(statement(guest).rows).toHaveLength(3);
});

it("keeps what was owed on a past day when a line is added, taken back or moved to another card", () => {
  const { add, call, days, extra, folio, guest, line, owedOn, statement } =
    threeNights();
  days(3);
  call("folio.postNights");
  // Two extras of one day are one row of the statement.
  for (const amount of [tl(100), tl(50)]) extra(folio, amount);
  expect(
    statement(guest)
      .rows.filter(({ date }) => date === on(3))
      .map(({ debit }) => debit)
  ).toEqual([tl(150)]);
  const was = owedOn(guest, 4);
  days(1);
  const agency = add("party.account", {
    name: "Örnek Tur",
    kind: "agency",
    phone: null,
  });
  // A night goes to the agency's account: its own grows today, the guest's falls today.
  const { id: other } = call<{ id: string }>("folio.split", {
    folio,
    lines: [line(folio, "room")],
    guest: agency.id,
    title: "Örnek Tur",
  });
  expect(owedOn(guest, 5)).toEqual([...was, tl(2_150)]);
  expect(owedOn(agency.id, 5)).toEqual([0, 0, 0, 0, tl(1_000)]);
  days(1);
  // All of it is taken back, and something is written again days later.
  call("folio.correct", {
    line: line(other, "room"),
    reason: "Yanlış",
  });
  expect(owedOn(agency.id, 6)).toEqual([0, 0, 0, 0, tl(1_000), 0]);
  days(2);
  extra(other, tl(70));
  expect(owedOn(agency.id, 8)).toEqual([0, 0, 0, 0, tl(1_000), 0, 0, tl(70)]);
  expect(owedOn(guest, 5)).toEqual([...was, tl(2_150)]);
});

it("goes on night by night on the card an account's own is merged into", () => {
  const { add, call, days, extra, folio, get, guest, owedOn } = threeNights();
  days(2);
  call("folio.postNights");
  const was = owedOn(guest, 2);
  const kept = add("party.account", {
    name: "Ayşe Yılmaz",
    kind: "guest",
    phone: null,
  });
  call("party.duplicates.merge", {
    keep: kept.id,
    merge: guest,
    version: get("party.account", guest).version,
  });
  expect(owedOn(kept.id, 2)).toEqual(was);
  days(1);
  call("folio.postNights");
  days(1);
  extra(folio, tl(50));
  expect(owedOn(kept.id, 5)).toEqual([...was, tl(3_000), tl(3_000), tl(3_050)]);
});

/** A house with something of every kind on its first day, read on the third. */
const everyKind = () => {
  const house = smallHotel();
  const { add, book, call, checkIn, days, rooms, standard, want } = house;
  const never = house.room(standard, "104");
  const shut = house.room(standard, "105");
  const free = house.room(standard, "106");
  const agency = add("party.account", {
    name: "Örnek Tur",
    kind: "agency",
    phone: null,
  });
  const firm = add("party.account", {
    name: "Firma",
    kind: "company",
    phone: null,
  });
  const contract = add("agency.contract", {
    account: agency.id,
    name: "Boş",
    starts_on: DAY,
    ends_on: on(60),
  });
  const allot = (rooms: number | null, to = on(20)): number =>
    call<{ nights: number }>("agency.allotment.setRange", {
      contract: contract.id,
      roomType: standard.id,
      from: DAY,
      to,
      rooms,
    }).nights;
  allot(2);
  const closed = (room: Row, from: number, to: number): Row =>
    add("rooms.block", {
      room: room.id,
      starts_on: on(from),
      ends_on: on(to),
      block_kind: "maintenance",
      reason: "Boya",
    });
  const block = closed(shut, 0, 30);
  const over = closed(free, 0, 1);
  const booking = book([want(standard, 0, 6)]);
  const stay = checkIn(booking, rooms[0]);
  const given = book([want(standard, 1, 2)]);
  call("bookings.cancelWithFee", {
    booking: given.id,
    reason: "Vazgeçti",
    fee: tl(500),
  });
  const dropped = book([want(standard, 1, 2)]);
  call("bookings.cancel", { booking: dropped.id, reason: "Vazgeçti" });
  const accountOf = ({ id }: Row): string =>
    call<Row>("folio.open", { booking: id }).id;
  const folio = accountOf(booking);
  const feeFolio = accountOf(given);
  for (const name of ["Transfer", "Yıkama"])
    call("folio.post", {
      folio,
      description: name,
      unitPrice: tl(300) * 100,
    });
  days(2);
  call("folio.postNights");
  /** The first line of a kind that still stands on an account. */
  const line = (of: string, about: string): string =>
    (
      call<{ lines: { about: string; id: string; isStanding: boolean }[] }>(
        "folio.detail",
        { folio: of }
      ).lines.find((one) => one.about === about && one.isStanding) as {
        id: string;
      }
    ).id;
  return {
    ...house,
    agency,
    allot,
    block,
    contract,
    dropped,
    feeFolio,
    firm,
    folio,
    free,
    line,
    never,
    over,
    stay,
  };
};

it("takes back, moves and deletes today, and leaves the day behind as it was read", () => {
  const house = everyKind();
  const { call, get, issue, line, report } = house;
  const read = (day: number): Record<string, unknown> => {
    const period = { from: on(day), to: on(day) };
    const of = (id: string, filters: Values): unknown => {
      const { rows, totals } = report(id, filters);
      return { rows, totals };
    };
    return {
      ...Object.fromEntries(
        ["day", "type"].map((by) => [
          `occupancy ${by}`,
          of("occupancy", { period, by }),
        ])
      ),
      ...Object.fromEntries(
        ["kind", "payer"].map((by) => [
          `income ${by}`,
          of("income", { period, by }),
        ])
      ),
      seasons: of("seasons", { period }),
      nationalities: of("nationalities", { period }),
      "agency-sales": of("agency-sales", { period }),
      cancellations: of("cancellations", { cancelled_on: period }),
    };
  };
  const was = read(0);
  expect(was).toMatchObject({
    "occupancy day": { totals: { rooms: 5, sold: 1 } },
    "agency-sales": { rows: [{ contract: "Boş", allotted: 2 }] },
    cancellations: { totals: { fee: tl(500) } },
    nationalities: { rows: [{ guests: 1, nights: 1 }] },
  });
  const income = (day: number) =>
    report("income", { period: { from: on(day), to: on(day) } }).totals;
  const { room: night } = income(0) as { room: number };
  const remove = (channel: string, { id }: Row) => ({
    id,
    version: get(channel, id).version,
  });
  const done = (channel: string, input: Values): void => {
    call(channel, input);
    expect([channel, read(0)]).toEqual([channel, was]);
  };
  const correct = (folio: string, about: string, amount?: number): void => {
    done("folio.correct", {
      line: line(folio, about),
      reason: "Yanlış",
      ...(amount === undefined ? {} : { amount }),
    });
  };
  // A line is taken off, put right and moved on the day it is done.
  correct(house.folio, "room", tl(100));
  correct(house.folio, "extra");
  correct(house.feeFolio, "fee");
  expect(income(2)).toMatchObject({
    room: tl(100) - night,
    extra: -tl(300),
    fee: -tl(500),
  });
  // Put right again on that day, only what is left of it counts.
  correct(house.folio, "room", tl(200));
  done("folio.split", {
    folio: house.folio,
    lines: [line(house.folio, "extra")],
    guest: house.firm.id,
    title: "Firma",
  });
  expect(
    report("income", { period: { from: on(2), to: on(2) }, by: "payer" }).totals
  ).toMatchObject({ extra: -tl(300) });

  // A guest who joins later came today, and slept no night before it.
  done("stays.addGuest", {
    stay: house.stay,
    guest: house.person("Anna Weber", {
      nationality: "DE",
      idKind: "passport",
      idNo: "C01X00T47",
    }),
  });
  done("stays.moveRoom", {
    stay: house.stay,
    room: house.free.id,
    reason: "Gürültü",
  });
  done("rooms.room:remove", remove("rooms.room", house.never));
  done("bookings.booking:remove", remove("bookings.booking", house.dropped));

  // What a room was closed for stays closed behind; from today it is sold again.
  done("rooms.block:remove", remove("rooms.block", house.block));
  expect(get("rooms.block", house.block.id)["ends_on"]).toBe(on(2));
  expect(
    issue("rooms.block:remove", remove("rooms.block", house.over))
  ).toMatchObject({ code: "WRONG_STATUS" });
  expect(
    issue("rooms.block:save", {
      ...remove("rooms.block", house.over),
      room: house.never.id,
    })
  ).toMatchObject({ code: "WRONG_STATUS", fields: [{ field: "room" }] });

  // The nights behind keep the rooms that were kept on them.
  expect(house.allot(1)).toBe(19);
  expect(read(0)).toEqual(was);
  expect(
    issue("agency.allotment.setRange", {
      contract: house.contract.id,
      roomType: house.standard.id,
      from: DAY,
      to: on(1),
      rooms: null,
    })
  ).toMatchObject({
    message: "Geçmiş gecelerin kontenjanı değişmez.",
    fields: [{ field: "to" }],
  });
  done("agency.contract:remove", remove("agency.contract", house.contract));
  expect(
    report("agency-sales", { period: { from: on(2), to: on(20) } }).rows
  ).toEqual([]);
  // Nor does the journal's old part going into blocks change it.
  restAfterNinetyDays(house.engine(), () => house.days(91));
  expect(read(0)).toEqual(was);
});

it("never had what was written and deleted on one day", () => {
  const house = smallHotel();
  const { add, call, get, report, standard } = house;
  house.days(1);
  const block = add("rooms.block", {
    room: house.rooms[0].id,
    starts_on: on(1),
    ends_on: on(5),
    block_kind: "maintenance",
    reason: "Boya",
  });
  call("rooms.block:remove", { id: block.id, version: block.version });
  expect(house.list("rooms.block").total).toBe(0);
  const room = house.room(standard, "104");
  call("rooms.room:remove", {
    id: room.id,
    version: get("rooms.room", room.id).version,
  });
  house.days(1);
  expect(
    report("occupancy", { period: { from: DAY, to: on(1) }, by: "day" }).totals
  ).toMatchObject({ rooms: 8 });
});

it("counts the nights slept in a month, whenever the guest came, and the months add up", () => {
  const house = smallHotel();
  const { book, checkIn, checkOut, days, report, rooms, standard, want } =
    house;
  // From 22 December to 5 January.
  const stay = checkIn(book([want(standard, 0, 14)]), rooms[0]);
  days(10);
  const of = (from: string, to: string) => {
    const { guests, nights } = report("nationalities", {
      period: { from, to },
    }).totals as { guests: number; nights: number };
    return [guests, nights];
  };
  const december = ["2026-12-01", "2026-12-31"] as const;
  const january = ["2027-01-01", "2027-01-31"] as const;
  expect(of(...december)).toEqual([1, 10]);
  days(4);
  checkOut([stay]);
  days(1);
  expect(of(...december)).toEqual([1, 10]);
  expect(of(...january)).toEqual([0, 4]);
  expect(of(december[0], january[1])).toEqual([1, 14]);
});
