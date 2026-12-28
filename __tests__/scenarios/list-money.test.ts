import { describe, expect, it } from "vitest";

import { on, openHouse, tl } from "../support/house";
import type { House, Row } from "../support/house";

/** One type of room at 1.100 TL a night with its VAT, 1 % lodging tax these days: 10 TL a night beside it. */
const NIGHT = 1_100;
const TAX = 10;
const open = () => {
  const house = openHouse();
  const standard = house.type("Standart", { max_adults: 3 });
  const rooms = ["101", "102"].map((code) => house.room(standard, code));
  house.prices([{ roomTypeId: standard.id, price: tl(NIGHT) }]);
  const book = (nights: number, more = {}): Row =>
    house.book([house.want(standard, 0, nights)], more);
  return { book, house, rooms: rooms as [Row, Row], standard };
};
const MONEY = ["amount", "paid", "left"] as const;
/** A booking's money as its list and its own card say it: the same. */
const moneyOf = (house: House, { id }: Row): unknown => {
  const pick = (row: Row) => MONEY.map((key) => row[key]);
  const listed = pick(
    house.list("bookings.booking").rows.find((row) => row.id === id) as Row
  );
  expect(pick(house.get("bookings.booking", id))).toEqual(listed);
  return listed;
};

describe("the money in the bookings' list", () => {
  it("counts the nights to come with their tax, before there is an account", () => {
    const { book, house } = open();
    const all = tl(2 * (NIGHT + TAX));
    expect(moneyOf(house, book(2))).toEqual([all, 0, all]);
  });

  it("moves with the deposit, the nights written, an extra and the last payment", () => {
    const { book, house, rooms } = open();
    const booking = book(2);
    const pay = (amount: number): unknown =>
      house.call("billing.collect", {
        booking: booking.id,
        amount: tl(amount),
        method: "cash",
      });
    pay(500);
    const room = 2 * (NIGHT + TAX);
    expect(moneyOf(house, booking)).toEqual([
      tl(room),
      tl(500),
      tl(room - 500),
    ]);
    house.checkIn(booking, rooms[0]);
    house.days(1);
    house.call("folio.postNights");
    // A night of it is on the account now; the sum is the same.
    expect(moneyOf(house, booking)).toEqual([
      tl(room),
      tl(500),
      tl(room - 500),
    ]);
    house.call("folio.post", {
      booking: booking.id,
      description: "Çamaşır",
      unitPrice: 150 * 10_000,
    });
    expect(moneyOf(house, booking)).toEqual([
      tl(room + 150),
      tl(500),
      tl(room - 350),
    ]);
    pay(room - 350);
    expect(moneyOf(house, booking)).toEqual([
      tl(room + 150),
      tl(room + 150),
      0,
    ]);
  });

  it("asks nothing for a cancelled booking and keeps each booking's own", () => {
    const { book, house } = open();
    const [gone, kept] = [book(1), book(1)];
    house.call("bookings.cancel", {
      booking: gone.id,
      version: house.get("bookings.booking", gone.id).version,
      reason: "",
    });
    expect(moneyOf(house, gone)).toEqual([0, 0, 0]);
    expect(moneyOf(house, kept)).toEqual([tl(NIGHT + TAX), 0, tl(NIGHT + TAX)]);
  });

  it("tells the arriving guest what is left of theirs, not what the agency pays", () => {
    const { book, house, rooms } = open();
    const { id: agency } = house.add("party.account", {
      name: "Örnek Turizm",
      kind: "agency",
    });
    const booking = book(1);
    house.call("folio.open", { booking: booking.id });
    const left = (): unknown =>
      house
        .list("bookings.room")
        .rows.find((row) => row["booking"] === booking.id)?.["left"];
    expect(left()).toBe(tl(NIGHT + TAX));
    house.call("folio.route", {
      booking: booking.id,
      kind: "room",
      guest: agency,
    });
    house.checkIn(booking, rooms[0]);
    house.call("folio.post", {
      booking: booking.id,
      description: "Minibar",
      unitPrice: 80 * 10_000,
    });
    expect(left()).toBe(tl(80));
    expect(moneyOf(house, booking)).toEqual([
      tl(NIGHT + TAX + 80),
      0,
      tl(NIGHT + TAX + 80),
    ]);
  });
});

it("names the room of each booking, and the last room and the stays of each guest", () => {
  const { book, house, rooms } = open();
  const { id: guest } = house.add("party.account", {
    name: "Mehmet Kaya",
    kind: "guest",
  });
  const card = (): Row => house.get("party.account", guest);
  expect(card()).toMatchObject({ last_room: null, stays: 0 });
  const booking = book(1, { guest, contactName: "Mehmet Kaya" });
  // A booking is no stay yet.
  expect(card()).toMatchObject({ last_room: null, stays: 0 });
  house.checkIn(booking, rooms[1]);
  expect(card()).toMatchObject({
    last_room: "102",
    stays: 1,
    last_stay: on(0),
  });
  expect(house.get("bookings.booking", booking.id)["room_codes"]).toBe("102");
});
