import { createStore } from "@handijitcom/data/sqlite";
import { TREASURY_TABLES } from "@handijitcom/domain-treasury/sqlite";
import { describe, expect, it } from "vitest";

import { DAY, on, smallHotel, tl } from "../support/house";
import type { House, Row, Values } from "../support/house";

type Folio = Row & {
  charged: number;
  paid: number;
  left: number;
  state: string;
};
type Paper = { id: string; number: string; output: string };
type Till = {
  summary: { session: { id: string }; expected: number };
  comparisons: { label: string; expected: number }[];
};
const REASON = "Yanlış yazıldı";

const folios = (house: House, booking: Row): Folio[] =>
  house.call<Folio[]>("folio.ofBooking", { booking: booking.id });
const folioOf = (house: House, booking: Row): Folio =>
  folios(house, booking)[0] as Folio;
const balance = (house: House, guest: unknown): number =>
  house.call<{ balance: number }>("party.account.state", { guest }).balance;
const collect = (house: House, input: Values): Paper =>
  house.call<Paper>("billing.collect", { method: "cash", ...input });
const till = (house: House): Till =>
  (house.call<{ tills: Till[] }>("treasury.session.read").tills as [Till])[0];
const render = (house: House, output: string, record: string): string =>
  house.call<{ html: string }>("outputs.render", { output, record }).html;

/** A booking of two nights whose guest is in. */
const inHouse = (house: ReturnType<typeof smallHotel>) => {
  const booking = house.book([house.want(house.standard, 0, 2)]);
  return { booking, stay: house.checkIn(booking, house.rooms[0]) };
};

describe("money that comes in and goes back", () => {
  it("takes no more than the stay will cost, gives back what is too much, once", () => {
    const house = smallHotel();
    const { booking, stay } = inHouse(house);
    const most = tl(6_000) + 5_454;
    expect(
      house.refusal("billing.collect", {
        booking: booking.id,
        amount: most + 1,
        method: "cash",
      })
    ).toBe("INVALID");
    collect(house, { booking: booking.id, amount: most });
    house.days(1);
    // They leave a night early: only what they slept is charged.
    const [preview] = house.call<{ accounts: { left: number }[] }>(
      "stays.checkOut.preview",
      { stays: [stay] }
    ).accounts as [{ left: number }];
    expect(preview.left).toBe(-tl(3_000) - 2_727);
    const refused = house.issue("stays.checkOut", { stays: [stay] });
    expect(refused.message).toContain("iade edilecek");
    // The nights are written first, then the money goes back.
    house.call("folio.postNights");
    const { id } = folioOf(house, booking);
    const refund = (amount: number) => ({
      folio: id,
      amount,
      method: "cash",
      reason: "Erken çıktı",
    });
    expect(
      house.issue("billing.refund", refund(tl(3_000) + 2_728)).message
    ).toContain("iade edilir");
    house.call("billing.refund", refund(tl(3_000) + 2_727));
    expect(house.issue("billing.refund", refund(1)).message).toBe(
      "Bu hesapta fazla ödeme yok."
    );
    house.checkOut([stay]);
    const folio = folioOf(house, booking);
    expect(folio).toMatchObject({ state: "paid", left: 0 });
    expect(balance(house, folio["guest"])).toBe(0);
    expect(till(house).summary.expected).toBe(tl(3_000) + 2_727);
  });

  it("takes a receipt back, its line on the account with it", () => {
    const house = smallHotel();
    const { booking } = inHouse(house);
    house.days(1);
    house.call("folio.postNights");
    const paper = collect(house, { booking: booking.id, amount: tl(1_000) });
    expect(paper.output).toBe("payment");
    expect(
      house.read(
        "SELECT description FROM accommodation_folio_line WHERE source_id = ?",
        paper.id
      )
    ).toEqual([{ description: "Tahsilat, nakit" }]);
    const reverse = { movement: paper.id, reason: REASON };
    house.call("billing.collect.reverse", reverse);
    expect(folioOf(house, booking)).toMatchObject({
      paid: 0,
      left: tl(3_000) + 2_727,
    });
    expect(house.refusal("billing.collect.reverse", reverse)).toBeDefined();
    expect(
      house.call("billing.payment.detail", { movement: paper.id })
    ).toMatchObject({ isTakenBack: true, amount: tl(1_000) });
    expect(house.refusal("billing.payment.detail", { movement: "yok" })).toBe(
      "NOT_FOUND"
    );
    // After the till was counted, it goes back with a receipt of its own.
    const other = collect(house, { booking: booking.id, amount: tl(500) });
    const { summary } = till(house);
    house.call("treasury.session.close", {
      counts: [{ sessionId: summary.session.id, counted: tl(500) }],
    });
    house.days(1);
    const { movements } = house.call<{ movements: string[] }>(
      "billing.collect.reverse",
      { movement: other.id, reason: REASON }
    );
    expect(movements).toHaveLength(1);
    expect(folioOf(house, booking).paid).toBe(0);
    expect(
      house.list("billing.payment", { filters: { kind: ["down_payment"] } })
        .total
    ).toBe(0);
  });

  it("collects from a card's page, and shows it on the accounts still open", () => {
    const house = smallHotel();
    const guest = house.add("party.account", {
      name: "Mehmet Kaya",
      kind: "guest",
      phone: null,
      opening_balance: tl(500),
    });
    const booking = house.book([house.want(house.standard, 0, 2)], {
      guest: guest.id,
    });
    house.checkIn(booking, house.rooms[0]);
    house.days(1);
    house.call("folio.postNights");
    collect(house, { guest: guest.id, amount: tl(1_500) });
    expect(folioOf(house, booking).paid).toBe(tl(1_000));
    expect(balance(house, guest.id)).toBe(tl(2_000) + 2_727);
    expect(
      house.refusal("billing.collect", {
        guest: booking.id,
        amount: 100,
        method: "cash",
      })
    ).toBe("NOT_FOUND");
    expect(
      house.refusal("billing.collect", { amount: 100, method: "cash" })
    ).toBe("INVALID");
    const rows = house.list("billing.payment", {
      filters: { guest: [guest.id], date: { from: DAY, to: on(3) } },
    }).rows;
    expect(rows).toMatchObject([
      { amount: tl(1_500), party_name: "Mehmet Kaya", is_taken_back: false },
    ]);
    const [row] = rows as [Row];
    expect(house.get("billing.payment", row.id)).toMatchObject({
      number: row["number"],
    });
    expect(house.refusal("billing.payment:get", booking.id)).toBe("NOT_FOUND");
    expect(
      house.call("billing.payment.detail", { movement: row.id })
    ).toMatchObject({ isTakenBack: false });
    expect(
      house.list("billing.payment", { filters: { date: { to: on(-1) } } }).total
    ).toBe(0);
    expect(
      house.refusal("billing.payment:save", { description: "Başka" })
    ).toBe("WRONG_STATUS");
  });

  it("pays a card only what is owed to it", () => {
    const house = smallHotel();
    const card = house.add("party.account", {
      name: "Örnek Tedarik",
      kind: "company",
      phone: null,
    });
    // Its kapora stays with us when the booking is given up and its account closed.
    const booking = house.book([house.want(house.standard, 9, 1)], {
      guest: card.id,
    });
    collect(house, { booking: booking.id, amount: tl(800) });
    house.call("bookings.cancel", { booking: booking.id, reason: "Vazgeçti" });
    house.call("folio.close", { folio: folioOf(house, booking).id });
    expect(balance(house, card.id)).toBe(-tl(800));
    const pay = (amount: number, more: Values = {}) => ({
      guest: card.id,
      amount,
      method: "wire_transfer",
      ...more,
    });
    const over = house.issue("billing.pay", pay(tl(801)));
    expect(over.message).toBe(
      "Bu kişiye borcunuz 800,00 TL; 1,00 TL fazlası size borcu olur. Yine de ödensin mi?"
    );
    expect(over.details).toMatchObject({ accept: "over_debt", over: tl(1) });
    house.call("billing.pay", pay(tl(300), { note: "İlk kısım" }));
    const { output } = house.call<Paper>("billing.pay", pay(tl(500)));
    expect(output).toBe("payment");
    expect(balance(house, card.id)).toBe(0);
    expect(house.issue("billing.pay", pay(1)).message).toContain(
      "Bu kişiye borcunuz yok; 0,01 TL"
    );
    house.call("billing.pay", pay(1, { accept: ["over_debt"] }));
    expect(balance(house, card.id)).toBe(1);
  });

  it("asks for a kapora before an option of such a guest is confirmed", () => {
    const house = smallHotel();
    const guest = house.add("party.account", {
      name: "Mehmet Kaya",
      kind: "guest",
      phone: null,
      deposit_required: true,
    });
    const booking = house.book([house.want(house.standard, 3, 2)], {
      guest: guest.id,
      optionUntil: `${on(1)}T18:00`,
    });
    expect(
      house.issue("bookings.confirm", { booking: booking.id }).details
    ).toMatchObject({ reason: "depositRequired" });
    const paper = collect(house, { booking: booking.id, amount: tl(1_000) });
    house.call("bookings.confirm", { booking: booking.id });
    expect(house.detail(booking).booking["state"]).toBe("confirmed");
    const html = render(house, "down-payment", paper.id);
    expect(html).toContain("1.000,00");
    expect(render(house, "confirmation", booking.id)).toContain("1.000,00");
    // Money is on its account: the booking stays, whatever is typed.
    expect(house.remove("bookings.booking", booking)).toBeDefined();
  });
});

describe("a booking that is given up", () => {
  it("keeps what the house's rule says, and the rest goes back", () => {
    const house = smallHotel();
    const far = house.book([house.want(house.standard, 10, 2)]);
    const near = house.book([house.want(house.standard, 1, 2)]);
    const preview = (booking: Row) =>
      house.call<{ fee: number; paid: number }>("bookings.cancel.preview", {
        booking: booking.id,
      });
    expect(preview(near)).toEqual({ fee: 0, paid: 0 });
    house.setting("bookings.cancelRule", { freeDays: 3, nights: 1 });
    collect(house, { booking: near.id, amount: tl(4_000) });
    expect(preview(far).fee).toBe(0);
    expect(preview(near)).toEqual({ fee: tl(3_000), paid: tl(4_000) });
    expect(render(house, "confirmation", near.id)).toContain("3");
    const cancel = (more: Values) => ({
      booking: near.id,
      fee: tl(3_000),
      ...more,
    });
    expect(house.refusal("bookings.cancelWithFee", cancel({ fee: -1 }))).toBe(
      "INVALID"
    );
    house.call("bookings.cancelWithFee", cancel({ reason: "Planı değişti" }));
    const folio = folioOf(house, near);
    expect(folio).toMatchObject({ charged: tl(3_000), left: -tl(1_000) });
    expect(house.today().items).toMatchObject([
      {
        group: "refund",
        text: "Fazla ödemesi var; iade edilecek.",
        amount: tl(1_000),
      },
    ]);
    expect(house.refusal("folio.close", { folio: folio.id })).toBe("BLOCKED");
    house.call("billing.refund", {
      folio: folio.id,
      amount: tl(1_000),
      method: "wire_transfer",
      reason: "İptal",
    });
    // What is kept is no service: there is nothing to invoice.
    expect(
      house.call<{ invoice: Row | null }>("folio.close", { folio: folio.id })
        .invoice
    ).toBeNull();
    expect(house.refusal("billing.invoice.draft", { folio: folio.id })).toBe(
      "CONFLICT"
    );
    expect(
      house.refusal("outputs.render", {
        output: "confirmation",
        record: near.id,
      })
    ).toBe("WRONG_STATUS");
    expect(house.report("cancellations").rows).toMatchObject([
      { fee: tl(3_000) },
    ]);
  });

  it("keeps a night of a guest who did not come", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 2)]);
    house.days(1);
    house.call("bookings.cancelWithFee", {
      booking: booking.id,
      isNoShow: true,
      fee: tl(3_000),
    });
    const folio = folioOf(house, booking);
    expect(folio.left).toBe(tl(3_000));
    expect(house.today().items.slice(1)).toMatchObject([
      {
        group: "owing",
        text: "Çıkıyor ya da çıktı; tahsil edilecek.",
        amount: tl(3_000),
      },
    ]);
    expect(house.issue("folio.close", { folio: folio.id }).message).toContain(
      "tahsil edin ya da borç yazın"
    );
  });
});

describe("a check-out", () => {
  it("is taken back on its own day, the account and the draft with it", () => {
    const house = smallHotel();
    const { booking, stay } = inHouse(house);
    house.days(2);
    const { invoices } = house.checkOut([stay], { withInvoice: true });
    expect(invoices).toHaveLength(1);
    const back = { bookingRoom: house.firstRoom(booking).id };
    house.call("stays.checkOut.reverse", back);
    expect(house.firstRoom(booking).state).toBe("in_house");
    expect(house.list("billing.invoice").total).toBe(0);
    expect(folioOf(house, booking)).toMatchObject({ state: "open", left: 0 });
    // Its nights are on the account already: leaving again charges nothing twice.
    house.checkOut([stay]);
    expect(folioOf(house, booking).charged).toBe(tl(6_000) + 5_454);
    house.days(1);
    expect(house.refusal("stays.checkOut.reverse", back)).toBe("WRONG_STATUS");
  });

  it("is not taken back into a room sold on for the nights that were left", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 5)]);
    house.checkOut([house.checkIn(booking, house.rooms[0])]);
    const next = house.book([house.want(house.standard, 2, 4)]);
    const other = house.firstRoom(next).id;
    const move = (room: { readonly id: string }) =>
      house.call("bookings.assignRoom", { bookingRoom: other, room: room.id });
    move(house.rooms[0]);
    const back = { bookingRoom: house.firstRoom(booking).id };
    expect(house.refusal("stays.checkOut.reverse", back)).toBe("CONFLICT");
    // The one still to come gets another room; the one who never left keeps theirs.
    move(house.rooms[1]);
    house.call("stays.checkOut.reverse", back);
    expect(house.firstRoom(booking).state).toBe("in_house");
  });

  it("is taken back though the type was sold out meanwhile, and says why", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 5)]);
    house.checkOut([house.checkIn(booking, house.rooms[0])]);
    house.book([1, 2, 3].map(() => house.want(house.standard, 2, 4)));
    house.call("stays.checkOut.reverse", {
      bookingRoom: house.firstRoom(booking).id,
    });
    expect(
      house
        .engine()
        .data.db.prepare(
          `SELECT overbook_reason AS reason FROM accommodation_booking_room WHERE status = 'in_house'`
        )
        .all()
    ).toEqual([{ reason: "Çıkış geri alındı" }]);
  });

  it("leaves the accounts of the others alone until the last one goes", () => {
    const house = smallHotel();
    const booking = house.book([
      house.want(house.standard, 0, 1),
      house.want(house.standard, 0, 1),
      house.want(house.standard, 0, 3),
    ]);
    const [one, two, three] = house.detail(booking).rooms as unknown as [
      Row,
      Row,
      Row,
    ];
    const enter = (row: Row, room: Row): string =>
      house.call<{ stay: string }>("stays.checkIn", {
        bookingRoom: row.id,
        room: room.id,
        guests: [house.person()],
      }).stay;
    const first = enter(one, house.rooms[0]);
    const second = enter(two, house.rooms[1]);
    house.days(1);
    // The first leaves without paying: the others are still in.
    expect(
      house.call("stays.checkOut", { stays: [first], withInvoice: true })
    ).toEqual({ papers: [], invoices: [] });
    const owing = house.issue("stays.checkOut", { stays: [second] });
    expect(owing.details).toMatchObject({ reason: "openBalance" });
    // The third is still to come: the account stays open, paid until now.
    expect(house.checkOut([second], { withInvoice: true }).invoices).toEqual(
      []
    );
    expect(folioOf(house, booking)).toMatchObject({ state: "open", left: 0 });
    const last = enter(three, house.rooms[0]);
    house.days(2);
    expect(house.checkOut([last], { withInvoice: true }).invoices).toHaveLength(
      1
    );
  });

  it("charges a guest who leaves on the day they came for that night", () => {
    const house = smallHotel();
    const { booking, stay } = inHouse(house);
    house.checkOut([stay]);
    expect(folioOf(house, booking).charged).toBe(tl(3_000) + 2_727);
  });
});

describe("the invoices", () => {
  it("are issued once, numbered elsewhere and given back by a return", () => {
    const house = smallHotel();
    const { booking, stay } = inHouse(house);
    const { id: folio } = house.call<{ id: string }>("folio.open", {
      booking: booking.id,
    });
    expect(house.refusal("billing.invoice.draft", { folio })).toBe(
      "WRONG_STATUS"
    );
    house.days(2);
    house.checkOut([stay]);
    const draft = house.call<Row>("billing.invoice.draft", { folio });
    expect(house.refusal("billing.invoice.draft", { folio })).toBe("CONFLICT");
    expect(house.refusal("billing.invoice.return", { invoice: draft.id })).toBe(
      "WRONG_STATUS"
    );
    house.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    expect(
      house.list("billing.invoice", { filters: { type: ["sales_invoice"] } })
        .rows
    ).toMatchObject([{ payable: tl(6_000) + 5_454, open_amount: 0 }]);
    const [line] = house.call<{ document: { lines: Row[] } }>(
      "billing.invoice.detail",
      { invoice: draft.id }
    ).document.lines as [Row];
    const part = house.call<Row>("billing.invoice.return", {
      invoice: draft.id,
      lines: [{ line: line.id, quantity: 10_000 }],
    });
    house.call("billing.invoice.issue", {
      invoice: part.id,
      version: part.version,
    });
    expect(render(house, "invoice", part.id)).not.toContain("Önceki borcunuz");
    const rest = house.call<Row>("billing.invoice.return", {
      invoice: draft.id,
    });
    expect(rest.id).not.toBe(part.id);
    expect(balance(house, folioOf(house, booking)["guest"])).toBe(0);
    expect(house.refusal("billing.invoice.detail", { invoice: folio })).toBe(
      "NOT_FOUND"
    );
    expect(
      house.refusal("outputs.render", { output: "invoice", record: folio })
    ).toBe("NOT_FOUND");
  });
});

describe("the till and the book", () => {
  it("are read by day, by kind and by season", () => {
    const house = smallHotel();
    const { booking, stay } = inHouse(house);
    expect(house.call("billing.book.categories")).toMatchObject({
      expense: expect.arrayContaining(["Personel"]) as string[],
    });
    const add = (kind: string, category: string, amount: number, note = "") =>
      house.call("billing.book.add", {
        kind,
        category,
        amount,
        method: "cash",
        note,
      });
    add("income", "Diğer gelir", tl(100));
    add("expense", "personel", tl(40), "Avans");
    add("expense", "Bahçe", tl(10));
    expect(
      house.call<{ expense: string[] }>("billing.book.categories").expense
    ).toContain("Bahçe");
    house.days(2);
    house.checkOut([stay]);
    const card = tl(6_000) + 5_454;
    const { summary, comparisons } = till(house);
    expect(summary.expected).toBe(tl(50));
    expect(comparisons).toEqual([{ label: "Kart", expected: card }]);
    const [closed] = house.call<{ id: string; difference: number }[]>(
      "treasury.session.close",
      {
        counts: [
          {
            sessionId: summary.session.id,
            counted: tl(45),
            comparisons: [{ label: "Kart", expected: card, reported: card }],
            note: "Bozuk para",
          },
        ],
      }
    ) as [{ id: string; difference: number }];
    expect(closed.difference).toBe(-tl(5));
    expect(render(house, "cash-close", closed.id)).toContain("Bozuk para");
    // A counted day does not change, whoever writes.
    const sessions = createStore(house.engine().data, TREASURY_TABLES.session);
    expect(() => sessions.update(closed.id, 2, { note: "x" })).toThrow(
      "kasası kapandı"
    );
    expect(
      house.call<{ total: number }>("treasury.session.list", {}).total
    ).toBe(1);
    const closedOn = (search: string): number =>
      house.call<{ total: number }>("treasury.session.list", {
        closed: true,
        search,
      }).total;
    expect([closedOn(""), closedOn(".12.2026"), closedOn("2025")]).toEqual([
      1, 1, 0,
    ]);
    expect(till(house).comparisons).toEqual([]);
    const book = house.call<{
      income: number;
      expense: number;
      net: number;
      rows: { name: string }[];
    }>("billing.book.read", { from: DAY, to: on(2) });
    expect(book).toMatchObject({
      income: card + tl(100),
      expense: tl(50),
      net: card + tl(50),
    });
    expect(book.rows.map(({ name }) => name)).toEqual([
      "Tahsilat",
      "Diğer gelir",
      "Personel",
      "Bahçe",
    ]);
    house.setting("pricing.seasons", [
      { code: "k", name: "Kış", from: DAY, to: on(0) },
    ]);
    for (const period of [undefined, { from: DAY, to: on(2) }])
      expect(house.report("seasons", { period }).rows).toMatchObject([
        { season: "Kış", nights: 1, income: tl(3_100) + 2_727 },
        { season: "Sezon dışı", nights: 1, income: tl(3_000) + 2_727 },
      ]);
    expect(house.report("collections").rows).toMatchObject([
      { kind: "Tahsilat", method: "Kart", income: card, count: 1 },
      {},
      {},
    ]);
    for (const [by, name] of [
      ["kind", "Konaklama vergisi"],
      ["day", "22.12.2026"],
      ["month", "12.2026"],
      ["channel", "Telefon"],
      ["payer", "Misafir"],
    ]) {
      const { rows, totals } = house.report("income", { by });
      expect(rows.map((row) => row["name"])).toContain(name);
      expect(totals["total"], by).toBe(card);
    }
    const html = render(house, "folio-statement", folioOf(house, booking).id);
    for (const said of ["6.054,54", "Kalan"]) expect(html).toContain(said);
  });
});

it("a stay's statement speaks of its own account alone", () => {
  const house = smallHotel();
  const booking = house.book([house.want(house.standard, 0, 1)]);
  const next = house.book([house.want(house.standard, 20, 22)], {
    guest: booking.guest,
  });
  collect(house, { booking: next.id, amount: tl(2_000) });
  house.checkIn(booking, house.rooms[0]);
  house.days(1);
  house.call("folio.postNights");
  const { charged, id } = folioOf(house, booking);
  expect(charged).toBe(tl(3_000) + 2_727);
  const html = render(house, "folio-statement", id);
  // Toplam and Kalan are both the account's own; the next stay's kapora is nowhere.
  expect(html.match(/3\.027,27/gu)?.length).toBeGreaterThan(1);
  for (const said of ["borcunuz", "alacaklı", "Bu belge", "2.000,00"])
    expect(html).not.toContain(said);
});

it("prints the papers of a stay", () => {
  const house = smallHotel();
  const booking = house.book(
    [house.want(house.standard, 0, 2, { childAges: [5] })],
    { optionUntil: `${on(0)}T18:00`, phone: "0532 111 22 33" }
  );
  const teyit = render(house, "confirmation", booking.id);
  for (const said of ["2 yetişkin, 1 çocuk", "22.12.2026 18:00", "14:00"])
    expect(teyit).toContain(said);
  house.call("bookings.confirm", { booking: booking.id });
  const stay = house.checkIn(booking, house.rooms[0], [
    house.person("Ayşe Yılmaz"),
    house.person("Can Yılmaz", { isWithParent: true, idNo: "" }),
  ]);
  expect(render(house, "registration-card", stay)).toContain("Örnek İşletme");
  const { version } = house.call<{ version: number }>("core.company.get");
  house.call("core.company.save", {
    version,
    legal_name: "Örnek Otelcilik Ltd. Şti.",
  });
  const card = render(house, "registration-card", stay);
  expect(card).toContain("Örnek Otelcilik Ltd. Şti.");
  for (const said of ["Ayşe Yılmaz", "Veli ile", "101"])
    expect(card).toContain(said);
  collect(house, { booking: booking.id, amount: tl(100) });
  const { id: folio, guest } = folioOf(house, booking) as Folio & {
    guest: string;
  };
  // An account still open says what is to come on it; the kapora is no overpayment.
  const early = render(house, "folio-statement", folio);
  for (const said of ["6.054,54", "Önden ödenen", "Tutar"])
    expect(early).toContain(said);
  expect(render(house, "privacy-notice", guest)).toContain("Ayşe Yılmaz");
  expect(render(house, "account-statement", guest)).toContain("100,00");
  const laundry = house.add("party.account", {
    kind: "supplier",
    name: "Temiz Çamaşırhane",
  });
  const owed = render(house, "account-statement", laundry.id);
  for (const said of ["Tedarikçi", "Ödenen", "Alacak"])
    expect(owed).toContain(said);
  expect(
    house.call("outputs.render", {
      output: "account-statement",
      record: guest,
      params: { from: DAY, to: on(1) },
    })
  ).toMatchObject({ html: expect.any(String) as string });
  for (const params of [{}, { from: DAY, to: on(1) }])
    expect(
      house.call("outputs.excel", {
        output: "account-statement",
        record: guest,
        params,
      })
    ).toBeDefined();
  for (const output of [
    "confirmation",
    "registration-card",
    "privacy-notice",
    "account-statement",
    "folio-statement",
  ])
    expect(
      house.refusal("outputs.render", { output, record: house.rooms[0].id }),
      output
    ).toBe("NOT_FOUND");
  // What was let off is on the invoice too.
  house.days(2);
  house.call("folio.postNights");
  house.call("folio.discount", { folio, amount: tl(1_100), reason: "Uzun" });
  const { invoices } = house.checkOut([stay], { withInvoice: true });
  const { charged } = folioOf(house, booking);
  expect(charged).toBe(tl(4_900) + 4_454);
  expect(house.list("billing.invoice", { filters: {} }).rows).toMatchObject([
    { id: invoices[0]?.id, payable: charged },
  ]);
});

it("reads the seasons of a house that has earned nothing yet", () => {
  const house = smallHotel();
  expect(
    house.report("seasons", { period: { from: null, to: null } }).rows
  ).toEqual([]);
});
