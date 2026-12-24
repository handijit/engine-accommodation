// A paper is kept in the step that issues it, whole or not at all; one only looked at is not kept,
// and one handed out later stays as it was given (`outputs.keep`). A reminder is written whole too.
import { describe, expect, it } from "vitest";

import { expectWhole } from "../support/cut";
import { DAY, on, smallHotel, tl } from "../support/house";
import type { House, Row } from "../support/house";

const PRINTS = "doctemplate_print";

const keptOf = ({ engine }: House): string[] =>
  (
    engine()
      .db.raw.prepare(`SELECT output FROM ${PRINTS} ORDER BY output`)
      .all() as { output: string }[]
  ).map(({ output }) => output);

describe("a step cut off at its paper leaves nothing behind", () => {
  it("taking money and closing its till", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 2)]);
    const wrote = expectWhole(house, PRINTS, () =>
      house.call("billing.collect", {
        booking: booking.id,
        amount: tl(500),
        method: "cash",
      })
    );
    expect(wrote).toContain("treasury_movement");
    const [till] = house.call<{
      tills: { summary: { session: { id: string } } }[];
    }>("treasury.session.read").tills;
    const closed = expectWhole(house, PRINTS, () =>
      house.call("treasury.session.close", {
        counts: [{ sessionId: till?.summary.session.id, counted: tl(500) }],
      })
    );
    expect(closed).toContain("treasury_session");
    expect(keptOf(house)).toEqual(["cash-close", "down-payment"]);
  });

  it("issuing an invoice and closing the day", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 1)]);
    const stay = house.checkIn(booking, house.rooms[0]);
    house.days(1);
    house.call("folio.postNights");
    expect(
      expectWhole(house, PRINTS, () =>
        house.call("nightaudit.close", { day: DAY })
      )
    ).toContain("accommodation_business_day");
    const { invoices } = house.checkOut([stay], {
      payments: [{ amount: tl(3_000) + 2_727, method: "card" }],
      withInvoice: true,
    }) as unknown as { invoices: [Row] };
    const [{ id: invoice, version }] = invoices;
    expect(
      expectWhole(house, PRINTS, () =>
        house.call("billing.invoice.issue", { invoice, version })
      )
    ).toContain("commercialdocument_document");
  });
});

it("writes a reminder whole, whichever of its rows it is cut off at", () => {
  const house = smallHotel();
  const of = { booking: house.book([house.want(house.standard, 0, 1)]).id };
  const add = () =>
    house.call<Row>("messaging.task.add", {
      of,
      title: "Havluyu hazırla",
      dueDate: on(1),
    });
  const { id, version } = add();
  const last = (step: () => unknown) =>
    expectWhole(house, "data_journal", step);
  last(add);
  const steps = [
    ["messaging.task.change", { title: "İki havlu", dueDate: on(2) }],
    ["messaging.task.complete", {}],
    ["messaging.task.reopen", {}],
  ] as const;
  let seen = version;
  for (const [channel, more] of steps)
    last(() => {
      ({ version: seen } = house.call<Row>(channel, {
        id,
        version: seen,
        ...more,
      }));
    });
});

describe("a lost item's record", () => {
  it("follows its item while it is looked at and stays once handed out", () => {
    const house = smallHotel();
    const item = house.add("housekeeping.lost-item", {
      description: "Siyah cüzdan",
      place: "Lobi",
      found_on: DAY,
    });
    const items = [{ output: "lost-item", record: item.id }];
    const give = (to: string) =>
      house.call("housekeeping.lostItem.close", {
        item: item.id,
        outcome: "returned",
        to,
      });
    const show = () =>
      house.call<{ html: string }>("outputs.render", items[0]).html;
    give("Zeynep Demir");
    expect(show()).toContain("Zeynep Demir");
    house.call("outputs.merge", { items });
    expect(keptOf(house)).toEqual([]);
    house.call("outputs.keep", { items });
    // Given to somebody else after all: the paper is that one's.
    house.engine().undo.undo();
    give("Ali Kaya");
    expect(show()).toContain("Ali Kaya");
    house.call("outputs.keep", { items });
    expect(keptOf(house)).toEqual(["lost-item", "lost-item"]);
  });
});
