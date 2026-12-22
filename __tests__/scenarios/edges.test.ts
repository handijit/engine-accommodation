import { describe, expect, it, vi } from "vitest";

import { DAY, on, openHouse, smallHotel, tl } from "../support/house";
import type { Row } from "../support/house";
import type { House } from "../support/house";

/** The pricing package fails in a way nobody can answer: a fault, not a price that is missing. */
const breakPrices = ({ engine }: Pick<House, "engine">): void => {
  vi.spyOn(engine().services.pricing, "quoteDays").mockImplementation(() => {
    throw new TypeError("a fault of the package");
  });
};

describe("a fault that is no refusal", () => {
  it("is not said as a missing price or a full house", () => {
    const { book, call, engine, standard, want } = smallHotel();
    breakPrices({ engine });
    expect(() => call("pricing.quote", want(standard, 0, 1))).toThrow();
    expect(() => call("rooms.availability", want(standard, 0, 1))).toThrow();
    expect(() => book([want(standard, 0, 1)])).toThrow();
  });
});

describe("the lists", () => {
  it("are asked for what is not, and with nothing but a mark", () => {
    const { book, list, room, rooms, standard, want } = smallHotel();
    room(standard, "104");
    book([want(standard, 0, 1, { room: rooms[0].id })], { phone: "" });
    book([want(standard, 0, 1)]);
    const count = (query: Record<string, unknown>): number =>
      list("bookings.booking", query).total;
    expect(count({ filters: { "room-missing": true } })).toBe(1);
    expect(count({ filters: { "room-missing": false } })).toBe(1);
    expect(count({ filters: { overbooked: false } })).toBe(2);
    expect(count({ search: "-" })).toBe(2);
  });

  it("of guests and notices are written by the check-in alone", () => {
    const { engine } = smallHotel();
    for (const id of ["stay_guest", "guest_notice"])
      expect(() =>
        engine().record(id).save({ id: null, version: null, values: {} }, null)
      ).toThrow("giriş ve çıkış");
  });
});

describe("who is in and who is told of", () => {
  it("are listed by what they are", () => {
    const {
      book,
      call,
      checkIn,
      days,
      firstRoom,
      list,
      rooms,
      standard,
      want,
    } = smallHotel();
    const stay = checkIn(book([want(standard, 0, 2)]), rooms[0]);
    checkIn(book([want(standard, 0, 2)]), rooms[1]);
    const count = (channel: string, filters: object): number =>
      list(channel, { filters }).total;
    days(1);
    call("stays.checkOut", { stays: [stay] });
    expect(count("stays.guest", { "in-house": true })).toBe(1);
    expect(count("stays.guest", { "in-house": false })).toBe(1);
    expect(count("stays.notice", { state: ["overdue"] })).toBe(2);
    expect(count("stays.notice", { state: ["pending"] })).toBe(1);
    expect(count("stays.notice", { open: false })).toBe(0);
    // A free room is asked for with and without the booking being changed.
    const asked = {
      roomType: standard.id,
      arrivalOn: on(1),
      departureOn: on(2),
    };
    expect(call<object[]>("rooms.free", asked)).toHaveLength(2);
    const [inHouse] = list("bookings.booking", {
      filters: { state: ["in_house"] },
    }).rows;
    expect(
      call<object[]>("rooms.free", {
        ...asked,
        except: firstRoom(inHouse as Row).id,
      })
    ).toHaveLength(3);
  });

  it("are asked for by a room that is not there, and told so", () => {
    const { call, issue, want } = openHouse();
    call("core.businessType.apply", { businessType: "boutique" });
    expect(
      issue("bookings.create", {
        contactName: "Nil Er",
        channel: "phone",
        rooms: [want({ id: DAY, version: 1 }, 0, 1)],
      }).code
    ).toBe("NOT_FOUND");
  });
});

describe("a card that is no guest's", () => {
  it("is not offered as the same person", () => {
    const { call, engine } = openHouse();
    const { data, services } = engine();
    data.transaction(() => {
      services.party.contacts.save({
        id: null,
        kind: "customer",
        name: "Nil Er",
      } as never);
    });
    expect(call("party.duplicates.find", { name: "Nil Er" })).toEqual([]);
  });
});

describe("a guest's account", () => {
  it("says what is past its day, and by which paper", () => {
    const { add, call, engine } = smallHotel();
    const card = add("party.account", { name: "Nil Er" });
    const { data, services } = engine();
    data.transaction(() => {
      services.party.ledger.setSourceDebt({
        accountId: card.id,
        sourceType: "test.debt",
        sourceId: card.id,
        amount: tl(750),
        date: on(-10),
        dueOn: on(-3),
        reference: "RZ-000001",
      } as never);
    });
    expect(call("party.account.state", { guest: card.id })).toMatchObject({
      balance: tl(750),
      overdue: tl(750),
      debts: [{ label: "RZ-000001", isOverdue: true, dueOn: on(-3) }],
    });
  });

  it("comes back with its own row", () => {
    const { add, call, get, list, remove } = smallHotel();
    const card = add("party.account", { name: "Nil Er", diet: "Vegan" });
    const { version } = get("party.account", card.id);
    expect(remove("party.account", card)).toBeUndefined();
    expect(list("party.account").total).toBe(0);
    expect(
      call("party.account:restore", { id: card.id, version })
    ).toMatchObject({ name: "Nil Er", diet: "Vegan" });
  });
});

describe("the price list", () => {
  it("keeps the line of a season that is no more", () => {
    const { add, call, list, setting, standard } = smallHotel();
    setting("pricing.seasons", [
      { code: "yaz", name: "Yaz", from: "06-15", to: "09-15" },
    ]);
    add("pricing.price", {
      room_type: standard.id,
      board: "BB",
      season: "Yaz",
      price: tl(8_000),
    });
    setting("pricing.seasons", []);
    expect(list("pricing.price").rows.map((row) => row["season"])).toContain(
      "yaz"
    );
    const { draft } = call<{
      draft: { version: number; lines: object[] };
    }>("pricing.tariff.read");
    call("pricing.tariff.save", {
      effectiveFrom: on(1),
      version: draft.version,
      lines: draft.lines,
    });
  });
});

describe("the first price", () => {
  it("comes from a file into an empty list, and is taken back whole", () => {
    const { add, call, engine, type } = openHouse();
    const kind = type("Standart");
    const line = add("pricing.price", {
      room_type: kind.id,
      board: "BB",
      price: tl(1_000),
    });
    const draft = () =>
      call<{ draft: { effectiveFrom: string } | null }>("pricing.tariff.read")
        .draft;
    expect(draft()?.effectiveFrom).toBe(DAY);
    const { data, record } = engine();
    expect(record("season_price").get("yok")).toBeNull();
    data.transaction(() => {
      record("season_price").remove({ id: line.id, version: 1 }, line as never);
    });
    expect(draft()).toBeNull();
  });

  it("follows the list in force by a day, with a type that is no more", () => {
    const { add, call, days, prices, remove, type } = openHouse();
    const [kept, gone] = [type("Standart"), type("Suit")];
    prices([
      { roomTypeId: kept.id, price: tl(1_000) },
      { roomTypeId: gone.id, price: tl(2_000) },
    ]);
    expect(remove("rooms.room-type", gone)).toBeUndefined();
    const write = (price: number): string => {
      add("pricing.price", { room_type: kept.id, board: "HB", price });
      const { draft } = call<{
        draft: { id: string; version: number; effectiveFrom: string };
      }>("pricing.tariff.read");
      call("pricing.tariff.discard", {
        revision: draft.id,
        version: draft.version,
      });
      return draft.effectiveFrom;
    };
    expect(write(tl(1_500))).toBe(on(1));
    days(3);
    expect(write(tl(1_500))).toBe(on(3));
  });
});

describe("the reports", () => {
  it("say everything when no period is chosen", () => {
    const { book, checkIn, report, rooms, standard, want } = smallHotel();
    checkIn(book([want(standard, 0, 2)]), rooms[0]);
    for (const id of ["nationalities", "upcoming", "cancellations"])
      expect(report(id, {}).rows).toBeDefined();
    expect(
      report("nationalities", { period: { from: null, to: null } }).rows
    ).toMatchObject([{ guests: 1 }]);
    expect(DAY).toBe("2026-12-22");
  });
});
