// A long name or description leaves the amounts of a till's row in sight.
import { screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { smallHotel } from "../support/house";
import { show } from "../support/window";

// The frame around a program's screens: its updates and licence are other packages' screens.
vi.mock("@handijitcom/electron/renderer", () => ({
  syncTheme: () => () => undefined,
  updateClient: {},
}));
vi.mock("@handijitcom/electron/update-ui", () => ({
  UpdateGate: ({ children }: { children: ReactNode }) => children,
  UpdateBanner: () => null,
}));
vi.mock("@handijitcom/license/react", () => ({
  LicenseGate: ({ children }: { children: ReactNode }) => children,
  LicenseBanner: () => null,
  LicenseSettings: () => null,
  useLicense: () => ({ status: "active" }),
}));

const NAME = "Küçükosmanoğulları Yedek Parça Sanayi ve Ticaret Limited Şirketi";
/** Seven digits before the comma. */
const AMOUNT = 123_456_789;

/** The long words of a row give way to its amounts: they take a second line, in this many columns. */
const givesWay = async (words: string, columns: number): Promise<void> => {
  const [found] = await screen.findAllByText((_, element) =>
    element?.tagName === "TR" ? element.textContent.includes(words) : false
  );
  const cells = [...(found as HTMLTableRowElement).cells];
  const last = cells.findLastIndex(({ className }) =>
    className.includes("cell--money")
  );
  const long = cells
    .slice(0, last)
    .filter(({ textContent }) => textContent.length > 40);
  expect(long).toHaveLength(columns);
  for (const { className } of long)
    expect(className).toContain("cell--wrapped");
  expect(found?.textContent).toContain("1.234.567,89");
};

it("the payments of the till", async () => {
  const house = smallHotel({ program: PROGRAM });
  const booking = house.book([house.want(house.standard, 0, 3)], {
    contactName: NAME,
  });
  house.checkIn(booking, house.rooms[0]);
  house.call("billing.collect", {
    booking: booking.id,
    amount: AMOUNT,
    method: "cash",
    accept: ["over_debt"],
  });
  show(house, { view: "accounts", tab: "till" });
  await givesWay(NAME, 1);
});
