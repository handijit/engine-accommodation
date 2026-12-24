// Ayarlar › Belge seçenekleri: the company switches the logo, the phone, the signature boxes and a
// note; what the law wants on a paper prints whatever it chose, and a paper issued stays as it was.
import { expect, it } from "vitest";

import { DOCUMENT_RULES } from "../../lib/sqlite/document-rules";
import { smallHotel, tl } from "../support/house";

const NOTE = "Bizi tercih ettiğiniz için teşekkürler";
const PHONE = /216\D*123\D*45\D*67/u;

it("prints what the company chose, never less than the law wants", () => {
  const house = smallHotel();
  const { version } = house.call<{ version: number }>("core.company.get");
  house.call("core.company.save", {
    version,
    name: "Deniz Otel",
    phone: "0216 123 45 67",
  });
  const booking = house.book([house.want(house.standard, 0, 2)]);
  const stay = house.checkIn(booking, house.rooms[0]);
  const paid = () =>
    house.call<{ id: string; output: string }>("billing.collect", {
      booking: booking.id,
      amount: tl(100),
      method: "card",
    });
  const issued = paid();
  const page = (output: string, record: string) => {
    const { html } = house.call<{ html: string }>("outputs.render", {
      output,
      record,
    });
    const root = /<body[^>]*>\s*<[^>]*>/u.exec(html)?.[0] ?? "";
    return {
      isSigned: !root.includes("hd-without-signs"),
      hasNote: html.includes(NOTE),
      hasPhone: PHONE.test(html),
    };
  };
  const whole = { isSigned: true, hasNote: false, hasPhone: true };
  expect(page(issued.output, issued.id)).toEqual(whole);
  const { choices, offered } = house.call<{
    choices: Readonly<Record<string, unknown>>;
    offered: string[];
  }>("core.document.choices", null);
  // The VAT of an invoice is not the company's to leave out, and no paper prints photos.
  expect(offered).toEqual(["logo", "phone", "signs", "note"]);

  house.call("core.document.choices.save", {
    ...choices,
    phone: false,
    signs: false,
    note: NOTE,
  });
  const next = paid();
  expect(page(next.output, next.id)).toEqual({
    isSigned: false,
    hasNote: true,
    hasPhone: false,
  });
  expect(page("registration-card", stay)).toEqual(whole);
  // The receipt given before the change is the one the guest holds.
  expect(page(issued.output, issued.id)).toEqual(whole);
});

it("names only documents the engine prints", () => {
  const house = smallHotel();
  const saidOf = (output: string): string => {
    try {
      house.call("outputs.render", { output, record: "yok" });
      return "";
    } catch (error) {
      return String(error).replaceAll(output, "");
    }
  };
  const unknown = saidOf("no-such-paper");
  expect(unknown).not.toBe("");
  for (const code of Object.keys(DOCUMENT_RULES))
    expect(saidOf(code), code).not.toBe(unknown);
});
