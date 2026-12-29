import { ACCOMMODATION_SAMPLE } from "@handijitcom/engine-accommodation/sqlite";
import { expect, it } from "vitest";

import { openHouse, smallHotel, tl } from "../support/house";
import type { House, Row } from "../support/house";

/** An amount as it is printed, in kuruş; a price has up to four decimals. */
const amountOf = (text: string): number =>
  Math.round(
    Number(
      (/-?[\d.]+(?:,\d+)?(?= TL)/u.exec(text)?.[0] ?? "0")
        .replaceAll(".", "")
        .replace(",", ".")
    ) * 10_000
  ) / 100;

/** The lines of an invoice as the customer reads them. */
const linesOf = (html: string) => {
  const [, head = "", body = ""] =
    /<thead><tr>(<th>#<\/th>.*?)<\/tr><\/thead>\s*<tbody>(.*?)<\/tbody>/su.exec(
      html
    ) ?? [];
  // The columns of the code and the discount are printed only when a line fills them.
  const heads = [...head.matchAll(/<th[^>]*>(.*?)<\/th>/gsu)].map(
    ([, title = ""]) => title
  );
  return [...body.matchAll(/<tr>(.*?)<\/tr>/gsu)].map(([, row = ""]) => {
    const cells = [...row.matchAll(/<td[^>]*>(.*?)<\/td>/gsu)].map(
      ([, cell = ""]) => cell
    );
    const under = (title: string): string => cells[heads.indexOf(title)] ?? "";
    const [name, quantity, price, off, amount] = [
      under("Açıklama"),
      under("Miktar"),
      under("Birim fiyat"),
      under("İskonto"),
      under("Tutar"),
    ];
    return {
      name,
      unit: quantity.replace(/^[\d.,]+\s*/u, ""),
      quantity: Number(
        (/^[\d.,]+/u.exec(quantity)?.[0] ?? "")
          .replaceAll(".", "")
          .replace(",", ".")
      ),
      price: amountOf(price),
      discount: amountOf(off),
      amount: amountOf(amount),
    };
  });
};

/** Quantity × unit price − discount is the line's amount, but for the rounding of the price. */
const expectSums = (html: string): ReturnType<typeof linesOf> => {
  const lines = linesOf(html);
  expect(lines.length).toBeGreaterThan(0);
  for (const { name, quantity, price, discount, amount } of lines) {
    expect(amount, name).toBeGreaterThan(0);
    expect(
      Math.abs(quantity * price - discount - amount),
      `${name}: ${String(quantity)} × ${String(price)} − ${String(discount)} = ${String(amount)}`
    ).toBeLessThanOrEqual(0.5 + quantity * 0.005 + 1e-6);
  }
  return lines;
};

const print = (house: Pick<House, "call">, record: string): string =>
  house.call<{ html: string }>("outputs.render", { output: "invoice", record })
    .html;

it("every line of the sample's invoices adds up", { timeout: 60_000 }, () => {
  const house = openHouse({ sector: { sample: ACCOMMODATION_SAMPLE } });
  house.call("sample.load");
  const { rows } = house.call<{ rows: Row[] }>("billing.invoice:list", {
    limit: 100,
  });
  expect(rows.length).toBeGreaterThan(10);
  for (const { id } of rows) expectSums(print(house, id));
});

it("nights are counted as nights, and a discount stands on its line", () => {
  const house = smallHotel();
  const booking = house.book([house.want(house.standard, 0, 2)]);
  const stay = house.checkIn(booking, house.rooms[0]);
  const { folio, line } = house.call<{ folio: string; line: string }>(
    "folio.post",
    {
      booking: booking.id,
      description: "Masaj",
      quantity: 30_000,
      unitPrice: 3_333_300,
    }
  );
  house.call("folio.discount", {
    folio,
    line,
    amount: tl(100),
    reason: "Uzun kalan",
  });
  house.days(2);
  house.call("folio.postNights");
  const { charged } = house.call<{ folio: { charged: number } }>(
    "folio.detail",
    { folio }
  ).folio;
  const { invoices } = house.call<{ invoices: Row[] }>("stays.checkOut", {
    stays: [stay],
    payments: [{ amount: charged, method: "card" }],
    withInvoice: true,
  });
  const [nights, extra] = expectSums(print(house, invoices[0]?.id as string));
  // 3.000 TL a night, as it was agreed: the VAT in it is told at the bottom only.
  expect(nights).toMatchObject({ unit: "gece", quantity: 2, price: tl(3_000) });
  expect(extra?.discount).toBeGreaterThan(0);
  // The e-document's unit is still one of its list.
  const { document } = house.call<{
    document: { lines: { unitCode: string }[] };
  }>("billing.invoice.detail", { invoice: invoices[0]?.id });
  expect(document.lines[0]?.unitCode).toBe("DAY");
});

it("what was sold without a card takes one rate on the invoice's draft", () => {
  const house = smallHotel();
  const spa = house.add("pricing.extra", {
    name: "Havuz",
    sale_price: 100_0000,
    vat_rate: 1_000,
  });
  const booking = house.book([house.want(house.standard, 0, 1)]);
  const stay = house.checkIn(booking, house.rooms[0]);
  const post = (more: object): unknown =>
    house.call("folio.post", { booking: booking.id, ...more });
  post({ product: spa.id });
  post({ description: "Masaj", unitPrice: 1_200_0000 });
  post({ description: "Kitap", unitPrice: 101_0000 });
  house.days(1);
  const [draft] = house.checkOut([stay], { withInvoice: true }).invoices as [
    Row,
  ];
  const detail = () =>
    house.call<{
      cardlessRate: number | null;
      payable: number;
      document: {
        id: string;
        version: number;
        lines: {
          id: string;
          description: string;
          vatRate: number;
          exemptionCode: string | null;
        }[];
        totals: { payable: number };
      };
    }>("billing.invoice.detail", { invoice: draft.id });
  const rates = (): number[] =>
    detail().document.lines.map(({ vatRate }) => vatRate);
  const before = detail();
  expect(before.cardlessRate).toBe(2_000);
  expect(rates()).toEqual([1_000, 1_000, 2_000, 2_000]);
  const choose = (rate: number): unknown =>
    house.call("billing.invoice.vat", {
      invoice: draft.id,
      version: detail().document.version,
      rate,
    });
  choose(100);
  expect(rates()).toEqual([1_000, 1_000, 100, 100]);
  expect(detail().cardlessRate).toBe(100);
  // The VAT is inside the price: what is paid stays.
  expect(detail().document.totals).toMatchObject({
    payable: before.document.totals.payable,
  });
  choose(0);
  // Why they have no VAT is asked once, before it is issued; nothing is half done without it.
  const issue = (more: object = {}) => ({
    invoice: draft.id,
    version: detail().document.version,
    ...more,
  });
  expect(
    house
      .issue("billing.invoice.issue", issue())
      .fields.map(({ field }) => field)
  ).toContain("exemption");
  expect(detail().cardlessRate).toBe(0);
  const codes = () =>
    detail().document.lines.map(({ exemptionCode }) => exemptionCode);
  const [, , massage] = detail().document.lines;
  house.call(
    "billing.invoice.exemption",
    issue({ exemption: "350", lines: [massage?.id] })
  );
  expect(codes()).toEqual([null, null, "350", null]);
  house.call("billing.invoice.issue", issue({ exemption: "351" }));
  expect(codes()).toEqual([null, null, "350", "351"]);
  expect(detail().cardlessRate).toBeNull();
  expect(
    house.refusal("billing.invoice.vat", {
      invoice: draft.id,
      version: detail().document.version,
      rate: 1_000,
    })
  ).toBe("WRONG_STATUS");
});

it("a service sold apart is of the general rate, the night of its own 10 %", () => {
  const house = smallHotel();
  const booking = house.book([house.want(house.standard, 0, 1)]);
  const stay = house.checkIn(booking, house.rooms[0]);
  house.call("folio.post", {
    booking: booking.id,
    description: "Masaj",
    unitPrice: 1_200_0000,
  });
  house.days(1);
  const [draft] = house.checkOut([stay], { withInvoice: true }).invoices as [
    Row,
  ];
  const { document } = house.call<{
    document: { lines: { vatRate: number; vatAmount: number }[] };
  }>("billing.invoice.detail", { invoice: draft.id });
  // 1.200 TL with 20 % inside is 200 TL, not the 109,09 TL of the night's rate.
  expect(document.lines).toMatchObject([
    { vatRate: 1_000, vatAmount: 272_73 },
    { vatRate: 2_000, vatAmount: 200_00 },
  ]);
});

it("an invoice of the wrong one is cancelled alone and made out to the right one", () => {
  const house = smallHotel();
  const booking = house.book([house.want(house.standard, 0, 1)]);
  const stay = house.checkIn(booking, house.rooms[0]);
  house.days(1);
  const [first] = house.checkOut([stay], { withInvoice: true }).invoices as [
    Row,
  ];
  const { folio } = house.call<{ folio: string }>("billing.invoice.detail", {
    invoice: first.id,
  });
  const { version } = house.get("billing.invoice", first.id);
  expect(house.refusal("billing.invoice.cancel", { invoice: first.id })).toBe(
    "WRONG_STATUS"
  );
  house.call("billing.invoice.issue", { invoice: first.id, version });
  expect(house.refusal("billing.invoice.draft", { folio })).toBe("CONFLICT");
  const before = house.call<{ folio: Row }>("folio.detail", { folio }).folio;
  house.call("billing.invoice.cancel", { invoice: first.id });
  expect(house.get("billing.invoice", first.id)).toMatchObject({
    status: "cancelled",
    open_amount: null,
  });
  const after = house.call<{ folio: Row; canReopen: boolean }>("folio.detail", {
    folio,
  });
  expect(after.folio).toEqual(before);
  expect(after.canReopen).toBe(true);
  const other = house.add("party.account", {
    name: "Demir Ltd.",
    kind: "company",
  });
  const second = house.call<{ id: string; version: number }>(
    "billing.invoice.draft",
    { folio }
  );
  expect(
    house.refusal("billing.invoice.recipient", {
      invoice: second.id,
      version: second.version,
      guest: "yok",
    })
  ).toBe("NOT_FOUND");
  const moved = house.call<{ id: string; version: number }>(
    "billing.invoice.recipient",
    { invoice: second.id, version: second.version, guest: other.id }
  );
  house.call("billing.invoice.issue", {
    invoice: moved.id,
    version: moved.version,
  });
  expect(house.get("billing.invoice", moved.id)["party_name"]).toBe(
    "Demir Ltd."
  );
  expect(
    house.refusal("billing.invoice.recipient", {
      invoice: moved.id,
      version: moved.version,
      guest: other.id,
    })
  ).toBe("WRONG_STATUS");
});

it("a service without a card takes the company's rate, the night never", () => {
  const house = smallHotel();
  house.call("core.settings.save", { key: "company.vat_rate", value: 100 });
  const booking = house.book([house.want(house.standard, 0, 1)]);
  const stay = house.checkIn(booking, house.rooms[0]);
  house.call("folio.post", {
    booking: booking.id,
    description: "Masaj",
    unitPrice: 101_0000,
  });
  house.days(1);
  const [draft] = house.checkOut([stay], { withInvoice: true }).invoices as [
    Row,
  ];
  const { document } = house.call<{
    document: { lines: { vatRate: number }[] };
  }>("billing.invoice.detail", { invoice: draft.id });
  expect(document.lines.map(({ vatRate }) => vatRate)).toEqual([1_000, 100]);
});

it("no reason is written for a line the user sold without VAT; the lodging tax is no such line", () => {
  const house = smallHotel();
  const card = house.add("pricing.extra", {
    name: "Tur",
    sale_price: 100_0000,
    vat_rate: 0,
  });
  /** The draft's lines of a night with a service of the card and one written by hand. */
  const drafted = () => {
    const booking = house.book([house.want(house.standard, 0, 1)]);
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
    const read = () =>
      house.call<{
        document: {
          version: number;
          lines: {
            vatRate: number;
            exemptionCode: string | null;
            otherTaxes: { code: string }[];
          }[];
        };
      }>("billing.invoice.detail", { invoice: draft.id }).document;
    return { id: draft.id, read };
  };
  const reasons = (
    lines: ReturnType<ReturnType<typeof drafted>["read"]>["lines"]
  ) => lines.map(({ exemptionCode, vatRate }) => [vatRate, exemptionCode]);

  // The rate of a card, and the one chosen on the draft.
  const first = drafted();
  const [night] = first.read().lines;
  expect(night).toMatchObject({
    vatRate: 1_000,
    exemptionCode: null,
    otherTaxes: [{ code: "0059" }],
  });
  house.call("billing.invoice.vat", {
    invoice: first.id,
    version: first.read().version,
    rate: 0,
  });
  expect(reasons(first.read().lines)).toEqual([
    [1_000, null],
    [0, null],
    [0, null],
  ]);
  // The company's own rate.
  house.call("core.settings.save", { key: "company.vat_rate", value: 0 });
  expect(reasons(drafted().read().lines)).toEqual([
    [1_000, null],
    [0, null],
    [0, null],
  ]);
});

it("reports the invoices issued with their VAT by rate: a cancelled one nothing, a return less", () => {
  const house = smallHotel();
  /** A night with a massage beside it, its invoice issued. */
  const issued = (at: number): Row => {
    const booking = house.book([house.want(house.standard, 0, 1)]);
    const stay = house.checkIn(booking, house.rooms[at] as Row);
    house.call("folio.post", {
      booking: booking.id,
      description: "Masaj",
      unitPrice: 1_200_0000,
    });
    const [draft] = house.checkOut([stay], { withInvoice: true }).invoices as [
      Row,
    ];
    house.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    return draft;
  };
  const rows = () => house.report("issued-invoices");
  const [first, second] = [issued(0), issued(1)];
  const {
    document: { totals: document },
  } = house.call<{
    document: {
      totals: { grandTotal: number; vatTotal: number; otherTaxTotal: number };
    };
  }>("billing.invoice.detail", { invoice: first.id });
  const whole = {
    kind: "Fatura",
    vat_100: 0,
    vat_1000: 272_73,
    vat_2000: 200_00,
    vat: document.vatTotal,
    lodging: document.otherTaxTotal,
    total: document.grandTotal,
  };
  expect(document.vatTotal).toBe(472_73);
  expect(rows().rows).toMatchObject([whole, whole]);
  for (const row of rows().rows)
    expect(
      Number(row["base"]) + Number(row["vat"]) + Number(row["lodging"])
    ).toBe(row["total"]);
  expect(rows().totals).toMatchObject({
    vat: 2 * 472_73,
    total: 2 * document.grandTotal,
  });
  house.call("billing.invoice.cancel", { invoice: first.id });
  const back = house.call<Row>("billing.invoice.return", {
    invoice: second.id,
  });
  // A draft is no invoice yet.
  expect(rows().rows).toHaveLength(2);
  house.call("billing.invoice.issue", {
    invoice: back.id,
    version: back.version,
  });
  expect(rows().rows.map(({ kind, total }) => [kind, total])).toEqual([
    ["İptal", 0],
    ["Fatura", document.grandTotal],
    ["İade", -document.grandTotal],
  ]);
  expect(rows().totals).toMatchObject({
    base: 0,
    vat: 0,
    lodging: 0,
    total: 0,
  });
});
