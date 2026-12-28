// A page with choices above its list opens with the first of them.
import { act, cleanup, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { MENU } from "../../lib/react/menu";
import { openHouse, smallHotel, tl } from "../support/house";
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

/** What shows a list's choices: the group, its buttons and how the chosen one is told. */
const GROUPS = [
  ["[role=tablist]", "[role=tab]", "aria-selected"],
  ["[role=radiogroup]", "[role=radio]", "aria-checked"],
] as const;

/** Every tab bar or row of filter buttons on the page whose first one is not the chosen one. */
const wronglyOpened = async (): Promise<string[]> => {
  await screen.findAllByRole("heading");
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
  const wrong: string[] = [];
  for (const [group, button, chosen] of GROUPS)
    for (const bar of document.querySelectorAll(group)) {
      const [first] = bar.querySelectorAll(button);
      if (first !== undefined && first.getAttribute(chosen) !== "true")
        wrong.push(bar.textContent);
    }
  return wrong;
};

afterEach(cleanup);

it.each(Object.values(MENU))(
  "opens $label with its first button",
  async ({ route }) => {
    show(smallHotel({ program: PROGRAM }), route);
    expect(await wronglyOpened()).toEqual([]);
  }
);

it("puts the board whose prices are shown first in the price list", async () => {
  const house = openHouse({ program: PROGRAM });
  const { id } = house.type("Standart");
  house.prices([{ roomTypeId: id, price: tl(3_500), board: "FB" }]);
  show(house, MENU.prices.route);
  const [first] = await screen.findAllByRole("radio");
  expect(first?.textContent).toBe("Tam pansiyon");
  expect(await wronglyOpened()).toEqual([]);
});
