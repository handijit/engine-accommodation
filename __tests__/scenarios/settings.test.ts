import { BUSINESS_TYPES } from "@handijitcom/engine-accommodation";
import { expect, it } from "vitest";

import { openHouse, smallHotel, tl } from "../support/house";

const save = (key: string, value: unknown) => ({ key, value });

it("asks what the house is once, before its first room", () => {
  const { call, issue, setting } = openHouse();
  for (const { value } of BUSINESS_TYPES)
    call("core.businessType.apply", { businessType: value });
  expect(
    call("core.settings.get", { keys: ["core.businessType", "core.sellBy"] })
  ).toMatchObject({
    "core.businessType": { value: "guesthouse" },
    "core.sellBy": { value: "room" },
  });
  expect(() => {
    setting("core.sellBy", "room_type");
  }).toThrow("ilk kurulumda");
  expect(
    issue("core.businessType.apply", { businessType: "yurt" }).message
  ).toBeTruthy();
  expect(
    smallHotel().issue("core.businessType.apply", { businessType: "boutique" })
      .code
  ).toBe("WRONG_STATUS");
});

it("refuses a rule that does not hold", () => {
  const { issue, call } = openHouse();
  const refused = (key: string, value: unknown) =>
    issue("core.settings.save", save(key, value)).fields[0];
  expect(refused("core.checkInTime", "25:00")?.message).toContain("14:00");
  expect(refused("bookings.optionHours", 0)?.message).toContain("En az");
  expect(refused("pricing.boards", [])?.message).toContain("pansiyon");
  expect(refused("messaging.text.thanks", " ")?.message).toContain("boş");
  expect(
    refused("pricing.childRates", [
      { to: 6, percent: 0 },
      { to: 6, percent: 50 },
    ])?.message
  ).toContain("iki kez");
  expect(
    refused("pricing.seasons", [
      { code: "a", name: "Yaz", from: "06-01", to: "09-01" },
      { code: "b", name: "Bayram", from: "08-01", to: "08-10" },
    ])
  ).toBeDefined();
  const tax = (from: string, to: string | null, rate = 100) => ({
    from,
    to,
    rate,
  });
  const taxes = (...list: ReturnType<typeof tax>[]): string | undefined =>
    refused("folio.lodgingTax", list)?.message;
  expect(taxes(tax("2027-02-01", "2027-01-01"))).toContain("önce olamaz");
  for (const [first, second] of [
    [tax("2027-01-01", null), tax("2028-01-01", null)],
    [tax("2027-06-01", "2027-12-31"), tax("2027-01-01", "2027-06-01")],
    [tax("2027-06-01", "2027-12-31"), tax("2027-01-01", null)],
  ] as const)
    expect(taxes(first, second)).toContain("iki kez");
  call(
    "core.settings.save",
    save("folio.lodgingTax", [
      tax("2028-01-01", null, 200),
      tax("2027-01-01", "2027-12-31"),
      tax("2026-01-01", "2026-12-31"),
    ])
  );
  call("core.settings.save", save("sample.note", "x"));
});

it("finds a booking by its number and by its phone, however they are typed", () => {
  const { book, call, standard, want } = smallHotel();
  book([want(standard, 0, 1)], {
    contactName: "Deniz Kaya",
    phone: "0532 111 22 33",
  });
  const found = (text: string): number =>
    call<{ rows: unknown[] }>("bookings.booking:list", { search: text }).rows
      .length;
  for (const text of [
    "0532 111 22 33",
    "05321112233",
    "0090 532 111 22 33",
    "+90 532 111 22 33",
    "905321112233",
    "532 111",
    "0532",
    "111 22 33",
    "2233",
    "RZ-000001",
    "000001",
    "deniz 2233",
    "2233 deniz",
  ])
    expect({ text, found: found(text) }).toEqual({ text, found: 1 });
  for (const text of ["0533 111 22 33", "2234", "RZ-000002", "deniz 2234"])
    expect({ text, found: found(text) }).toEqual({ text, found: 0 });
});

it("finds a room, a guest and a booking from the top bar", () => {
  const { add, book, call, standard, want } = smallHotel();
  add("party.account", { name: "Deniz Kaya", phone: "0532 111 22 33" });
  book([want(standard, 0, 1)], { contactName: "Deniz Kaya" });
  const find = (text: string) =>
    call<{ kind: string; title: string; subtitle: string }[]>("shell.search", {
      text,
    });
  expect(find("deniz")).toMatchObject([
    { kind: "guest", subtitle: "+90 532 111 22 33" },
    {
      kind: "booking",
      title: "Deniz Kaya · RZ-000001",
      subtitle: "22.12.2026 · Kesin",
    },
  ]);
  expect(find("101")).toMatchObject([
    { kind: "room", title: "101", subtitle: "Standart" },
  ]);
  expect(call("shell.firstRun")).toMatchObject({ due: false });
});

it("sells an extra person only at a price somebody wrote", () => {
  const { call, issue, setting, standard, suite, want } = smallHotel();
  expect(
    issue("pricing.quote", want(suite, 0, 2, { adults: 3 }))
  ).toMatchObject({
    fields: [{ field: "adults" }],
    details: { reason: "missingNights", missingNights: expect.any(Array) },
  });
  setting("pricing.childRates", []);
  expect(
    call<{ total: number }>(
      "pricing.quote",
      want(standard, 0, 1, { childAges: [3] })
    ).total
  ).toBe(tl(4_000));
});
