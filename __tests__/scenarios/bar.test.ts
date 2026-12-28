// The bottom bar and the line under the accounts say what the lists they open say.
import { barLists } from "@handijitcom/engine-accommodation";
import { expect, it } from "vitest";

import { on, smallHotel, tl } from "../support/house";
import type { Row, Values } from "../support/house";

it("counts the rooms, what is owed and the money as their lists do", () => {
  const house = smallHotel();
  const bar = () => house.call<Record<string, number>>("dashboard.bar");
  expect(bar()).toEqual({
    occupied: 0,
    arriving: 0,
    leaving: 0,
    receivable: 0,
    cash: 0,
    bank: 0,
  });
  const [first, second] = [0, 1].map(() =>
    house.book([house.want(house.standard, 0, 1)])
  ) as [Row, Row];
  // One that never came and one still to come.
  house.book([house.want(house.standard, 3, 1)]);
  house.checkIn(first, house.rooms[0]);
  house.call("billing.collect", {
    booking: first.id,
    amount: tl(500),
    method: "cash",
  });
  house.call("billing.collect", {
    booking: second.id,
    amount: tl(200),
    method: "wire_transfer",
  });
  expect(bar()).toMatchObject({ occupied: 1, arriving: 1, leaving: 0 });
  house.days(1);
  house.call("folio.postNights");
  const said = bar();
  expect(said).toMatchObject({
    occupied: 1,
    arriving: 1,
    leaving: 1,
    cash: tl(500),
    bank: tl(200),
  });
  for (const [id, { filters }] of Object.entries(barLists(on(1))))
    expect(house.list("bookings.room", { filters }).total, id).toBe(said[id]);
  const { rows } = house.call<{ rows: { balance: number }[] }>(
    "party.account.debtors",
    {}
  );
  expect(said["receivable"]).toBeGreaterThan(0);
  expect(rows.reduce((sum, { balance }) => sum + balance, 0)).toBe(
    said["receivable"]
  );
});

it("adds up every account of the tab and of the search, not a page's alone", () => {
  const house = smallHotel();
  for (const offset of [0, 3, 6]) {
    const booking = house.book([house.want(house.standard, offset, 1)]);
    house.call("folio.post", {
      booking: booking.id,
      description: "Çamaşır",
      unitPrice: (100 + offset) * 10_000,
    });
    house.call("billing.collect", {
      booking: booking.id,
      amount: tl(40),
      method: "cash",
    });
  }
  const read = (query: Values) =>
    house.call<{ count: number; sums: Record<string, number> }>(
      "folio.folio:totals",
      query
    );
  expect(read({ filters: { state: ["open"] } })).toEqual({
    count: 3,
    sums: { charged: tl(309), paid: tl(120), left: tl(189) },
  });
  expect(read({ filters: { state: ["paid"] } }).count).toBe(0);
  const [one] = house.list("folio.folio").rows as [Row];
  expect(read({ search: String(one["code"]), filters: {} })).toEqual({
    count: 1,
    sums: {
      charged: one["charged"],
      paid: one["paid"],
      left: one["left"],
    },
  });
});
