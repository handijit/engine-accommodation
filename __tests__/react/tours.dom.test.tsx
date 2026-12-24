import { afterEach, expect, test } from "vitest";

import { MENU, SETTINGS_ITEM } from "../../lib/react/menu";
import { toursOf } from "../../lib/react/tours";
import type { MenuItemId } from "../../lib/shared/program";

const ITEMS = Object.keys(MENU) as MenuItemId[];
const SIDEBAR = [
  ...ITEMS.map((id) => ({ label: MENU[id].label, route: MENU[id].route })),
  { label: "Ayarlar", route: SETTINGS_ITEM.route },
  { label: "Yardım", route: { view: "today" } },
];

afterEach(() => {
  document.body.replaceChildren();
});

test("the general tour tells every item of the sidebar, in its order, on its own screen", () => {
  const nav = document.createElement("nav");
  for (const { label } of SIDEBAR) {
    const item = document.createElement("a");
    item.textContent = label;
    nav.append(item);
  }
  document.body.append(nav);

  const labels = Object.fromEntries(ITEMS.map((id) => [id, MENU[id].label]));
  const [general] = toursOf({ menu: ITEMS }, labels);
  const told = general?.steps.map(({ route, target }) => ({
    label: typeof target === "function" ? target()?.textContent : target,
    route,
  }));

  expect(told).toEqual(SIDEBAR);
});
