import {
  assignRooms,
  capacityIssue,
  childPercent,
  freeByNight,
  freeRooms,
  identityIssues,
  invoicedLines,
  leftLabel,
  lodgingTaxRate,
  NATIONALITIES,
  nightCount,
  nightsOf,
  roomConflicts,
  soldOutNights,
  suggestColumns,
  tariffIssues,
  tariffLines,
  tariffRows,
  weekdayOf,
} from "@handijitcom/engine-accommodation";
import type {
  ChargedLine,
  GuestIdentity,
  HousePlan,
  Take,
  TariffLine,
} from "@handijitcom/engine-accommodation";
import { describe, expect, it } from "vitest";

import { tckn } from "../support/house";

const take = (
  id: string,
  roomId: string | null,
  arrivalOn: string,
  departureOn: string,
  more: Partial<Take> = {}
): Take => ({
  id,
  kind: "booking",
  roomId,
  typeId: "std",
  arrivalOn,
  departureOn,
  isIn: false,
  ...more,
});
const plan = (takes: readonly Take[]): HousePlan => ({
  holds: [],
  today: "2026-12-22",
  rooms: [
    { id: "1", typeId: "std", isSellable: true },
    { id: "2", typeId: "std", isSellable: true },
    { id: "3", typeId: "std", isSellable: false },
    { id: "9", typeId: "suite", isSellable: true },
  ],
  takes,
});
const days = (arrivalOn: string, departureOn: string) => ({
  arrivalOn,
  departureOn,
});

describe("the nights of a stay", () => {
  it("hold the arrival and not the departure, over a clock change too", () => {
    expect(nightsOf(days("2027-03-27", "2027-03-29"))).toEqual([
      "2027-03-27",
      "2027-03-28",
    ]);
    expect(nightCount(days("2026-12-22", "2026-12-20"))).toBe(-2);
    expect(nightsOf(days("2026-12-22", "2026-12-20"))).toEqual([]);
    expect(weekdayOf("2026-12-27")).toBe(0);
  });
});

describe("the rooms left", () => {
  it("give a room back on the day it is left, unless the guest is still in", () => {
    const leaves = take("a", "1", "2026-12-20", "2026-12-21");
    const tonight = days("2026-12-22", "2026-12-23");
    expect(roomConflicts("1", tonight, plan([leaves]))).toEqual([]);
    expect(
      roomConflicts("1", tonight, plan([{ ...leaves, isIn: true }]))
    ).toHaveLength(1);
    expect(
      roomConflicts(
        "1",
        { ...tonight, except: "a" },
        plan([{ ...leaves, isIn: true }])
      )
    ).toEqual([]);
  });

  it("count who waits for a room in the type sold, who has one in the room's own", () => {
    const night = days("2026-12-24", "2026-12-25");
    const free = (type: string, takes: Take[]): number | undefined =>
      freeByNight(type, night, plan(takes))[0]?.free;
    const waiting = take("a", null, "2026-12-24", "2026-12-25");
    const upgraded = take("b", "9", "2026-12-24", "2026-12-25");
    expect(free("std", [])).toBe(2);
    expect(free("std", [waiting])).toBe(1);
    expect(free("std", [upgraded])).toBe(2);
    expect(free("suite", [upgraded])).toBe(0);
    expect(
      free("std", [waiting, { ...waiting, id: "c" }, { ...waiting, id: "d" }])
    ).toBe(-1);
    expect(soldOutNights("suite", night, plan([upgraded]))).toEqual([
      "2026-12-24",
    ]);
  });

  it("offer first the room left closest before the arrival", () => {
    const asked = days("2026-12-26", "2026-12-28");
    expect(
      freeRooms(
        "std",
        asked,
        plan([
          take("a", "1", "2026-12-20", "2026-12-23"),
          take("b", "2", "2026-12-20", "2026-12-26"),
          take("c", "2", "2026-12-18", "2026-12-20"),
        ])
      )
    ).toEqual(["2", "1"]);
    expect(
      freeRooms(
        "std",
        asked,
        plan([
          take("a", "1", "2026-12-20", "2026-12-26"),
          take("b", "2", "2026-12-20", "2026-12-23"),
        ])
      )
    ).toEqual(["1", "2"]);
  });

  it("go to the longest stay first and never to two", () => {
    const waiting = [
      { id: "short", typeId: "std", ...days("2026-12-24", "2026-12-25") },
      { id: "long", typeId: "std", ...days("2026-12-24", "2026-12-28") },
      { id: "late", typeId: "std", ...days("2026-12-25", "2026-12-26") },
    ];
    const given = assignRooms(
      waiting,
      plan([take("x", "1", "2026-12-26", "2026-12-28")])
    );
    expect(
      Object.fromEntries(given.map((one) => [one.id, one.roomId]))
    ).toEqual({ long: "2", short: "1", late: "1" });
  });
});

it("a channel's columns are known by their headers, in either language", () => {
  expect(
    suggestColumns(["Booking number", "Misafir", "Check-in", "Çıkış", "Xyz"])
  ).toMatchObject({ reference: 0, name: 1, arrival: 2, departure: 3 });
  expect(suggestColumns(["Xyz"])).toEqual({});
});

describe("a guest's identity", () => {
  const guest: GuestIdentity = {
    firstName: "Ayşe",
    lastName: "Yılmaz",
    nationality: "TR",
    idKind: "tckn",
    idNo: tckn(1),
    birthOn: null,
    gender: "",
    fatherName: "",
    motherName: "",
    isWithParent: false,
  };
  const fields = (more: Partial<GuestIdentity>) =>
    identityIssues({ ...guest, ...more }).map(({ field }) => field);
  it("is whole with a name and a paper of the right kind", () => {
    expect(fields({})).toEqual([]);
    expect(fields({ firstName: " ", lastName: "" })).toEqual([
      "firstName",
      "lastName",
    ]);
    expect(fields({ idKind: "passport", idNo: "U123" })).toEqual(["idKind"]);
    expect(fields({ idNo: "" })).toEqual(["idNo"]);
    expect(fields({ idNo: "12345678901" })).toEqual(["idNo"]);
    expect(
      fields({ nationality: "DE", idKind: "passport", idNo: "C01X" })
    ).toEqual([]);
    expect(fields({ idNo: "", isWithParent: true })).toEqual([]);
  });
  it("is of a country the user finds by its Turkish name", () => {
    expect(NATIONALITIES[0]).toEqual({ value: "TR", label: "Türkiye" });
    expect(NATIONALITIES).toContainEqual({ value: "DE", label: "Almanya" });
    expect(NATIONALITIES.length).toBeGreaterThan(200);
  });
});

it("names what stands between an account and its payments", () => {
  expect(leftLabel(100, 0)).toBe("Kalan");
  expect(leftLabel(-100, 500)).toBe("Önden ödenen");
  expect(leftLabel(-100, 0)).toBe("Fazla ödeme");
});

describe("the price list's lines", () => {
  const line = (more: Partial<TariffLine> = {}): TariffLine => ({
    roomTypeId: "std",
    board: "BB",
    season: null,
    price: 300_000,
    weekend: null,
    single: null,
    extra: null,
    minNights: 1,
    ...more,
  });
  it("are read back from the rows as they were written", () => {
    const lines = [
      line(),
      line({ season: "yaz", weekend: 360_000, single: 240_000, minNights: 3 }),
      line({ board: "HB", single: 240_000, extra: 100_000 }),
    ];
    // The package keeps every condition as a list.
    const rows = tariffRows(lines, () => "x").map((row) => ({
      ...row,
      when: Object.fromEntries(
        Object.entries(row.when ?? {}).map(([key, value]) => [
          key,
          [value].flat(),
        ])
      ),
    }));
    expect(tariffLines(rows as never)).toEqual(lines);
  });
  it("say which is written twice, and when there are too many", () => {
    expect(tariffIssues([line(), line({ season: "yaz" }), line()])).toEqual([
      expect.objectContaining({ field: "lines.2.season" }),
    ]);
    expect(
      tariffIssues(
        Array.from({ length: 1_001 }, (_, index) =>
          line({ roomTypeId: String(index) })
        )
      )
    ).toEqual([expect.objectContaining({ field: "lines" })]);
  });
  it("take each child by age, and only as many as the room holds", () => {
    const rates = [
      { to: 12, percent: 50 },
      { to: 6, percent: 0 },
    ];
    expect([6, 7, 13].map((age) => childPercent(rates, age))).toEqual([
      0, 50, 100,
    ]);
    const room = { baseAdults: 2, maxAdults: 2, maxChildren: 0 };
    expect(
      capacityIssue(room, { adults: 1, childAges: [3] })?.message
    ).toContain("çocuk almaz");
    expect(
      capacityIssue(
        { ...room, maxChildren: 1 },
        { adults: 1, childAges: [3, 4] }
      )?.message
    ).toContain("en çok 1 çocuk");
    expect(capacityIssue(room, { adults: 2, childAges: [] })).toBeNull();
  });
});

describe("the lines of an invoice", () => {
  const line = (id: string, more: Partial<ChargedLine>): ChargedLine => ({
    id,
    about: "room",
    description: id,
    quantity: 10_000,
    unitPrice: null,
    amount: 100_000,
    vatRate: 1_000,
    isCardless: false,
    sourceId: "a",
    nightOn: "2026-12-22",
    ...more,
  });
  const lines = (...given: ChargedLine[]) =>
    invoicedLines(given, (room) => `Oda ${room}`);

  it("group the nights of a room, by the day when each cost the same", () => {
    const next = line("n2", { nightOn: "2026-12-23" });
    // Moved here later, an earlier night is still the first.
    expect(lines(next, line("n1", {}))).toMatchObject([
      {
        description: "Geceleme, Oda a, 22.12.2026 – 23.12.2026 (2 gece)",
        quantity: 20_000,
        unitCode: "DAY",
        unitPrice: 10_000_000,
      },
    ]);
    expect(lines(line("n1", { amount: 90_000 }), next)).toMatchObject([
      { quantity: 10_000, unitCode: "C62", unitPrice: 19_000_000 },
    ]);
  });

  it("spread a discount and its tax over the rooms, and leave out what is free", () => {
    expect(
      lines(
        line("n1", { amount: 50_000 }),
        line("t1", { about: "lodging_tax", sourceId: "n1", amount: 455 }),
        line("n2", { sourceId: "b" }),
        line("t2", { about: "lodging_tax", sourceId: "n2", amount: 909 }),
        line("d", { about: "room_discount", sourceId: null, amount: -70_000 }),
        line("td", { about: "lodging_tax", sourceId: "d", amount: -636 }),
        line("e", { about: "extra", amount: 5_000 }),
        line("x", { about: "extra_discount", sourceId: "e", amount: -1_000 }),
        line("f", { about: "extra", amount: 0 })
      )
    ).toMatchObject([
      { discount: 50_000, tax: 0 },
      { discount: 20_000, tax: 728 },
      { description: "e", unitPrice: 500_000, discount: 1_000 },
    ]);
  });

  it("know the rate of a night's own day", () => {
    const rates = [
      { from: "2026-01-01", to: "2026-12-31", rate: 100 },
      { from: "2028-01-01", to: null, rate: 200 },
    ];
    expect(
      ["2026-06-01", "2027-06-01", "2030-06-01"].map((day) =>
        lodgingTaxRate(rates, day)
      )
    ).toEqual([100, 0, 200]);
  });
});
