import { describe, expect, it } from "vitest";

import { DAY, on, smallHotel, tl } from "../support/house";
import type { Row } from "../support/house";

/** A month with something of everything: slept, moved, still in, to come, cancelled, not come. */
const month = () => {
  const house = smallHotel();
  const { book, call, checkIn, days, person, rooms, standard, suite, want } =
    house;
  const [first, second, third] = rooms;
  const slept = checkIn(book([want(standard, 0, 2)]), first);
  const moved = checkIn(book([want(standard, 0, 4)]), second, [
    person("Anna Schmidt", {
      nationality: "DE",
      idKind: "passport",
      idNo: "C01X00T47",
    }),
  ]);
  book([want(standard, 0, 1)]);
  days(1);
  call("stays.moveRoom", { stay: moved, room: third.id, reason: "Gürültü" });
  days(1);
  call("stays.checkOut", { stays: [slept] });
  const late = house.list("bookings.booking", {
    filters: { state: ["confirmed"] },
  }).rows[0] as Row;
  call("bookings.noShow", { booking: late.id });
  const gone = book([want(suite, 5, 2)]);
  call("bookings.cancel", { booking: gone.id, reason: "Hastalık" });
  book([want(suite, 3, 2)], { optionUntil: "2027-01-01T12:00" });
  book([want(standard, 4, 1, { room: first.id })]);
  return house;
};
const PERIOD = { from: DAY, to: on(9) };

describe("the reports", () => {
  it("say how full the house was and will be", () => {
    const { report } = month();
    const { rows, totals } = report("occupancy", { period: PERIOD, by: "day" });
    expect(rows).toHaveLength(10);
    expect(rows.map((row) => row["sold"])).toEqual([
      2, 2, 1, 2, 2, 0, 0, 0, 0, 0,
    ]);
    expect(rows[0]).toMatchObject({
      day: DAY,
      rooms: 4,
      occupancy: 5_000,
      amount: tl(6_000),
      average: tl(3_000),
      per_room: tl(1_500),
    });
    expect(totals).toMatchObject({ sold: 9, rooms: 40 });
    for (const by of ["month", "type"])
      expect(report("occupancy", { period: PERIOD, by }).totals).toEqual(
        totals
      );
    expect(
      report("occupancy", { period: PERIOD, by: "type" }).rows.map((row) => [
        row["type_name"],
        row["sold"],
      ])
    ).toEqual(
      expect.arrayContaining([
        ["Standart", 7],
        ["Suit", 2],
      ])
    );
    // Without a period: from the first night to the last.
    expect(
      report("occupancy", { period: { from: null, to: null }, by: "day" })
        .totals["sold"]
    ).toBe(9);
  });

  it("say who is to come, who did not and where they are from", () => {
    const { report } = month();
    expect(report("upcoming")).toMatchObject({
      rows: [
        { type_name: "Suit", state: "Opsiyon", room: "Atanmadı" },
        { type_name: "Standart", state: "Kesin", room: "101", nights: 1 },
      ],
      totals: { nights: 3, amount: tl(12_000 + 3_600) },
    });
    expect(
      report("cancellations", { cancelled_on: PERIOD }).rows.map((row) => [
        row["state"],
        row["reason"],
        row["channel"],
      ])
    ).toEqual(
      expect.arrayContaining([
        ["Gelmedi", "Gelmedi", "Telefon"],
        ["İptal", "Hastalık", "Telefon"],
      ])
    );
    // One guest who changed rooms is one guest.
    expect(report("nationalities", { period: PERIOD }).rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ country: "Türkiye", guests: 1, nights: 2 }),
        expect.objectContaining({ country: "Almanya", guests: 1, nights: 3 }),
      ])
    );
  });
});

// A figure on a page, the list it opens and the report of the same thing are one number.
describe("the same numbers", () => {
  it("are read on Bugün, in the lists, the calendar and the reports", () => {
    const { call, days, list, report, today } = month();
    const check = (): void => {
      const { day, figures } = today();
      const count = (channel: string, filters: object): number =>
        list(channel, { filters }).total;
      expect(figures["arrivals"]).toBe(
        count("bookings.room", { state: ["active"], arrival: { to: day } })
      );
      expect(figures["inHouse"]).toBe(
        count("bookings.room", { state: ["in_house"] })
      );
      expect(figures["departures"]).toBe(
        count("bookings.room", { state: ["in_house"], departure: { to: day } })
      );
      expect(figures["notices"]).toBe(count("stays.notice", { open: true }));
      const calendar = call<{ free: { on: string; free: number }[] }>(
        "rooms.calendar",
        { from: day, days: 7 }
      );
      expect(calendar.free[0]).toEqual({
        on: day,
        free: figures["freeTonight"],
      });
      const nights = report("occupancy", {
        period: { from: day, to: calendar.free.at(-1)?.on },
        by: "day",
      }).rows;
      expect(
        nights.map((row) => ({
          on: row["day"],
          free: (row["rooms"] as number) - (row["sold"] as number),
        }))
      ).toEqual(calendar.free);
    };
    for (let day = 0; day < 6; day += 1) {
      check();
      days(1);
    }
  });

  it("are read in a booking, its rooms and the report of what is to come", () => {
    const { detail, list, report } = month();
    const total = (rows: readonly { [key: string]: unknown }[]): number =>
      rows.reduce((sum, row) => sum + (row["total"] as number), 0);
    const bookings = list("bookings.booking", {
      filters: { state: ["confirmed", "option"] },
    }).rows;
    for (const booking of bookings) {
      const { rooms } = detail(booking);
      expect(total(rooms)).toBe(booking["total"]);
      for (const room of rooms)
        expect(room.nightly.reduce((sum, night) => sum + night.amount, 0)).toBe(
          room.total
        );
    }
    expect(report("upcoming").totals["amount"]).toBe(total(bookings));
  });
});
