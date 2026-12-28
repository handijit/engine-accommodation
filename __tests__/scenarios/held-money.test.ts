import { describe, expect, it } from "vitest";

import { openHouse, tl } from "../support/house";
import type { House, Row } from "../support/house";

/** The box at the end of a paper: what was paid for it, by its row's name. */
const boxOf = (house: House, output: string, record: unknown) => {
  const { html } = house.call<{ html: string }>("outputs.render", {
    output,
    record,
  });
  expect(html).not.toMatch(/borcunuz|alacağınız/u);
  const table = /<table class="hd-totals">\s*<tr><td>Ödenen.*?<\/table>/su.exec(
    html
  );
  return Object.fromEntries(
    [
      ...(table?.[0] ?? "").matchAll(
        /<tr><td>(.*?)<\/td><td class="num">(.*?)<\/td><\/tr>/gsu
      ),
    ].map(([, name, value]) => [name, value])
  );
};

/** A guest who owes 500 TL from before, with a stay of one night (2.000 TL) starting today. */
const oldGuest = () => {
  const house = openHouse();
  house.setting("folio.lodgingTax", []);
  const standard = house.type("Standart", { max_adults: 3 });
  const rooms = ["101", "102"].map((code) => house.room(standard, code));
  house.prices([{ roomTypeId: standard.id, price: tl(2_000) }]);
  const guest = house.add("party.account", {
    name: "Mehmet Kaya",
    kind: "guest",
    phone: null,
    opening_balance: tl(500),
  });
  const book = (from: number, to: number): Row =>
    house.book([house.want(standard, from, to)], {
      guest: guest.id,
      contactName: "Mehmet Kaya",
    });
  const kapora = (booking: Row, amount: number): Row =>
    house.call<Row>("billing.collect", {
      booking: booking.id,
      amount,
      method: "cash",
    });
  const booking = book(0, 1);
  /** The stay's invoice, issued as its guest leaves without paying. */
  const invoice = (stay: string): unknown => {
    const { invoices } = house.call<{ invoices: Row[] }>("stays.checkOut", {
      stays: [stay],
      payments: [{ amount: tl(2_000), method: "card" }],
      withInvoice: true,
    });
    const [draft] = invoices as [Row];
    house.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    return draft.id;
  };
  const balance = (): number =>
    house.call<{ balance: number }>("party.account.state", { guest: guest.id })
      .balance;
  return {
    balance,
    book,
    booking,
    guest: guest.id,
    house,
    invoice,
    kapora,
    rooms: rooms as [Row, Row],
  };
};

/** The stay's own money: neither the 500 TL from before nor another booking's kapora. */
const PAID = { Ödenen: "2.000,00 TL", Kalan: "0,00 TL" };

describe("the kapora of another booking", () => {
  it.each(["before", "after"])(
    "is not on a stay's invoice, taken %s its first night",
    (when) => {
      const { balance, book, booking, house, invoice, kapora, rooms } =
        oldGuest();
      const next = book(20, 22);
      if (when === "before") kapora(next, tl(2_000));
      const stay = house.checkIn(booking, rooms[0]);
      house.days(1);
      house.call("folio.postNights");
      if (when === "after") kapora(next, tl(2_000));
      expect(boxOf(house, "invoice", invoice(stay))).toEqual(PAID);
      // The guest's own page still counts it.
      expect(balance()).toBe(-tl(1_500));
    }
  );

  it("has a receipt that speaks of its own money and booking alone", () => {
    const { book, booking, house, kapora } = oldGuest();
    kapora(book(20, 22), tl(2_000));
    const { id } = kapora(booking, tl(1_000));
    expect(boxOf(house, "down-payment", id)).toEqual({});
    const { html } = house.call<{ html: string }>("outputs.render", {
      output: "down-payment",
      record: id,
    });
    expect(html).toContain(
      `Mehmet Kaya adlı müşteriden, ${String(booking["code"])} numaralı rezervasyon (22.12.2026 – 23.12.2026) için <strong>1.000,00 TL</strong>`
    );
    for (const said of ["borcunuz", "alacağınız", "Bu belge", "HS-"])
      expect(html).not.toContain(said);
  });

  it.each([
    ["part of the stay", 500, { Ödenen: "500,00 TL", Kalan: "1.500,00 TL" }],
    ["nothing yet", 0, {}],
  ])("leaves the invoice to say what was paid: %s", (_, part, said) => {
    const { booking, house, kapora, rooms } = oldGuest();
    if (part > 0) kapora(booking, tl(part));
    const stay = house.checkIn(booking, rooms[0]);
    house.days(1);
    const { invoices } = house.call<{ invoices: Row[] }>("stays.checkOut", {
      stays: [stay],
      payments: [],
      asDebt: true,
      withInvoice: true,
    });
    const [draft] = invoices as [Row];
    house.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    expect(boxOf(house, "invoice", draft.id)).toEqual(said);
  });
});
