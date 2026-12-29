// A paper saved as a PDF is found again by its name: whose it is, which paper it is, its number or its day.
import { expect, it } from "vitest";

import { smallHotel, tl } from "../support/house";
import type { House, Row } from "../support/house";

type Printed = {
  readonly html: string;
  readonly fileName: {
    readonly of: string | null;
    readonly document: string;
    readonly detail: string;
  };
};

const print = (
  house: House,
  output: string,
  record: string,
  params: object = {}
): Printed => house.call<Printed>("outputs.render", { output, record, params });
const fileOf = (...asked: Parameters<typeof print>) => {
  const { detail, document, of } = print(...asked).fileName;
  return [of, document, detail];
};

/** A stay with a deposit and a payment, left with an invoice. */
const stayed = () => {
  const house = smallHotel();
  const booking = house.book([house.want(house.standard, 0, 2)]);
  const deposit = house.call<Row>("billing.collect", {
    booking: booking.id,
    amount: tl(500),
    method: "cash",
  });
  const stay = house.checkIn(booking, house.rooms[0]);
  const [folio] = house.call<[Row & { code: string; guest: string }]>(
    "folio.ofBooking",
    { booking: booking.id }
  );
  return { house, booking, deposit, stay, folio };
};

it("names a guest's papers after the guest", () => {
  const { booking, deposit, folio, house, stay } = stayed();
  const { day } = house.today();
  const name = house.list("folio.folio").rows[0]?.["party_name"];
  expect(name).toBeTruthy();
  expect(fileOf(house, "confirmation", booking.id)).toEqual([
    booking["contact_name"],
    "Rezervasyon teyidi",
    booking["code"],
  ]);
  const [ofDeposit, kind, number] = fileOf(house, "down-payment", deposit.id);
  expect([ofDeposit, kind]).toEqual([name, "Kapora makbuzu"]);
  expect(number).toMatch(/\d/u);
  expect(fileOf(house, "registration-card", stay).slice(1)).toEqual([
    "Kayıt kartı",
    `oda ${String(house.rooms[0]?.["code"])} ${day}`,
  ]);
  expect(fileOf(house, "folio-statement", folio.id)).toEqual([
    name,
    "Konaklama hesap dökümü",
    folio.code,
  ]);
  expect(fileOf(house, "privacy-notice", folio.guest)).toEqual([
    name,
    "Aydınlatma metni",
    day,
  ]);
  // Every day of the account until today, or the days that were asked for.
  expect(fileOf(house, "account-statement", folio.guest)).toEqual([
    name,
    "Hesap dökümü",
    day,
  ]);
  expect(
    fileOf(house, "account-statement", folio.guest, {
      from: "2026-01-01",
      to: "2026-01-31",
    })[2]
  ).toBe("2026-01-01 2026-01-31");
  house.days(2);
  house.call("folio.postNights");
  const { invoices, papers } = house.checkOut([stay], { withInvoice: true });
  expect(fileOf(house, "payment", papers[0]?.id as string)[1]).toBe("Makbuz");
  const [invoice] = invoices as [Row];
  expect(fileOf(house, "invoice", invoice.id)).toEqual([
    name,
    "Fatura",
    "taslak",
  ]);
  const { number: given } = house.call<{ number: string }>(
    "billing.invoice.issue",
    { invoice: invoice.id, version: invoice.version }
  );
  expect(fileOf(house, "invoice", invoice.id)[2]).toBe(given);
});

it("names an Excel file as the PDF of the same paper", () => {
  const { folio, house } = stayed();
  const { day } = house.today();
  const name = house.list("folio.folio").rows[0]?.["party_name"];
  expect(name).toBeTruthy();
  for (const [params, detail] of [
    [{}, day],
    [{ from: "2026-01-01", to: "2026-01-31" }, "2026-01-01 2026-01-31"],
  ] as const) {
    const asked = {
      output: "account-statement",
      record: folio.guest,
      params,
    };
    const { fileName, tables } = house.call<{
      fileName: Printed["fileName"];
      tables: unknown[];
    }>("outputs.excel", asked);
    expect(tables).not.toEqual([]);
    expect(fileName).toEqual({ of: name, document: "Hesap dökümü", detail });
    expect(fileName).toEqual(
      print(house, "account-statement", folio.guest, params).fileName
    );
  }
});

it("names a day's list after its day", () => {
  const { house } = stayed();
  const { day } = house.today();
  expect(fileOf(house, "guest-list", "all")).toEqual([
    null,
    "Konaklayan listesi",
    day,
  ]);
  expect(fileOf(house, "breakfast-list", day)).toEqual([
    null,
    "Kahvaltı listesi",
    day,
  ]);
  expect(fileOf(house, "hk-list", "none").slice(1)).toEqual([
    "Temizlik listesi",
    day,
  ]);
});

it("says where to pay on what asks for money, never on a receipt or a list", () => {
  const { booking, deposit, folio, house, stay } = stayed();
  house.call("core.settings.save", {
    key: "company.bank_accounts",
    value: [
      { bank: "Ziraat", iban: "TR330006100519786457841326", isShown: true },
    ],
  });
  const says = (output: string, record: string): boolean =>
    print(house, output, record).html.includes("ÖDEME İÇİN");
  expect(says("confirmation", booking.id)).toBe(true);
  expect(says("folio-statement", folio.id)).toBe(true);
  for (const [output, record] of [
    ["down-payment", deposit.id],
    ["registration-card", stay],
    ["guest-list", "all"],
    ["privacy-notice", folio.guest],
  ] as const)
    expect(says(output, record), output).toBe(false);
});
