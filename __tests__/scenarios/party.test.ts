import { describe, expect, it } from "vitest";

import { DAY, openHouse, smallHotel, tl } from "../support/house";

const guest = (name: string, more: object = {}) => ({
  name,
  phone: "0532 100 00 01",
  ...more,
});

describe("the guests", () => {
  it("keep what they like, and the warning about them", () => {
    const { add, change, get, list } = openHouse();
    const card = add("party.account", {
      ...guest("Nil Er"),
      allergy: "Fıstık",
      blacklisted: true,
    });
    expect(card).toMatchObject({ kind: "guest", allergy: "Fıstık" });
    expect(
      ["guest", "company", "agency", "supplier"].map((kind, index) => {
        const { id } = add("party.account", {
          name: `Kart ${String(index)}`,
          kind,
        });
        return get("party.account", id)["kind"];
      })
    ).toEqual(["guest", "company", "agency", "supplier"]);
    change("party.account", card, { allergy: null, diet: "Vegan" });
    expect(get("party.account", card.id)).toMatchObject({
      allergy: null,
      diet: "Vegan",
      blacklisted: true,
      last_stay: null,
    });
    expect(
      list("party.account", { filters: { blacklisted: true } }).total
    ).toBe(1);
    expect(
      list("party.account", { filters: { blacklisted: false } }).total
    ).toBe(4);
  });

  it("owe what they did before the program, listed until it is paid", () => {
    const { add, call, issue, list } = openHouse();
    const card = add("party.account", {
      ...guest("Nil Er"),
      opening_balance: tl(500),
    });
    expect(call("party.account.state", { guest: card.id })).toMatchObject({
      balance: tl(500),
      debts: [{ label: "Devir", open: tl(500) }],
    });
    expect(
      call<{ rows: object[] }>("party.account.statement", {
        guest: card.id,
        from: "2026-01-01",
        to: DAY,
      }).rows
    ).toHaveLength(1);
    expect(call("party.account.debtors", {})).toMatchObject({
      total: 1,
      rows: [{ guest: card.id, phone: "+905321000001" }],
    });
    expect(list("party.account", { filters: { debtor: true } }).total).toBe(1);
    expect(issue("party.account.state", { guest: "yok" }).code).toBe(
      "NOT_FOUND"
    );
  });

  it("are made one of two, their bookings and stays with them", () => {
    const {
      add,
      book,
      call,
      checkIn,
      get,
      issue,
      list,
      rooms,
      standard,
      want,
    } = smallHotel();
    const keep = add("party.account", {
      ...guest("Nil Er"),
      allergy: "Fıstık",
    });
    const gone = add("party.account", {
      ...guest("Nil Eren", { phone: "0532 100 00 02" }),
      diet: "Vegan",
      blacklisted: true,
    });
    const booking = book([want(standard, 0, 1)], { guest: gone.id });
    checkIn(booking, rooms[0]);
    const [same] = call<{ id: string }[]>("party.duplicates.find", {
      name: "Nil Eren",
      phone: "0532 100 00 01",
      exclude: gone.id,
    });
    expect(same?.id).toBe(keep.id);
    expect(call("party.duplicates.find", { name: "Bambaşka Biri" })).toEqual(
      []
    );
    expect(
      issue("party.duplicates.merge", {
        keep: keep.id,
        merge: keep.id,
        version: 1,
      }).code
    ).toBe("INVALID");
    expect(
      issue("party.duplicates.merge", {
        keep: keep.id,
        merge: gone.id,
        version: 99,
      }).code
    ).toBe("CONFLICT");
    call("party.duplicates.merge", {
      keep: keep.id,
      merge: gone.id,
      version: get("party.account", gone.id).version,
    });
    expect(list("party.account").total).toBe(1);
    // What only the other card said is not lost; a warning stays a warning.
    expect(get("party.account", keep.id)).toMatchObject({
      allergy: "Fıstık",
      diet: "Vegan",
      blacklisted: true,
      last_stay: DAY,
    });
    expect(get("bookings.booking", booking.id)["guest"]).toBe(keep.id);
  });

  it("go only without a booking, and come back whole", () => {
    const { add, book, engine, get, remove, standard, want } = smallHotel();
    const card = add("party.account", { ...guest("Nil Er"), diet: "Vegan" });
    const booking = book([want(standard, 0, 1)], { guest: card.id });
    expect(remove("party.account", card)).toBe("CONFLICT");
    expect(remove("bookings.booking", booking)).toBeUndefined();
    expect(remove("party.account", card)).toBeUndefined();
    engine().undo.undo();
    expect(get("party.account", card.id)["diet"]).toBe("Vegan");
  });

  it("stay while a contract or a channel names them", () => {
    const { add, issue, remove } = smallHotel();
    const card = (name: string) =>
      add("party.account", { ...guest(name), kind: "agency" });
    const [agency, site] = [card("Örnek Tur"), card("Örnek Site")];
    add("agency.contract", {
      account: agency.id,
      name: "Kış",
      starts_on: DAY,
      ends_on: "2027-03-01",
    });
    const channel = add("channels.channel", {
      name: "Örnek Site",
      account: site.id,
    });
    expect(remove("party.account", agency)).toBe("CONFLICT");
    expect(
      issue("party.account:remove", { id: site.id, version: site.version })
        .message
    ).toContain("Kanallar");
    expect(remove("channels.channel", channel)).toBeUndefined();
    expect(remove("party.account", site)).toBeUndefined();
  });
});
