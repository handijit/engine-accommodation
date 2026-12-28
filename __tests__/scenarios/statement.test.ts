import { expect, it } from "vitest";

import { on, smallHotel, tl } from "../support/house";
import type { Row } from "../support/house";

type Line = {
  type: string;
  no: string;
  about: { label: string; documentId: string } | null;
  description: string;
  debit: number;
  credit: number;
};

it("says of every row what it is, the booking it is of and how the money moved", () => {
  const house = smallHotel();
  const { id: guest } = house.add("party.account", {
    name: "Mehmet Kaya",
    kind: "guest",
  });
  const lines = (): Line[] =>
    house.call<{ rows: Line[] }>("party.account.statement", { guest }).rows;
  const booking = house.book([house.want(house.standard, 0, 1)], { guest });
  const code = String(house.get("bookings.booking", booking.id)["code"]);
  const collect = (to: Partial<Row>, method: string): Row =>
    house.call("billing.collect", {
      ...to,
      amount: tl(100),
      method,
      accept: ["over_debt"],
    });
  // No room is given yet: the booking alone is named.
  collect({ booking: booking.id } as never, "card");
  expect(lines()).toMatchObject([
    { type: "Tahsilat", about: { label: code }, description: "Kart" },
  ]);
  const stay = house.checkIn(booking, house.rooms[0]);
  house.checkOut([stay]);
  // Money for no booking, and what went back.
  collect({ guest } as never, "cash");
  house.call("billing.pay", {
    guest,
    amount: tl(100),
    method: "wire_transfer",
    note: "Fazla alınmış",
  });
  const about = { label: `${code}, oda 101`, documentId: booking.id };
  const rows = lines();
  expect(rows.find(({ type }) => type === "Konaklama")).toMatchObject({
    about,
    description: `${on(0).split("-").reverse().join(".")} – ${on(1).split("-").reverse().join(".")}`,
  });
  expect(rows.filter(({ type }) => type === "Tahsilat")).toMatchObject([
    { about, description: "Kart" },
    { about, description: "Kart" },
    { about: null, description: "Nakit" },
  ]);
  expect(rows.at(-1)).toMatchObject({
    type: "Ödeme",
    about: null,
    description: "Havale, Fazla alınmış",
    debit: tl(100),
  });
});

it("names no booking for money that paid for more than one", () => {
  const house = smallHotel();
  const { id: guest } = house.add("party.account", {
    name: "Mehmet Kaya",
    kind: "guest",
  });
  for (const room of house.rooms.slice(0, 2)) {
    const booking = house.book([house.want(house.standard, 0, 1)], { guest });
    house.checkIn(booking, room);
  }
  // A night each on an account of its own, for one payment to close.
  house.days(1);
  house.call("folio.postNights", {});
  house.call("billing.collect", {
    guest,
    amount: tl(4_000),
    method: "cash",
    accept: ["over_debt"],
  });
  const { rows } = house.call<{ rows: Line[] }>("party.account.statement", {
    guest,
  });
  expect(
    rows.find(({ type }) => type === "Tahsilat")?.about ?? null
  ).toBeNull();
});
