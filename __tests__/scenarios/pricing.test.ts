import { describe, expect, it } from "vitest";

import { DAY, on, openHouse, smallHotel, tl } from "../support/house";

type Line = {
  roomTypeId: string;
  board: string;
  season: string | null;
  price: number;
  weekend: number | null;
};
type Revision = {
  id: string;
  version: number;
  effectiveFrom: string;
  lines: Line[];
};
type Tariff = {
  current: Revision | null;
  draft: Revision | null;
  history: Revision[];
  boards: { value: string }[];
};

describe("the price list", () => {
  it("is written as a draft, comes into force on its day and is told apart from the old one", () => {
    const { call, clock, issue, setting, standard, want } = smallHotel();
    const read = () => call<Tariff>("pricing.tariff.read");
    setting("pricing.seasons", [
      { code: "yaz", name: "Yaz", from: "06-15", to: "09-15" },
    ]);
    const line = (season: string | null, price: number) => ({
      roomTypeId: standard.id,
      board: "BB",
      season,
      price,
      weekend: null,
      single: null,
      extra: null,
      minNights: 1,
    });
    const save = (lines: object[], version: number | null = null) =>
      call<Revision>("pricing.tariff.save", {
        effectiveFrom: on(10),
        version,
        lines,
      });
    const draft = save([line(null, tl(4_000)), line("yaz", tl(7_000))]);
    expect(
      issue("pricing.tariff.save", {
        effectiveFrom: on(10),
        version: null,
        lines: [line(null, 1)],
      }).code
    ).toBe("CONFLICT");
    expect(
      issue("pricing.tariff.save", {
        effectiveFrom: on(10),
        version: draft.version,
        lines: [line(null, tl(1)), line(null, tl(2))],
      }).code
    ).toBe("INVALID");
    expect(read().draft?.lines).toHaveLength(2);
    const price = (from: number) =>
      call<{ total: number }>("pricing.quote", want(standard, from, 1)).total;
    expect(price(13)).toBe(tl(3_000));
    call("pricing.tariff.publish", {
      revision: draft.id,
      version: draft.version,
    });
    expect(price(6)).toBe(tl(3_000));
    expect(price(13)).toBe(tl(4_000));
    // 1 July 2027.
    expect(price(191)).toBe(tl(7_000));
    // An agreed price is told with its tax too, whatever the list says.
    expect(
      call("pricing.quote", { ...want(standard, 6, 2), total: tl(2_200) })
    ).toMatchObject({ total: tl(2_200), lodgingTax: tl(20) });
    clock.now += 11 * 86_400_000;
    expect(read()).toMatchObject({
      current: { effectiveFrom: on(10) },
      draft: null,
    });
    expect(read().history).toHaveLength(2);
  });

  it("is raised as a whole or in a part, first seen and then written", () => {
    const { call, issue, setting, standard, suite } = smallHotel();
    setting("pricing.seasons", [
      { code: "yaz", name: "Yaz", from: "06-15", to: "09-15" },
    ]);
    const by = (more: object) => ({
      change: { kind: "percent", percent: 1_000 },
      step: 5_000,
      effectiveFrom: on(1),
      ...more,
    });
    const seen = call<{ raised: { after: number }[]; skipped: object[] }>(
      "pricing.tariff.raisePreview",
      by({ roomTypes: [suite.id] })
    );
    expect(seen.raised.length).toBeGreaterThan(0);
    expect(call<Tariff>("pricing.tariff.read").draft).toBeNull();
    const draft = call<Revision>(
      "pricing.tariff.bulkRaise",
      by({ roomTypes: [suite.id] })
    );
    const priceOf = ({ lines }: Revision, type: string) =>
      lines.find(({ roomTypeId }) => roomTypeId === type)?.price;
    expect(priceOf(draft, suite.id)).toBe(tl(6_600));
    expect(priceOf(draft, standard.id)).toBe(tl(3_000));
    const again = call<Revision>("pricing.tariff.bulkRaise", {
      ...by({}),
      change: { kind: "amount", amount: tl(100) },
    });
    expect(priceOf(again, standard.id)).toBe(tl(3_100));
    expect(
      issue(
        "pricing.tariff.raisePreview",
        by({ change: { kind: "percent", percent: 0 } })
      ).fields[0]?.message
    ).toBe("Oranı yazın.");
    call("pricing.tariff.discard", {
      revision: again.id,
      version: again.version,
    });
    expect(call<Tariff>("pricing.tariff.read").draft).toBeNull();
    expect(
      issue("pricing.tariff.raisePreview", by({ seasons: ["yaz"] })).message
    ).toContain("Seçime uyan");
  });

  it("is empty at first and says so", () => {
    const { call, issue, room, type, want } = openHouse();
    expect(call<Tariff>("pricing.tariff.read")).toMatchObject({
      current: null,
      draft: null,
      history: [],
    });
    const kind = type("Standart");
    room(kind, "1");
    expect(
      issue("pricing.tariff.raisePreview", {
        change: { kind: "percent", percent: 10 },
        effectiveFrom: DAY,
      }).code
    ).toBe("NOT_FOUND");
    expect(issue("pricing.quote", want(kind, 0, 1)).message).toContain("fiyat");
    expect(
      issue("pricing.quote", want({ ...kind, id: "yok" }, 0, 1)).code
    ).toBe("NOT_FOUND");
    expect(call("rooms.availability", want(kind, 0, 1))).toMatchObject([
      { prices: [] },
    ]);
  });

  it("goes to Excel and back a line at a time", () => {
    const { add, call, engine, issue, list, setting, standard, suite } =
      smallHotel();
    setting("pricing.seasons", [
      { code: "yaz", name: "Yaz", from: "06-15", to: "09-15" },
    ]);
    const draft = () => call<Tariff>("pricing.tariff.read").draft;
    expect(list("pricing.price", { search: "standart" }).total).toBe(1);
    const summer = add("pricing.price", {
      room_type: standard.id,
      board: "BB",
      season: "YAZ",
      price: tl(8_000),
    });
    expect(summer["label"]).toBe("Standart · Oda ve kahvaltı · Yaz");
    expect(draft()?.lines).toHaveLength(3);
    expect(
      issue("pricing.price:save", {
        room_type: standard.id,
        board: "BB",
        season: "Kış",
        price: 1,
      }).fields[0]
    ).toMatchObject({ field: "season" });
    const kept = list("pricing.price", { search: "suit" }).rows[0];
    if (kept === undefined) throw new Error("no line");
    add("pricing.price", {
      room_type: suite.id,
      board: "BB",
      price: tl(6_500),
      min_nights: 2,
    });
    // A line has no UUID, so only an import's undo takes one back, in the data process.
    const { data, record } = engine();
    const takeBack = (line: { id: string }): void => {
      data.transaction(() => {
        record("season_price").remove(
          { id: line.id, version: 1 },
          line as never
        );
      });
    };
    // The line of the list in force comes back, and with the last change the draft goes.
    takeBack(kept);
    expect(
      draft()?.lines.find(({ roomTypeId }) => roomTypeId === suite.id)?.price
    ).toBe(tl(6_000));
    takeBack(summer);
    expect(draft()).toBeNull();
    // Taken out of the list in force, a line is out of the draft that is opened for it.
    takeBack(kept);
    expect(draft()?.lines).toHaveLength(1);
    // A season taken out of the settings leaves its lines on the list, under its code.
    const price = { room_type: standard.id, board: "BB", price: tl(8_000) };
    add("pricing.price", { ...price, season: "YAZ" });
    setting("pricing.seasons", []);
    add("pricing.price", { ...price, price: tl(3_100) });
    expect(draft()?.lines.map(({ season }) => season)).toContain("yaz");
  });

  it("has the ready extras once, without a price nobody wrote", () => {
    const { call, change, list } = openHouse();
    const { extras } = call<{ extras: number }>("pricing.setup");
    expect(extras).toBeGreaterThan(3);
    expect(call("pricing.setup")).toEqual({ extras: 0 });
    expect(list("pricing.extra", { filters: { active: true } }).total).toBe(0);
    const [first] = list("pricing.extra").rows;
    if (first === undefined) throw new Error("no extra");
    expect(
      ["person_night", "night", "person", "piece"].map(
        (per) =>
          change("pricing.extra", first, {
            per,
            sale_price: 200 * 10_000,
            active: true,
          })["per"]
      )
    ).toEqual(["person_night", "night", "person", "piece"]);
  });
});
