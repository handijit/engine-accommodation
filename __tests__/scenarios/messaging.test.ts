// What the desk puts off to a day (engine document section 7.6): written on a booking or a
// guest's card, on Bugün from its day on, gone once it is done.
import { describe, expect, it } from "vitest";

import { DAY, on, smallHotel, tl } from "../support/house";
import type { House, Row, Values } from "../support/house";

const remind = (house: House, of: Values, title: string, day = 0): Row =>
  house.call<Row>("messaging.task.add", { of, title, dueDate: on(day) });
const reminders = (house: House) =>
  house
    .today()
    .items.filter(({ group }) => group.endsWith("reminder")) as unknown as {
    group: string;
    id: string;
    record: string;
    version: number;
    title: string;
    text: string;
    tone: string;
  }[];
const guest = (house: House, name: string, phone: string): Row =>
  house.add("party.account", { name, phone });

describe("a reminder", () => {
  it("waits for its day, is late the day after, and goes once it is done", () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 9, 1)]);
    const of = { booking: booking.id };
    const later = remind(house, of, "Geliş saatini sor", 5);
    const first = remind(house, of, "  Dekontu iste ", 1);
    expect(
      house.call<Row[]>("messaging.task.list", { of }).map(({ id }) => id)
    ).toEqual([first.id, later.id]);
    expect(reminders(house)).toEqual([]);
    house.days(1);
    expect(reminders(house)).toEqual([
      {
        group: "reminder",
        id: first.id,
        version: first.version,
        record: booking.id,
        title: `${String(booking["contact_name"])} · ${String(booking["code"])}`,
        text: "Dekontu iste",
        tone: "warning",
      },
    ]);
    house.days(1);
    expect(reminders(house)).toMatchObject([
      { text: "Dekontu iste (23.12.2026)", tone: "danger" },
    ]);
    house.call("messaging.task.complete", {
      id: first.id,
      version: first.version,
    });
    expect(reminders(house)).toEqual([]);
    expect(house.call("messaging.task.list", { of })).toHaveLength(1);
  });

  it("is put off to another day, once from what was read", () => {
    const house = smallHotel();
    const card = guest(house, "Veli Can", "0532 100 00 01");
    const row = remind(house, { guest: card.id }, "Geri ara");
    expect(reminders(house)).toMatchObject([
      { group: "guest-reminder", record: card.id, title: "Veli Can" },
    ]);
    const change = {
      id: row.id,
      version: row.version,
      title: "Akşam ara",
      dueDate: on(2),
    };
    expect(house.call("messaging.task.change", change)).toMatchObject({
      title: "Akşam ara",
      dueDate: on(2),
    });
    expect(reminders(house)).toEqual([]);
    expect(house.refusal("messaging.task.change", change)).toBe(
      "VERSION_CONFLICT"
    );
  });

  it("is refused without its work, its day or its record", () => {
    const house = smallHotel();
    const card = guest(house, "Veli Can", "0532 100 00 01");
    const { fields } = house.issue("messaging.task.add", {
      of: { guest: card.id },
      title: " ",
      dueDate: "",
    });
    expect(fields.map(({ field }) => field)).toEqual(["title", "dueDate"]);
    for (const of of [{ booking: card.id }, { guest: house.standard.id }])
      expect(
        house.refusal("messaging.task.add", { of, title: "Ara", dueDate: DAY })
      ).toBe("NOT_FOUND");
  });

  it("goes to the card that stays, and off Bugün with a card that was removed", () => {
    const house = smallHotel();
    const [keep, gone] = [
      guest(house, "Veli Can", "0532 100 00 01"),
      guest(house, "Veli C.", "0532 100 00 02"),
    ] as [Row, Row];
    remind(house, { guest: gone.id }, "Geri ara");
    house.call("party.duplicates.merge", {
      keep: keep.id,
      merge: gone.id,
      version: gone.version,
    });
    expect(reminders(house)).toMatchObject([
      { record: keep.id, title: "Veli Can" },
    ]);
    expect(house.remove("party.account", keep)).toBeUndefined();
    expect(reminders(house)).toEqual([]);
  });
});

it("tells the ready text what the guest has paid", () => {
  const house = smallHotel();
  const booking = house.book([house.want(house.standard, 3, 1)]);
  const paid = () =>
    house.call<{ paid: number }>("bookings.detail", { booking: booking.id })
      .paid;
  expect(paid()).toBe(0);
  house.call("billing.collect", {
    booking: booking.id,
    amount: tl(1_000),
    method: "card",
  });
  expect(paid()).toBe(tl(1_000));
});
