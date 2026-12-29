import type { ProgramBar } from "@handijitcom/app-kit/program-react";
import type { BarFigure } from "@handijitcom/engine-accommodation";

import type { Route } from "./routes";

/** The figures under every screen, each of the list it opens (`dashboard.bar`). */
const BAR: ProgramBar<Route> = {
  items: [
    {
      id: "occupied",
      label: "Dolu oda",
      kind: "count",
      open: { view: "occupants", tab: "in" },
    },
    {
      id: "arriving",
      label: "Bugün gelecek",
      kind: "count",
      open: { view: "occupants", tab: "arriving" },
    },
    {
      id: "leaving",
      label: "Bugün çıkacak",
      kind: "count",
      open: { view: "occupants", tab: "leaving" },
    },
    {
      id: "receivable",
      label: "Alacak",
      kind: "money",
      open: { view: "guests", tab: "debtors" },
    },
    {
      id: "cash",
      label: "Kasa",
      kind: "money",
      open: { view: "accounts", tab: "till" },
    },
    {
      id: "bank",
      label: "Banka",
      kind: "money",
      open: { view: "accounts", tab: "till" },
    },
  ],
  read: (run) => run<Readonly<Record<BarFigure, number>>>("dashboard.bar"),
};

export { BAR };
