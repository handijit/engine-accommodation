// A receipt and an invoice say by themselves whose they are and what for: the room, the days, the
// booking and the guest's phone.
import { expect, it } from "vitest";

import { smallHotel, tl } from "../support/house";
import type { Row } from "../support/house";

const PHONE = "0532 111 22 33";
const STAY = "Oda 101, 22.12.2026 – 24.12.2026 konaklaması";

it("says on each paper of money whose it is and what it is for", () => {
  const house = smallHotel();
  const text = (output: string, record: string): string =>
    house
      .call<{ html: string }>("outputs.render", { output, record })
      .html.replace(/<[^>]+>/gu, " ")
      .replace(/\s+/gu, " ");
  const booking = house.book([house.want(house.standard, 0, 2)], {
    phone: "0532 111 22 33",
  });
  const stay = house.checkIn(booking, house.rooms[0]);
  const pay = (lira: number) =>
    house.call<Row & { output: string }>("billing.collect", {
      booking: booking.id,
      amount: tl(lira),
      method: "cash",
    });
  const kapora = pay(500);
  expect(kapora.output).toBe("down-payment");
  expect(text("down-payment", kapora.id)).toContain(PHONE);
  house.days(1);
  house.call("folio.postNights");
  const paid = pay(700);
  expect(paid.output).toBe("payment");
  // Who paid is said once: the account taken on is the till's own word.
  for (const [output, { id }] of [
    ["down-payment", kapora],
    ["payment", paid],
  ] as const) {
    expect(text(output, id).split("Ayşe Yılmaz")).toHaveLength(2);
    expect(text(output, id)).not.toContain("HS-");
  }
  house.days(1);
  const { invoices } = house.checkOut([stay], { withInvoice: true });
  for (const said of [
    text("payment", paid.id),
    text("invoice", invoices[0]?.id as string),
  ]) {
    expect(said).toContain(STAY);
    expect(said).toContain(String(booking["code"]));
    expect(said).toContain(PHONE);
  }
});

it("says nothing of a stay where money is of no booking", () => {
  const house = smallHotel();
  const guest = house.add("party.account", {
    name: "Ece Can",
    kind: "guest",
    phone: null,
  });
  const paid = house.call<Row>("billing.collect", {
    guest: guest.id,
    amount: tl(100),
    method: "cash",
    accept: ["over_debt"],
  });
  const { html } = house.call<{ html: string }>("outputs.render", {
    output: "payment",
    record: paid.id,
  });
  expect(html).toContain("Ece Can");
  expect(html).not.toContain("konaklaması");
});
