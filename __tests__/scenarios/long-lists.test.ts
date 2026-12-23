// Lists longer than a page: nothing is left out of a choice or a morning's work in silence.
import { readAll } from "@handijitcom/app-kit/program-react";
import { randomUUID } from "node:crypto";

import { addDays } from "@handijitcom/date";
import { expect, it } from "vitest";

import { closedSessions } from "../../lib/sqlite/till-days";
import { smallHotel } from "../support/house";
import type { Values } from "../support/house";

/** Copies of a row, as many as are asked, each with what sets it apart. */
const copies = (
  db: {
    prepare: (sql: string) => {
      all: (...p: never[]) => unknown[];
      run: (...p: never[]) => unknown;
    };
  },
  table: string,
  id: string,
  many: number,
  change: (index: number) => Values
): void => {
  const [row] = db
    .prepare(`SELECT * FROM ${table} WHERE id = ?`)
    .all(id as never) as [Values];
  const names = Object.keys(row);
  const insert = db.prepare(
    `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`
  );
  for (let index = 0; index < many; index += 1) {
    const copy: Values = { ...row, id: randomUUID(), ...change(index) };
    insert.run(...(names.map((name) => copy[name]) as never[]));
  }
};
const sessionsOf = (many: number) => ({
  listSessions: ({ offset = 0, limit = 50 } = {}) => ({
    rows: Array.from(
      { length: Math.max(0, Math.min(limit, many - offset)) },
      (_, index) => ({
        id: String(offset + index),
        // The till of today is open; the others go back a day each.
        closingDate:
          offset + index === 0
            ? null
            : addDays("2026-12-22", -(offset + index)),
      })
    ) as never,
    total: many,
  }),
});

it("finds a counted day among more than a list draws", () => {
  const page = { offset: 0, limit: 200 };
  const tills = sessionsOf(1_201);
  const all = closedSessions(tills, "", page);
  expect([all.rows.length, all.total]).toEqual([200, 1_200]);
  const oldest = addDays("2026-12-22", -1_200);
  expect(
    closedSessions(tills, oldest.split("-").reverse().join("."), page).rows
  ).toMatchObject([{ closingDate: oldest }]);
  expect(closedSessions(sessionsOf(0), "", page).total).toBe(0);
});

it("offers every room of a big house", async () => {
  const house = smallHotel();
  const [first] = house.rooms;
  copies(
    house.engine().data.db,
    "accommodation_room",
    first.id,
    1_100,
    (index) => ({
      code: `K${String(index)}`,
      code_key: `k${String(index)}`,
    })
  );
  const rows = await readAll<{ id: string }>(
    (channel, input) =>
      Promise.resolve(house.call(channel as never, input as never)),
    "rooms.room:list",
    { filters: { sellable: true } }
  );
  expect(new Set(rows.map(({ id }) => id)).size).toBe(1_104);
  expect(
    await readAll(
      (channel, input) =>
        Promise.resolve(house.call(channel as never, input as never)),
      "channels.channel:list"
    )
  ).toEqual([]);
});

it("counts everyone at breakfast, whatever the screen asks", () => {
  const house = smallHotel();
  const booking = house.book([house.want(house.standard, 0, 2)]);
  house.checkIn(booking, house.rooms[0]);
  const { db } = house.engine().data;
  const [stay] = db
    .prepare("SELECT id, booking_room_id AS room FROM accommodation_stay")
    .all() as [{ id: string; room: string }];
  const guests = Array.from({ length: 600 }, () => randomUUID());
  copies(db, "accommodation_booking_room", stay.room, 600, (index) => ({
    id: guests[index],
  }));
  copies(db, "accommodation_stay", stay.id, 600, (index) => ({
    booking_room_id: guests[index],
  }));
  house.days(1);
  const read = house.call<{ rows: unknown[]; total: number }>(
    "stays.breakfast",
    {
      limit: 200,
    }
  );
  expect(read.rows).toHaveLength(read.total);
  expect(read.total).toBeGreaterThan(500);
});

it("counts all that waits on Bugün, past the lines it reads", () => {
  const house = smallHotel();
  house.book([house.want(house.standard, 0, 2)]);
  const before = house.today();
  expect(before.waiting).toBe(before.items.length);
  const { db } = house.engine().data;
  const [room] = db
    .prepare("SELECT id FROM accommodation_booking_room")
    .all() as [{ id: string }];
  copies(db, "accommodation_booking_room", room.id, 60, () => ({}));
  const { figures, items, waiting } = house.today();
  expect(items.filter(({ group }) => group === "unassigned")).toHaveLength(50);
  expect(waiting).toBe(before.waiting + 60);
  expect(figures["arrivals"]).toBe(61);
});
