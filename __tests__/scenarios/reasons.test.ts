// Why a line has no VAT is the user's to say: what the engine wrote itself is taken off the drafts.
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import { COMMERCIAL_DOCUMENT_TABLES } from "@handijitcom/domain-commercial-document/sqlite";
import { createStore } from "@handijitcom/data/sqlite";
import { expect, it } from "vitest";

import { forgetWrittenReasons } from "../../lib/sqlite/reasons";
import { smallHotel } from "../support/house";
import type { House as AnyHouse, Row } from "../support/house";

type House = AnyHouse & ReturnType<typeof smallHotel>;

const documentOf = (house: House, invoice: string): CommercialDocument =>
  house.call<{ document: CommercialDocument }>("billing.invoice.detail", {
    invoice,
  }).document;
const reasonsOf = (house: House, invoice: string) =>
  documentOf(house, invoice).lines.map(({ vatRate, exemptionCode }) => [
    vatRate,
    exemptionCode,
  ]);

/** Writes a reason on a draft's lines without VAT, as the engine did before 1.0.6. */
const writeReason = (house: House, invoice: string, code: string): void => {
  const lines = createStore(
    house.engine().data,
    COMMERCIAL_DOCUMENT_TABLES.line
  );
  for (const { id, vatRate } of documentOf(house, invoice).lines)
    if (vatRate === 0)
      lines.update(id, (lines.get(id) as { version: number }).version, {
        exemption_code: code,
      });
};

/** The draft of a night with a service whose card has no VAT and one written by hand. */
const drafter = (house: House) => {
  const card = house.add("pricing.extra", {
    name: "Tur",
    sale_price: 100_0000,
    vat_rate: 0,
  });
  let day = 0;
  return (): string => {
    const booking = house.book([house.want(house.standard, day, 1)]);
    day += 1;
    const stay = house.checkIn(booking, house.rooms[0]);
    house.call("folio.post", { booking: booking.id, product: card.id });
    house.call("folio.post", {
      booking: booking.id,
      description: "Masaj",
      unitPrice: 101_0000,
    });
    house.days(1);
    const [draft] = house.checkOut([stay], { withInvoice: true }).invoices as [
      Row,
    ];
    return draft.id;
  };
};
const issue = (house: House, invoice: string): unknown =>
  house.call("billing.invoice.issue", {
    invoice,
    version: documentOf(house, invoice).version,
  });

it("a draft loses the reason nobody chose; an issued, a cancelled and a return invoice keep it", () => {
  const house = smallHotel();
  const draft = drafter(house);
  const [waiting, issued, cancelled] = [draft(), draft(), draft()];
  for (const invoice of [waiting, issued, cancelled])
    writeReason(house, invoice, "351");
  issue(house, issued);
  issue(house, cancelled);
  house.call("billing.invoice.cancel", { invoice: cancelled });
  const back = house.call<{ id: string }>("billing.invoice.return", {
    invoice: issued,
  }).id;
  const all = [waiting, issued, cancelled, back];
  const totals = () => all.map((one) => documentOf(house, one).totals);
  const before = totals();
  const kept = [issued, cancelled, back].map((one) => documentOf(house, one));

  const { data } = house.engine();
  forgetWrittenReasons(data.db);

  expect(reasonsOf(house, waiting)).toEqual([
    [1_000, null],
    [0, null],
    [2_000, null],
  ]);
  expect(reasonsOf(house, issued)).toContainEqual([0, "351"]);
  expect(
    [issued, cancelled, back].map((one) => documentOf(house, one))
  ).toEqual(kept);
  expect(totals()).toEqual(before);
  expect(data.journal.verify().ok).toBe(true);
  const seq = data.journal.lastSeq();
  forgetWrittenReasons(data.db);
  expect(data.journal.lastSeq()).toBe(seq);
});

it("a return has the reason of the invoice it gives back", () => {
  const house = smallHotel();
  const invoice = drafter(house)();
  writeReason(house, invoice, "351");
  issue(house, invoice);
  forgetWrittenReasons(house.engine().data.db);
  const back = house.call<{ id: string }>("billing.invoice.return", {
    invoice,
  }).id;
  expect(reasonsOf(house, back)).toContainEqual([0, "351"]);
});

it("the reason chosen on a draft stays while its line has no VAT, and goes when it has", () => {
  const house = smallHotel();
  const invoice = drafter(house)();
  const choose = (rate: number): unknown =>
    house.call("billing.invoice.vat", {
      invoice,
      version: documentOf(house, invoice).version,
      rate,
    });
  choose(0);
  writeReason(house, invoice, "335");
  choose(0);
  expect(reasonsOf(house, invoice)).toEqual([
    [1_000, null],
    [0, "335"],
    [0, "335"],
  ]);
  choose(2_000);
  expect(reasonsOf(house, invoice)).toEqual([
    [1_000, null],
    [0, "335"],
    [2_000, null],
  ]);
  choose(0);
  expect(reasonsOf(house, invoice)).toEqual([
    [1_000, null],
    [0, "335"],
    [0, null],
  ]);
});
