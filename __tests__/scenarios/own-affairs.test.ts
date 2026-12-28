// A paper tells of the business it is about: what somebody owed before stands in the statement of their
// account only. And a list opens with every time in it: what is years old is there without a filter.
import { expect, it } from "vitest";

import { smallHotel, tl } from "../support/house";
import type { House, Row } from "../support/house";

type Account = Row & { guest: string; left: number };

const accountOf = (house: House, booking: Row): Account =>
  house.call<Account[]>("folio.ofBooking", {
    booking: booking.id,
  })[0] as Account;

/** The same person: a debt left years ago, and a stay of today with a deposit and an invoice. */
const known = () => {
  const house = smallHotel();
  const before = house.book([house.want(house.standard, 0, 1)]);
  house.call("bookings.cancelWithFee", {
    booking: before.id,
    fee: tl(1_111) + 37,
  });
  const old = accountOf(house, before);
  house.call("folio.close", { folio: old.id, asDebt: true });
  house.days(3 * 365);
  return { house, before, old, guest: old.guest };
};

it("no paper but the account's statement tells what was owed before", () => {
  const { house, guest, old } = known();
  const now = 3 * 365;
  house.prices(
    [{ roomTypeId: house.standard.id, price: tl(3_000) }],
    house.today().day
  );
  const booking = house.book([house.want(house.standard, now, 2)], { guest });
  const deposit = house.call<Row>("billing.collect", {
    booking: booking.id,
    amount: tl(500),
    method: "cash",
  });
  const papers: (readonly [string, string])[] = [
    ["down-payment", deposit.id],
    ["confirmation", booking.id],
  ];
  const stay = house.checkIn(booking, house.rooms[0]);
  const folio = accountOf(house, booking);
  expect(folio.guest).toBe(old.guest);
  papers.push(["registration-card", stay], ["folio-statement", folio.id]);
  const part = house.call<Row>("billing.collect", {
    folio: folio.id,
    amount: tl(700),
    method: "cash",
  });
  const print = (output: string, record: string): string =>
    house
      .call<{ html: string }>("outputs.render", { output, record })
      .html.replaceAll(/\s+/gu, " ");
  const early = papers.map(([output, record]) => print(output, record));
  house.days(2);
  house.call("folio.postNights");
  const { invoices, papers: paid } = house.checkOut([stay], {
    withInvoice: true,
  });
  const late = [
    ["payment", part.id],
    ...paid.map(({ id }) => ["payment", id]),
    ...invoices.map(({ id }) => ["invoice", id]),
    ["folio-statement", folio.id],
  ].map(([output = "", record = ""]) => print(output, record));
  expect(invoices).toHaveLength(1);
  expect(paid.length).toBeGreaterThan(0);
  for (const html of [...early, ...late]) {
    expect(html).toMatch(/\d,\d{2} TL|Kayıt|Teyit/iu);
    expect(html).not.toContain("1.111,37");
    expect(html).not.toMatch(
      /(?:önceki|eski|toplam) (?:borç|bakiye)|devreden/iu
    );
  }
  // Where it belongs.
  expect(print("account-statement", guest)).toContain("1.111,37");
});

it("lists open with what is years old in them, counted", () => {
  const { house, before, old } = known();
  for (const [channel, id] of [
    ["bookings.booking", before.id],
    ["folio.folio", old.id],
  ] as const) {
    const { rows, total } = house.list(channel);
    expect(rows.map((row) => row.id)).toContain(id);
    expect(total).toBe(rows.length);
  }
});

it("the papers speak of an address and a deposit only when there is one", () => {
  const house = smallHotel();
  const booking = house.book([house.want(house.standard, 0, 2)]);
  const print = (output: string, record: string): string =>
    house.call<{ html: string }>("outputs.render", { output, record }).html;
  expect(print("confirmation", booking.id)).not.toMatch(/Kapora:|0,00 TL/u);
  house.call("billing.collect", {
    booking: booking.id,
    amount: tl(500),
    method: "cash",
  });
  expect(print("confirmation", booking.id)).toMatch(
    /Kapora:<\/strong> 500,00 TL/u
  );
  const stay = house.checkIn(booking, house.rooms[0]);
  const { guest } = accountOf(house, booking);
  const papers = () => [
    print("registration-card", stay),
    print("privacy-notice", guest),
  ];
  for (const html of papers()) expect(html).not.toContain("yukarıdaki adres");
  const { version } = house.call<Row & { version: number }>("core.company.get");
  house.call("core.company.save", {
    version,
    name: "Deniz Otel Ltd. Şti.",
    address: "Sahil Cad. 1",
  });
  for (const html of papers()) {
    expect(html).toContain("yukarıdaki adrese");
    expect(html).not.toContain("Şti..");
  }
});
