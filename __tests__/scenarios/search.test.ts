import { expect, it } from "vitest";

import { smallHotel } from "../support/house";

it("finds a booking by the phone, however it is typed", () => {
  const house = smallHotel();
  house.book([house.want(house.suite, 3, 2)], {
    contactName: "Ali Demir",
    phone: "0555 678 43 21",
  });
  house.book([house.want(house.standard, 3, 2)]);
  for (const search of [
    "0555 678 43 21",
    "05556784321",
    "+90 555 678 43 21",
    "678 43 21",
    "4321",
    "ali 0555 678",
  ])
    expect(
      house.list("bookings.booking", { search }).rows,
      search
    ).toMatchObject([{ contact_name: "Ali Demir" }]);
  expect(house.list("bookings.booking", { search: "0555 111" }).total).toBe(0);
});
