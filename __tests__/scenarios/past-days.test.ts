// A day that is over stays as it was: whatever is written later, every report asked for a past
// period, its Excel, the day's own paper and the account's statement answer what they did.
import { expect, it } from "vitest";

import { DAY, on, smallHotel, tl } from "../support/house";
import type { Row, Values } from "../support/house";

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
