// Houses that nobody planned: random days of random desk work, and after every step what must
// hold of a house (engine document section 3.4).
import { freeByNight, nightsOf } from "@handijitcom/engine-accommodation";
import type { AccommodationWorld } from "@handijitcom/engine-accommodation/sqlite";
import { createTestWorld } from "@handijitcom/engine-accommodation/testing";
import type { TestWorld } from "@handijitcom/engine-accommodation/testing";
import { checkWorlds, runWorld } from "@handijitcom/engine-kit/testing";
import type { Invariant } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

import { DAY, tckn } from "../support/house";

type World = {
  readonly host: TestWorld;
  readonly engine: AccommodationWorld;
  readonly clock: { now: number };
  readonly types: readonly string[];
  readonly rooms: readonly string[];
};
type Id = { readonly id: string };

const DAY_MS = 86_400_000;

const setup = (): World => {
  const clock = { now: Date.parse(`${DAY}T09:00:00Z`) };
  let engine: AccommodationWorld | undefined;
  const host = createTestWorld({
    now: () => clock.now++,
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
  });
  const save = (channel: string, values: object): string =>
    host.call<Id>(`${channel}:save`, values).id;
  const types = ["Standart", "Suit"].map((name) =>
    save("rooms.room-type", { code: name, name, max_adults: 3 })
  );
  const rooms = ["101", "102", "201"].map((code, index) =>
    save("rooms.room", { code, room_type: types[index < 2 ? 0 : 1] })
  );
  const draft = host.call<Id & { version: number }>("pricing.tariff.save", {
    effectiveFrom: DAY,
    lines: types.map((roomTypeId, index) => ({
      roomTypeId,
      board: "BB",
      season: null,
      price: 300_000 * (index + 1),
      weekend: 350_000 * (index + 1),
      single: null,
      extra: 100_001,
      minNights: 1,
    })),
  });
  host.call("pricing.tariff.publish", {
    revision: draft.id,
    version: draft.version,
  });
  return { host, engine: engine as AccommodationWorld, clock, types, rooms };
};

/** What each operation has done somewhere, so that a world of refusals does not pass. */
const done = new Set<string>();

/** The random choices of one step: any number of them out of the step's own draw. */
const randomOf = ([seed = 0]: readonly number[]) => {
  let state = Math.floor(seed * 2 ** 32);
  const next = (): number => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
  const int = (from: number, to: number): number =>
    from + Math.floor(next() * (to - from + 1));
  return {
    chance: (share: number): boolean => next() < share,
    int,
    pick: <T>(rows: readonly T[]): T => rows[int(0, rows.length - 1)] as T,
  };
};
type Random = ReturnType<typeof randomOf>;
type Step = (world: World, random: Random) => void;
const attempt = ({ host }: World, channel: string, input: unknown): void => {
  const given = host.answer<{ ok?: boolean } | null>(channel, input);
  if (given?.ok !== false) done.add(channel);
};
const readAll = <R>({ engine }: World, sql: string): R[] =>
  engine.data.db.prepare(sql).all() as R[];
/** One of the rows a query finds. */
const pickRow = <R>(
  world: World,
  random: Random,
  sql: string
): R | undefined => {
  const rows = readAll<R>(world, sql);
  return rows.length === 0 ? undefined : random.pick(rows);
};
const dayAt = ({ clock }: World, offset: number): string =>
  new Date(clock.now + offset * DAY_MS).toISOString().slice(0, 10);
const room = (world: World, random: Random) => {
  const from = random.int(-1, 5);
  return {
    roomType: random.pick(world.types),
    room: random.chance(0.4) ? random.pick(world.rooms) : null,
    arrivalOn: dayAt(world, from),
    departureOn: dayAt(world, from + random.int(1, 4)),
    adults: random.int(1, 3),
    childAges: random.chance(0.2) ? [random.int(0, 17)] : [],
    board: "BB",
    manual: random.chance(0.1)
      ? { total: random.int(1, 999_999), reason: "Pazarlık" }
      : null,
    overbookReason: random.chance(0.15) ? "Biri gelmez" : "",
  };
};
const ROOMS = "accommodation_booking_room WHERE deleted_at IS NULL";
let people = 0;
const person = () => ({
  firstName: "Ali",
  lastName: "Can",
  nationality: "TR",
  idKind: "tckn",
  idNo: tckn(++people),
});

const STEPS: Readonly<Record<string, Step>> = {
  "bookings.create": (world, random) => {
    attempt(world, "bookings.create", {
      contactName: "Ali Can",
      channel: "phone",
      optionUntil: random.chance(0.2) ? `${dayAt(world, 1)}T18:00` : null,
      rooms: Array.from({ length: random.int(1, 2) }, () =>
        room(world, random)
      ),
    });
  },
  "bookings.assignRoom": (world, random) => {
    const row = pickRow<Id>(
      world,
      random,
      `SELECT id FROM ${ROOMS} AND room_id IS NULL AND status = 'active'`
    );
    if (row !== undefined)
      attempt(world, "bookings.assignRoom", {
        bookingRoom: row.id,
        room: random.pick(world.rooms),
      });
  },
  "bookings.autoAssign": (world) => {
    const plan = world.host.call<
      { bookingRoom: string; room: string | null }[]
    >("bookings.autoAssign.preview", { day: dayAt(world, 0) });
    attempt(world, "bookings.autoAssign", {
      rooms: plan.filter((one) => one.room !== null),
    });
  },
  "bookings.changeRoom": (world, random) => {
    const row = pickRow<
      Id & {
        version: number;
        room_type_id: string;
        room_id: string | null;
        arrival_on: string;
      }
    >(world, random, `SELECT * FROM ${ROOMS}`);
    if (row === undefined) return;
    const next = room(world, random);
    attempt(world, "bookings.changeRoom", {
      ...next,
      bookingRoom: row.id,
      version: row.version,
      ...(random.chance(0.6)
        ? {
            roomType: row.room_type_id,
            room: row.room_id,
            arrivalOn: row.arrival_on,
          }
        : {}),
    });
  },
  "bookings.cancel": (world, random) => {
    const row = pickRow<Id>(
      world,
      random,
      "SELECT id FROM accommodation_booking WHERE deleted_at IS NULL"
    );
    if (row !== undefined)
      attempt(
        world,
        random.pick(["bookings.cancel", "bookings.noShow", "bookings.confirm"]),
        { booking: row.id, reason: "Vazgeçti" }
      );
  },
  "bookings.cancelRoom": (world, random) => {
    const row = pickRow<Id>(world, random, `SELECT id FROM ${ROOMS}`);
    if (row !== undefined)
      attempt(world, "bookings.cancelRoom", {
        bookingRoom: row.id,
        reason: "Vazgeçti",
      });
  },
  "rooms.block:save": (world, random) => {
    const from = random.int(0, 6);
    attempt(world, "rooms.block:save", {
      room: random.pick(world.rooms),
      starts_on: dayAt(world, from),
      ends_on: dayAt(world, from + random.int(1, 2)),
      block_kind: "maintenance",
      reason: "Boya",
    });
  },
  "stays.checkIn": (world, random) => {
    const row = pickRow<Id & { room_id: string | null }>(
      world,
      random,
      `SELECT id, room_id FROM ${ROOMS} AND status = 'active' AND arrival_on <= '${dayAt(world, 0)}'`
    );
    if (row !== undefined)
      attempt(world, "stays.checkIn", {
        bookingRoom: row.id,
        room: row.room_id ?? random.pick(world.rooms),
        guests: [person()],
      });
  },
  "stays.moveRoom": (world, random) => {
    const row = pickRow<Id>(
      world,
      random,
      "SELECT id FROM accommodation_stay WHERE left_on IS NULL AND deleted_at IS NULL"
    );
    if (row === undefined) return;
    if (random.chance(0.5))
      attempt(world, "stays.moveRoom", {
        stay: row.id,
        room: random.pick(world.rooms),
        reason: "Gürültü",
      });
    else attempt(world, "stays.checkOut", { stays: [row.id] });
  },
  day: ({ clock }) => {
    clock.now += DAY_MS;
  },
  undo: ({ engine }) => {
    try {
      engine.undo.undo();
      done.add("undo");
    } catch {
      // Nothing to take back, or a later change stands on it.
    }
  },
};

/** The nights a house looks at: some behind, all a random booking may reach. */
const rangeOf = (world: World) => ({
  arrivalOn: dayAt(world, 0),
  departureOn: dayAt(world, 20),
});

/** What must hold, each failing as a test does. */
const INVARIANTS: readonly {
  readonly name: Invariant<World>["name"];
  readonly check: (world: World) => void;
}[] = [
  {
    // Section 3.4/1.
    name: "no room has two on one night",
    check: (world) => {
      const { takes, today } = world.engine.house.planOf(rangeOf(world));
      const seen = new Set<string>();
      for (const { roomId, arrivalOn, departureOn, isIn } of takes) {
        if (roomId === null) continue;
        for (const night of nightsOf({
          arrivalOn,
          departureOn:
            isIn && departureOn <= today ? dayAt(world, 1) : departureOn,
        })) {
          // A guest who overstays is in the way of the next one, whom nobody could foresee.
          if (night <= today) continue;
          const key = `${roomId} ${night}`;
          expect(seen.has(key), key).toBe(false);
          seen.add(key);
        }
      }
    },
  },
  {
    // Section 3.4/2.
    name: "a type is sold twice only with a reason",
    check: (world) => {
      const range = rangeOf(world);
      const plan = world.engine.house.planOf(range);
      const reasons = readAll<object>(
        world,
        `SELECT id FROM ${ROOMS} AND overbook_reason <> ''
           AND status IN ('active','in_house')`
      );
      for (const type of world.types)
        for (const { on, free } of freeByNight(type, range, plan))
          if (
            free < 0 &&
            on > plan.today &&
            !plan.takes.some(({ kind }) => kind === "block")
          )
            expect(reasons.length, `${type} ${on}`).toBeGreaterThan(0);
    },
  },
  {
    name: "a booking says what its rooms add up to",
    check: (world) => {
      expect(
        readAll(
          world,
          `SELECT b.id FROM accommodation_booking b WHERE b.deleted_at IS NULL AND (
          b.total <> (SELECT SUM(r.total) FROM accommodation_booking_room r WHERE r.booking_id = b.id
            AND r.deleted_at IS NULL AND (b.status IN ('cancelled','no_show')
              OR r.status NOT IN ('cancelled','no_show')))
          OR EXISTS (SELECT 1 FROM accommodation_booking_room r WHERE r.booking_id = b.id
            AND r.deleted_at IS NULL AND r.total <> (SELECT SUM(json_extract(n.value, '$.amount'))
              FROM json_each(r.nights_json) n))
          OR EXISTS (SELECT 1 FROM accommodation_booking_room r WHERE r.booking_id = b.id
            AND r.deleted_at IS NULL AND json_array_length(r.nights_json)
              <> julianday(r.departure_on) - julianday(r.arrival_on)))`
        )
      ).toEqual([]);
    },
  },
  {
    // Section 3.4/7.
    name: "who is in the house is known, and told of once",
    check: (world) => {
      expect(
        readAll(
          world,
          `SELECT s.id FROM accommodation_stay s WHERE s.deleted_at IS NULL AND (
          NOT EXISTS (SELECT 1 FROM accommodation_stay_guest g WHERE g.stay_id = s.id
            AND g.deleted_at IS NULL AND g.id_no <> '')
          OR (s.left_on IS NULL) <> EXISTS (SELECT 1 FROM accommodation_booking_room r
            WHERE r.id = s.booking_room_id AND r.status = 'in_house' AND r.room_id = s.room_id
              AND s.left_on IS NULL))`
        )
      ).toEqual([]);
      expect(
        readAll(
          world,
          `SELECT 1 FROM accommodation_guest_notice WHERE deleted_at IS NULL
          GROUP BY stay_guest_id, kind HAVING COUNT(*) > 1`
        )
      ).toEqual([]);
    },
  },
];

it("keeps every random house whole", () => {
  const run = (steps: Parameters<typeof runWorld<World>>[0]["steps"]) =>
    runWorld<World>({
      steps,
      setup,
      exec: (world, { op, draws }) => {
        (STEPS[op] as Step)(world, randomOf(draws));
      },
      invariants: INVARIANTS.map(({ name, check }) => ({
        name,
        check: (world) => {
          try {
            check(world);
            return null;
          } catch (error) {
            return (error as Error).message;
          }
        },
      })),
      teardown: ({ host }) => {
        host.close();
      },
    });
  expect(
    checkWorlds({
      seeds: Array.from(
        { length: Number(process.env["SEEDS"] ?? 200) },
        (_, index) => index + 1
      ),
      length: 40,
      ops: [
        "bookings.create",
        "bookings.create",
        "stays.checkIn",
        ...Object.keys(STEPS),
      ],
      run,
    })
  ).toEqual([]);
  expect([...done].sort()).toEqual([
    "bookings.assignRoom",
    "bookings.autoAssign",
    "bookings.cancel",
    "bookings.cancelRoom",
    "bookings.changeRoom",
    "bookings.confirm",
    "bookings.create",
    "bookings.noShow",
    "rooms.block:save",
    "stays.checkIn",
    "stays.checkOut",
    "stays.moveRoom",
    "undo",
  ]);
}, 600_000);
