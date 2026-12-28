import { describe, expect, it } from "vitest";

import { on, openHouse, smallHotel, tl } from "../support/house";
import type { House, Row, Values } from "../support/house";

type Line = Values & {
  id: string;
  kind: string;
  about: string;
  amount: number;
  isStanding: boolean;
};
type Account = {
  folio: Row & { charged: number; paid: number; left: number; state: string };
  coming: number;
  lines: Line[];
};
/** The booking's accounts. */
const accountsOf = (house: House, booking: Row) =>
  house.call<Account["folio"][]>("folio.ofBooking", { booking: booking.id });
const accountOf = (house: House, id: string): Account =>
  house.call<Account>("folio.detail", { folio: id });
const balance = (house: House, guest: string): number =>
  house.call<{ balance: number }>("party.account.state", { guest }).balance;

describe("an account of a booking (engine document sections 3.4 and 3.5)", () => {
  it("takes a kapora, writes the nights with their tax and closes with an invoice", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 2)]);
    const paper = house.call<{ output: string }>("billing.collect", {
      booking: booking.id,
      amount: tl(1_000),
      method: "card",
    });
    expect(paper.output).toBe("down-payment");
    // Money beyond what is written is a column of its own, never a signed one.
    expect(house.report("open-accounts").rows).toMatchObject([
      { left: null, over: tl(1_000) },
    ]);
    const stay = house.checkIn(booking, house.rooms[0]);
    const [account] = accountsOf(house, booking);
    // Two nights at 3.000 with 1 % of the price without VAT: 27,27 each.
    expect(account).toMatchObject({
      charged: 0,
      paid: tl(1_000),
      left: -tl(1_000),
      coming: tl(6_000) + 5_454,
    });
    house.days(1);
    expect(house.call("folio.postNights")).toEqual({ nights: 1 });
    expect(house.call("folio.postNights")).toEqual({ nights: 0 });
    house.days(1);
    const { accounts } = house.call<{ accounts: { left: number }[] }>(
      "stays.checkOut.preview",
      { stays: [stay] }
    );
    const left = tl(5_000) + 5_454;
    expect(accounts).toMatchObject([{ left }]);
    expect(house.refusal("stays.checkOut", { stays: [stay] })).toBe("BLOCKED");
    const { invoices } = house.call<{ invoices: Row[] }>("stays.checkOut", {
      stays: [stay],
      payments: [{ amount: left, method: "cash" }],
      withInvoice: true,
    });
    const [after] = accountsOf(house, booking) as [Account["folio"]];
    expect(after).toMatchObject({ state: "paid", left: 0 });
    expect(balance(house, after["guest"] as string)).toBe(0);
    const invoice = house.call<{
      document: { totals: { payable: number }; lines: Values[] };
    }>("billing.invoice.detail", { invoice: invoices[0]?.id });
    expect(invoice.document.totals.payable).toBe(tl(6_000) + 5_454);
    expect(invoice.document.lines).toHaveLength(1);
    house.call("billing.invoice.issue", {
      invoice: invoices[0]?.id,
      version: invoices[0]?.version,
    });
    expect(house.refusal("folio.reopen", { folio: after.id })).toBe("CONFLICT");
    const printed = house.call<{ html: string }>("outputs.render", {
      output: "invoice",
      record: invoices[0]?.id,
    });
    expect(printed.html).toContain("Konaklama vergisi");
    expect(printed.html).toContain(on(0).split("-").reverse().join("."));
  });
});

/** A hotel whose nights cost 2.000 with no lodging tax, and one night's words. */
const plainHotel = () => {
  const house = openHouse();
  house.setting("folio.lodgingTax", []);
  const standard = house.type("Standart", { max_adults: 3 });
  const rooms = ["101", "102"].map((code) => house.room(standard, code));
  house.prices([{ roomTypeId: standard.id, price: tl(2_000) }]);
  const card = (name: string, more: Values = {}): Row =>
    house.add("party.account", { name, kind: "guest", phone: null, ...more });
  const main = (booking: Row): Account =>
    accountOf(house, (accountsOf(house, booking)[0] as Row).id);
  const line = ({ lines }: Account, kind: string): Line =>
    lines.find((one) => one.kind === kind && one.isStanding) as Line;
  const minibar = (booking: Row, amount: number) =>
    house.call<{ folio: string; line: string }>("folio.post", {
      booking: booking.id,
      description: "Minibar",
      unitPrice: amount * 100,
    });
  return {
    ...house,
    card,
    line,
    main,
    minibar,
    rooms: rooms as [Row, Row],
    standard,
  };
};

describe("who pays what (engine document section 9, S05, S14 and S15)", () => {
  it("S14: keeps the guest's debt apart from the invoice, and closes the old one first", () => {
    const house = plainHotel();
    const guest = house.card("Mehmet Kaya", { opening_balance: tl(500) });
    const booking = house.book([house.want(house.standard, 0, 3)], {
      guest: guest.id,
      contactName: "Mehmet Kaya",
    });
    house.call("billing.collect", {
      booking: booking.id,
      amount: tl(1_000),
      method: "cash",
    });
    const stay = house.checkIn(booking, house.rooms[0]);
    house.minibar(booking, tl(300));
    house.days(3);
    const { invoices } = house.call<{ invoices: Row[] }>("stays.checkOut", {
      stays: [stay],
      payments: [{ amount: tl(5_300), method: "card" }],
      withInvoice: true,
    });
    expect(house.main(booking)).toMatchObject({
      folio: { charged: tl(6_300), left: 0 },
      previous: tl(500),
    });
    expect(balance(house, guest.id)).toBe(tl(500));
    house.call("billing.invoice.issue", {
      invoice: invoices[0]?.id,
      version: invoices[0]?.version,
    });
    expect(balance(house, guest.id)).toBe(tl(500));
    const { html } = house.call<{ html: string }>("outputs.render", {
      output: "invoice",
      record: invoices[0]?.id,
    });
    // The old debt is the statement's to say.
    expect(html).toContain("6.300,00");
    expect(html).not.toMatch(/borcunuz|500,00 TL borçlu/u);
  });

  it("S15: leaves the agency's nights as its debt with a day to pay", () => {
    const house = plainHotel();
    const agency = house.card("Ege Tur", { kind: "agency" });
    const booking = house.book([house.want(house.standard, 0, 3)]);
    house.call("folio.route", {
      booking: booking.id,
      kind: "room",
      guest: agency.id,
    });
    const stay = house.checkIn(booking, house.rooms[0]);
    house.days(3);
    house.checkOut([stay]);
    const folio = accountsOf(house, booking)[1] as Row;
    const { invoice } = house.call<{ invoice: Row }>("folio.close", {
      folio: folio.id,
    });
    house.call("billing.invoice.issue", {
      invoice: invoice.id,
      version: invoice.version,
    });
    expect(balance(house, agency.id)).toBe(tl(6_000));
    house.call("billing.collect", {
      guest: agency.id,
      amount: tl(2_500),
      method: "wire_transfer",
    });
    expect(balance(house, agency.id)).toBe(tl(3_500));
    expect(accountOf(house, folio.id).folio).toMatchObject({
      left: tl(3_500),
      state: "waiting",
      due_on: on(33),
    });
    expect(
      house.call<{ rows: Values[] }>("party.account.debtors", {}).rows
    ).toMatchObject([{ balance: tl(3_500) }]);
    expect(house.report("open-accounts").rows).toMatchObject([
      { left: tl(3_500), late: null },
    ]);
    house.days(31);
    expect(accountOf(house, folio.id).folio.state).toBe("overdue");
    expect(house.report("open-accounts").rows).toMatchObject([{ late: 1 }]);
    expect(house.today().items.slice(1)).toMatchObject([{ group: "overdue" }]);
    // Collected on the account itself, only what its ledger still has open is taken.
    const collect = (amount: number) => ({
      folio: folio.id,
      amount,
      method: "card",
    });
    expect(
      house.issue("billing.collect", collect(tl(3_501))).message
    ).toContain("3.500,00 TL");
    house.call("billing.collect", collect(tl(3_500)));
    expect(accountOf(house, folio.id).folio.state).toBe("paid");
    expect(house.issue("billing.collect", collect(1)).message).toBe(
      "Kapanmış hesapta alınacak tutar yok; parayı misafirin kartından alın."
    );
  });

  it("S05: moves an extra to the company and takes a wrong line back", () => {
    const house = plainHotel();
    const agency = house.card("Ege Tur", { kind: "agency" });
    const firm = house.card("Örnek Yapı", { kind: "company" });
    const booking = house.book([house.want(house.standard, 0, 1)]);
    const stay = house.checkIn(booking, house.rooms[0]);
    const route = (kind: string, guest: string | null) =>
      house.call("folio.route", { booking: booking.id, kind, guest });
    route("room", agency.id);
    const taxi = house.minibar(booking, tl(400));
    const wrong = house.minibar(booking, tl(150));
    house.call("folio.correct", { line: wrong.line, reason: "İki kez" });
    expect(
      house.issue("folio.correct", { line: wrong.line, reason: "İki kez" }).code
    ).toBe("CONFLICT");
    route("extra", firm.id);
    const [, , company] = accountsOf(house, booking) as unknown as [
      Row,
      Row,
      Row,
    ];
    house.call("folio.transfer", { lines: [taxi.line], to: company.id });
    expect(house.minibar(booking, tl(50)).folio).toBe(company.id);
    const moved = accountOf(house, company.id);
    expect(moved).toMatchObject({
      folio: { charged: tl(450) },
      routes: [
        { kind: "room", guest: agency.id },
        { kind: "extra", guest: firm.id },
      ],
    });
    // A line that was moved here is put right here.
    house.call("folio.correct", {
      line: house.line(moved, "transfer_in").id,
      reason: "Tutar yanlış",
      amount: tl(350),
    });
    expect(accountOf(house, company.id).folio.charged).toBe(tl(400));
    route("extra", null);
    expect(house.minibar(booking, tl(10)).folio).not.toBe(company.id);
    route("extra", firm.id);
    expect(accountsOf(house, booking)).toHaveLength(3);
    expect(
      house.refusal("folio.close", { folio: company.id }),
      "still in the house"
    ).toBe("BLOCKED");
    house.days(1);
    house.checkOut([stay]);
    for (const { id } of accountsOf(house, booking).slice(1))
      house.call("folio.close", { folio: id, withInvoice: false });
    expect(balance(house, agency.id)).toBe(tl(2_000));
    expect(balance(house, firm.id)).toBe(tl(400));
    const charged = accountsOf(house, booking).map((one) => one.charged);
    expect(charged).toEqual([tl(10), tl(2_000), tl(400)]);
    expect(
      house.issue("folio.post", {
        folio: company.id,
        description: "Geç",
        unitPrice: 100,
      }).code
    ).toBe("WRONG_STATUS");
  });
});

describe("the lines of an account", () => {
  it("lets the lodging tax follow its night: discounted, moved, corrected", () => {
    const house = smallHotel();
    const firm = house.add("party.account", {
      name: "Örnek Yapı",
      kind: "company",
      phone: null,
    });
    const booking = house.book([house.want(house.standard, 0, 2)]);
    const stay = house.checkIn(booking, house.rooms[0]);
    house.days(1);
    house.call("folio.postNights");
    const [{ id }] = accountsOf(house, booking) as unknown as [Row];
    const charged = () => accountOf(house, id).folio.charged;
    const standing = (about: string) =>
      accountOf(house, id).lines.filter(
        (line) => line.about === about && line.isStanding
      );
    const discount = (amount: number, line: string | null = null) => ({
      folio: id,
      line,
      amount,
      reason: "Gürültü vardı",
    });
    house.call("folio.discount", discount(tl(1_100)));
    expect(charged()).toBe(tl(1_900) + 2_727 - 1_000);
    expect(house.issue("folio.discount", discount(tl(1_901))).message).toBe(
      "İndirim, hareketlerin tutarını aşıyor."
    );
    const [night] = standing("room") as [Line];
    const [tax] = standing("lodging_tax") as [Line];
    const [off] = standing("room_discount") as [Line];
    const correct = (line: string, amount = 0) => ({
      line,
      reason: "Yanlış yazıldı",
      amount,
    });
    expect(house.refusal("folio.correct", correct(tax.id))).toBe(
      "WRONG_STATUS"
    );
    // The night cannot go while a discount stands on it.
    expect(house.refusal("folio.correct", correct(night.id))).toBe("INVALID");
    expect(house.refusal("folio.correct", correct(off.id, 500))).toBe(
      "INVALID"
    );
    house.call("folio.correct", correct(off.id));
    house.call("folio.correct", correct(night.id, tl(2_200)));
    expect(charged()).toBe(tl(2_220));
    const { id: other } = house.call<{ id: string }>("folio.split", {
      folio: id,
      lines: [(standing("room")[0] as Line).id],
      guest: firm.id,
      title: "Örnek Yapı",
    });
    expect(charged()).toBe(0);
    const moved = accountOf(house, other);
    expect(moved.folio).toMatchObject({
      charged: tl(2_220),
      folio_kind: "company",
    });
    expect(moved).toMatchObject({ siblings: [{ id }], coming: 0 });
    expect(house.issue("folio.discount", discount(100)).message).toBe(
      "Bu hesapta indirim yapılacak ücret yok."
    );
    expect(
      house.call<Row[]>("folio.search", { text: "Örnek", except: id })
    ).toMatchObject([{ id: other }]);
    house.days(1);
    house.checkOut([stay]);
    // Nothing is left to be invoiced on what was given back whole.
    const { invoice } = house.call<{ invoice: Row }>("folio.close", {
      folio: other,
      dueOn: on(10),
    });
    expect(
      house.call<{ document: { totals: { payable: number } } }>(
        "billing.invoice.detail",
        { invoice: invoice.id }
      ).document.totals.payable
    ).toBe(tl(2_220));
  });

  it("sells an extra from its card, discounts it and refuses what is no line of it", () => {
    const house = plainHotel();
    const spa = house.add("pricing.extra", {
      name: "Masaj",
      sale_price: 900 * 10_000,
      vat_rate: 2_000,
    });
    const booking = house.book([house.want(house.standard, 0, 1)]);
    const post = (more: Values) => ({ booking: booking.id, ...more });
    const { folio, line } = house.call<{ folio: string; line: string }>(
      "folio.post",
      post({ product: spa.id, quantity: 20_000 })
    );
    expect(accountOf(house, folio).lines).toMatchObject([
      { amount: tl(1_800), description: "Masaj", vat_rate: 2_000 },
    ]);
    house.call("folio.discount", {
      folio,
      line,
      amount: tl(300),
      reason: "Uzun kalan",
    });
    expect(accountOf(house, folio).folio.charged).toBe(tl(1_500));
    // What was taken off before is not there to be taken off again.
    expect(
      house.issue("folio.discount", {
        folio,
        line,
        amount: tl(1_501),
        reason: "Uzun kalan",
      }).message
    ).toBe("İndirim, hareketlerin tutarını aşıyor.");
    const { id: other } = house.call<{ id: string }>("folio.split", {
      folio,
      lines: [line],
      title: "Eşi",
    });
    // Its discount went with it, and nothing stays behind.
    expect(accountOf(house, other).folio.charged).toBe(tl(1_500));
    // Written on an account of its own, it stays there.
    const water = house.call<{ folio: string; line: string }>("folio.post", {
      folio: other,
      description: "Su",
      unitPrice: tl(10) * 100,
    });
    expect(water.folio).toBe(other);
    house.call("folio.correct", { line: water.line, reason: "İkram" });
    const refused: readonly [string, Values, string][] = [
      ["folio.post", {}, "INVALID"],
      ["folio.post", post({}), "INVALID"],
      ["folio.post", post({ description: "Bir şey" }), "INVALID"],
      ["folio.post", post({ product: booking.id }), "NOT_FOUND"],
      ["folio.detail", { folio: "yok" }, "NOT_FOUND"],
      ["folio.detail", { folio: booking.id }, "NOT_FOUND"],
      ["folio.correct", { line: folio, reason: "Yanlış" }, "NOT_FOUND"],
      ["folio.transfer", { lines: [line], to: other }, "CONFLICT"],
      [
        "folio.route",
        { booking: booking.id, kind: "room", guest: booking.id },
        "NOT_FOUND",
      ],
      ["folio.reopen", { folio }, "WRONG_STATUS"],
      ["folio.folio:save", { title: "Başka" }, "WRONG_STATUS"],
    ];
    for (const [channel, input, code] of refused)
      expect(house.refusal(channel, input), channel).toBe(code);
    const [moved] = accountOf(house, other).lines.filter(
      (one) => one.about === "extra"
    ) as [Line];
    expect(
      house.refusal("folio.transfer", { lines: [moved.id], to: other })
    ).toBe("INVALID");
    const [off] = accountOf(house, other).lines.filter(
      (one) => one.about === "extra_discount"
    ) as [Line];
    expect(
      house.refusal("folio.transfer", { lines: [off.id], to: folio })
    ).toBe("WRONG_STATUS");
    house.call("billing.collect", {
      folio: other,
      amount: tl(100),
      method: "cash",
    });
    const paid = house.line(accountOf(house, other), "payment");
    expect(
      house.refusal("folio.correct", { line: paid.id, reason: "Yanlış" })
    ).toBe("WRONG_STATUS");
  });
});

it("lists the accounts by their state, their day and who pays", () => {
  const house = plainHotel();
  const guest = house.card("Mehmet Kaya", { phone: "0532 111 22 33" });
  // The same name at the same number is the same card; another name is not.
  const known = house.book([house.want(house.standard, 0, 1)], {
    contactName: "mehmet kaya",
    phone: "0532 111 22 33",
  });
  const other = house.book([house.want(house.standard, 0, 1)], {
    contactName: "Elif Kaya",
    phone: "0532 111 22 33",
  });
  house.minibar(known, tl(100));
  house.minibar(other, tl(200));
  expect(house.main(known).folio["guest"]).toBe(guest.id);
  expect(house.main(other).folio["guest"]).not.toBe(guest.id);
  const listed = (filters: Values): number =>
    house.list("folio.folio", { filters }).total;
  expect(
    [
      { state: ["open"] },
      { state: ["paid", "waiting"] },
      { state: ["waiting", "overdue", "paid"] },
      { state: ["open", "paid"] },
      { state: [] },
      { owing: true },
      { owing: false },
      { guest: [guest.id] },
      { opened: { from: on(1), to: on(2) } },
      { kind: ["guest"] },
    ].map(listed)
  ).toEqual([2, 0, 0, 2, 0, 2, 0, 1, 0, 2]);
  // A room that was never given has only its type to be called by.
  expect(house.main(known)).toMatchObject({ coming: tl(2_000) });
});

it("keeps the nights on the account when the rest is agreed anew", () => {
  const house = plainHotel();
  const booking = house.book([house.want(house.standard, 0, 3)]);
  house.checkIn(booking, house.rooms[0]);
  house.days(2);
  house.call("folio.postNights");
  const change = (total: number, nights = 3) => {
    const { id, version } = house.firstRoom(booking);
    return {
      ...house.want(house.standard, 0, nights),
      bookingRoom: id,
      version,
      room: house.rooms[0].id,
      manual: { total, reason: "Pazarlık" },
    };
  };
  const refused = "Geçen geceler hesaba yazıldı";
  expect(
    house.issue("bookings.changeRoom", change(tl(3_999))).fields[0]?.message
  ).toContain(refused);
  expect(
    house.issue("bookings.changeRoom", change(tl(4_500), 2)).fields[0]?.message
  ).toContain(refused);
  house.call("bookings.changeRoom", change(tl(5_500)));
  expect(house.firstRoom(booking).nightly.map(({ amount }) => amount)).toEqual([
    tl(2_000),
    tl(2_000),
    tl(1_500),
  ]);
  expect(house.main(booking)).toMatchObject({ coming: tl(1_500) });
});
