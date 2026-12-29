import { expect, it } from "vitest";

import { on, openHouse, tl } from "../support/house";
import type { Row } from "../support/house";

type State = {
  balance: number;
  debts: { label: string; date: string; open: number }[];
};
type Line = {
  document: string | null;
  documentId: string | null;
  label: string;
  description: string;
  balance: number;
};

const owing = () => {
  const house = openHouse();
  const { id: guest } = house.add("party.account", {
    name: "Mehmet Kaya",
    kind: "guest",
  });
  const { id: charge } = house.call<Row>("party.charge", {
    guest,
    amount: tl(1_000),
    date: on(-3),
    description: "Kırılan ayna",
  });
  const state = (): State => house.call("party.account.state", { guest });
  const lines = (): Line[] =>
    house.call<{ rows: Line[] }>("party.account.statement", { guest }).rows;
  const collect = (amount: number): Row =>
    house.call("billing.collect", { guest, amount, method: "cash" });
  return { charge, collect, guest, house, lines, state };
};

it("writes a debt by hand that is the card's alone: no sale, no money, no account of a booking", () => {
  const { charge, guest, house, lines, state } = owing();
  expect(state()).toMatchObject({
    balance: tl(1_000),
    debts: [{ label: "Kırılan ayna", date: on(-3), open: tl(1_000) }],
  });
  expect(lines()).toMatchObject([
    {
      document: "charge",
      documentId: charge,
      label: "Borç",
      description: "Kırılan ayna",
      balance: tl(1_000),
    },
  ]);
  expect(
    house.call<{ rows: Row[] }>("party.account.debtors", {}).rows
  ).toMatchObject([{ guest }]);
  const { db } = house.engine().data;
  for (const table of ["treasury_movement", "accommodation_folio_line"])
    expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({
      n: 0,
    });
  house.call("party.charge", { guest, amount: tl(50), date: on(0) });
  expect(state().debts[1]).toMatchObject({ label: "Borç", open: tl(50) });
});

it("changes and takes back a debt nothing was collected of, and writes it again as it was", () => {
  const { charge, guest, house, state } = owing();
  const right = { charge, date: on(-3), description: "Kırılan ayna" };
  house.call("party.charge.change", { ...right, amount: tl(800) });
  expect(state().balance).toBe(tl(800));
  const was = house.call("party.charge.reverse", { charge });
  expect(state()).toMatchObject({ balance: 0, debts: [] });
  expect(was).toEqual({
    guest,
    amount: tl(800),
    date: on(-3),
    description: "Kırılan ayna",
  });
  expect(house.issue("party.charge.reverse", { charge }).code).toBe(
    "NOT_FOUND"
  );
  // It stands again under its own id.
  house.call("party.charge.change", { ...right, amount: tl(800) });
  expect(state()).toMatchObject({
    balance: tl(800),
    debts: [{ date: on(-3), open: tl(800) }],
  });
  expect(
    house.issue("party.charge.change", { ...right, charge: guest, amount: 1 })
      .code
  ).toBe("NOT_FOUND");
});

it("asks before a debt falls below what was collected of it; the money stays the guest's", () => {
  const { charge, collect, guest, house, state } = owing();
  collect(tl(600));
  const right = { charge, date: on(-3), description: "Kırılan ayna" };
  // What is still above the money needs no question.
  house.call("party.charge.change", { ...right, amount: tl(700) });
  expect(state()).toMatchObject({
    balance: tl(100),
    debts: [{ open: tl(100) }],
  });
  expect(
    house.issue("party.charge.change", { ...right, amount: tl(400) })
  ).toMatchObject({
    message:
      "Bu borcun 600,00 TL kadarı tahsil edilmiş; 200,00 TL misafirin alacağı olur. Yine de değişsin mi?",
    details: { accept: "collected", collected: tl(600), over: tl(200) },
  });
  house.call("party.charge.change", {
    ...right,
    amount: tl(400),
    accept: ["collected"],
  });
  expect(state()).toMatchObject({ balance: -tl(200), debts: [] });
  expect(house.issue("party.charge.reverse", { charge }).details).toMatchObject(
    { accept: "collected", over: tl(400) }
  );
  house.call("party.charge.reverse", { charge, accept: ["collected"] });
  expect(state()).toMatchObject({ balance: -tl(600), debts: [] });
  // The next debt is paid from it.
  house.call("party.charge", { guest, amount: tl(900), date: on(0) });
  expect(state()).toMatchObject({
    balance: tl(300),
    debts: [{ open: tl(300) }],
  });
});

it("shows the debt as it stands, and none once it is taken back", () => {
  const { charge, house } = owing();
  const get = (): unknown => house.call("party.charge.get", { charge });
  expect(get()).toEqual({
    amount: tl(1_000),
    date: on(-3),
    description: "Kırılan ayna",
  });
  house.call("party.charge.change", {
    charge,
    amount: tl(700),
    date: on(-3),
    description: "Ayna",
  });
  // Its day stays its own though the difference is written today.
  expect(get()).toEqual({
    amount: tl(700),
    date: on(-3),
    description: "Ayna",
  });
  house.call("party.charge.reverse", { charge });
  expect(get()).toBeNull();
});

it("opens the debt from its first row and from the one that puts it right, and from none once it is gone", () => {
  const { charge, house, lines } = owing();
  const opens = () =>
    lines().map(({ document, documentId }) => [document, documentId]);
  house.call("party.charge.change", {
    charge,
    amount: tl(700),
    date: on(-3),
    description: "Kırılan ayna",
  });
  const rows = opens();
  expect(rows.length).toBeGreaterThan(1);
  for (const row of rows) expect(row).toEqual(["charge", charge]);
  house.call("party.charge.reverse", { charge });
  expect(opens().map(([document]) => document)).not.toContain("charge");
});
