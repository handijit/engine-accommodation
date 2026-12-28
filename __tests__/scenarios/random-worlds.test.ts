// Houses that nobody planned: random days of random desk work, and after every step what must
// hold of a house (engine document section 3.4).
import {
  DISCOUNT_SOURCE,
  freeByNight,
  lessShare,
  lodgingTax,
  nightsOf,
} from "@handijitcom/engine-accommodation";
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
  readonly company: string;
  /** Two contracts of one agency: a net one, and one with a share and an early discount. */
  readonly contracts: readonly string[];
  /** Two sites: at one the guest pays at the house, the other pays the rooms less its share. */
  readonly channels: readonly string[];
  readonly staff: readonly string[];
  /** What the reports said of each day when it was closed. */
  readonly closed: Map<string, string>;
};
type Id = { readonly id: string };

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

const dayFrom = (offset: number): string =>
  new Date(Date.parse(`${DAY}T00:00:00Z`) + offset * DAY_MS)
    .toISOString()
    .slice(0, 10);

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
  const company = save("party.account", {
    name: "Örnek Turizm",
    kind: "company",
    phone: null,
  });
  const agency = save("party.account", {
    name: "Örnek Tur",
    kind: "agency",
    phone: null,
  });
  const contracts = ["net", "commission"].map((mode, index) => {
    const contract = save("agency.contract", {
      account: agency,
      name: mode,
      starts_on: DAY,
      ends_on: dayFrom(90),
      rate_mode: mode,
      commission_pct: index === 0 ? null : 1_234,
      release_days: 2,
    });
    const list = host.call<Id & { version: number }>("pricing.tariff.save", {
      contract,
      effectiveFrom: DAY,
      lines: types.map((roomTypeId) => ({
        roomTypeId,
        board: "BB",
        season: null,
        price: 250_001 + index,
        weekend: null,
        single: null,
        extra: 90_001,
        minNights: 1,
      })),
    });
    host.call("pricing.tariff.publish", {
      revision: list.id,
      version: list.version,
    });
    host.call("agency.contract.activate", { contract });
    if (index === 1)
      host.call("agency.contract.terms", {
        contract,
        version: host.call<{ version: number }>("agency.contract:get", contract)
          .version,
        childRates: [],
        earlyBooking: [{ until: dayFrom(3), percent: 7 }],
      });
    return contract;
  });
  const channels = [
    { name: "Site" },
    { name: "Ödeyen site", account: company, commission_pct: 1_550 },
  ].map((values) => save("channels.channel", values));
  const staff = ["Ayla", "Nur"].map((name) =>
    save("staff.employee", { name, title: "Kat görevlisi" })
  );
  return {
    host,
    staff,
    engine: engine as AccommodationWorld,
    clock,
    types,
    rooms,
    company,
    channels,
    contracts,
    closed: new Map(),
  };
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
  new Date(clock.now + 3 * HOUR_MS + offset * DAY_MS)
    .toISOString()
    .slice(0, 10);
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
const FOLIOS =
  "SELECT id, account_id, booking_id FROM accommodation_folio WHERE deleted_at IS NULL";
const WAYS = ["cash", "card", "wire_transfer"] as const;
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
      contract: random.chance(0.3) ? random.pick(world.contracts) : null,
      optionUntil: random.chance(0.2) ? `${dayAt(world, 1)}T18:00` : null,
      rooms: Array.from({ length: random.int(1, 2) }, () =>
        room(world, random)
      ),
    });
  },
  "bookings.booking:save": (world, random) => {
    const row = pickRow<Id & { version: number }>(
      world,
      random,
      "SELECT id, version FROM accommodation_booking WHERE deleted_at IS NULL"
    );
    if (row !== undefined)
      attempt(world, "bookings.booking:save", {
        ...row,
        contract: random.pick([...world.contracts, null]),
      });
  },
  "channels.import.commit": (world, random) => {
    // A few numbers that come again and again: opened, changed and given up by turns.
    const rows = Array.from({ length: random.int(1, 3) }, () => {
      const from = random.int(-1, 6);
      return [
        `K${String(random.int(1, 5))}`,
        "Ece Can",
        dayAt(world, from),
        dayAt(world, from + random.int(1, 3)),
        random.int(1, 2),
        random.pick([null, 1_234.56, 5_000]),
        random.pick(["ok", "ok", "iptal"]),
      ];
    });
    attempt(world, "channels.import.commit", {
      channel: random.pick(world.channels),
      rows,
      mapping: {
        reference: 0,
        name: 1,
        arrival: 2,
        departure: 3,
        rooms: 4,
        price: 5,
        status: 6,
      },
      types: { "": random.pick(world.types) },
      picked: rows.map(([reference]) => reference),
      overbookReason: random.pick(["", "Site iptal etmedi"]),
    });
  },
  "agency.allotment.setRange": (world, random) => {
    const from = random.int(0, 6);
    attempt(world, "agency.allotment.setRange", {
      contract: random.pick(world.contracts),
      roomType: random.pick(world.types),
      from: dayAt(world, from),
      to: dayAt(world, from + random.int(0, 3)),
      rooms: random.pick([null, 0, 1, 2]),
    });
  },
  "agency.contract.turn": (world, random) => {
    attempt(
      world,
      random.pick(["agency.contract.end", "agency.contract.activate"]),
      { contract: random.pick(world.contracts) }
    );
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
  "bookings.discount": (world, random) => {
    const row = pickRow<Id>(
      world,
      random,
      "SELECT id FROM accommodation_booking WHERE deleted_at IS NULL AND status NOT IN ('cancelled','no_show')"
    );
    if (row !== undefined)
      attempt(world, "bookings.discount", {
        booking: row.id,
        discount: random.pick([
          { rate: random.int(1, 10_000) },
          { amount: random.int(1, 300_000) },
          null,
        ]),
      });
  },
  // One given up comes back: whole, or one of its rooms.
  "bookings.reopen": (world, random) => {
    const row = pickRow<{ id: string; booking_id: string }>(
      world,
      random,
      `SELECT id, booking_id FROM ${ROOMS} AND status IN ('cancelled', 'no_show')`
    );
    if (row !== undefined)
      attempt(world, "bookings.reopen", {
        booking: row.booking_id,
        bookingRoom: random.chance(0.3) ? row.id : null,
      });
  },
  "stays.checkIn.reverse": (world, random) => {
    const row = pickRow<Id>(
      world,
      random,
      `SELECT id FROM ${ROOMS} AND status = 'in_house'`
    );
    if (row !== undefined && random.chance(0.15))
      attempt(world, "stays.checkIn.reverse", { bookingRoom: row.id });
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
  // A room more, or one that is taken off sale and put back on: the days behind stay as they were.
  "rooms.room:save": (world, random) => {
    if (random.chance(0.3)) {
      attempt(world, "rooms.room:save", {
        code: String(random.int(300, 399)),
        room_type: random.pick(world.types),
      });
      return;
    }
    const id = random.pick(world.rooms);
    const row = world.host.call<{
      version: number;
      code: string;
      room_type: string;
      sellable: boolean;
    }>("rooms.room:get", id);
    attempt(world, "rooms.room:save", {
      id,
      version: row.version,
      code: row.code,
      room_type: row.room_type,
      sellable: !row.sellable,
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
        night: random.pick(["previous", "tonight", null]),
      });
  },
  "stays.moveRoom": (world, random) => {
    const row = pickRow<Id & { booking_room_id: string }>(
      world,
      random,
      "SELECT id, booking_room_id FROM accommodation_stay WHERE left_on IS NULL AND deleted_at IS NULL"
    );
    if (row === undefined) return;
    if (random.chance(0.5))
      attempt(world, "stays.moveRoom", {
        stay: row.id,
        room: random.pick(world.rooms),
        reason: "Gürültü",
      });
    else {
      const { accounts } = world.host.call<{
        accounts: { id: string | null; kind: string; left: number }[];
      }>("stays.checkOut.preview", { stays: [row.id] });
      attempt(world, "stays.checkOut", {
        stays: [row.id],
        payments: accounts
          .filter(
            ({ kind, left }) =>
              kind === "guest" && left > 0 && random.chance(0.8)
          )
          .map(({ id, left }) => ({
            folio: id,
            amount: left,
            method: random.pick(WAYS),
          })),
        withInvoice: random.chance(0.5),
        asDebt: random.chance(0.5),
      });
      // Pressed by mistake: taken back the same day.
      if (random.chance(0.4))
        attempt(world, "stays.checkOut.reverse", {
          bookingRoom: row.booking_room_id,
        });
    }
  },
  "stays.checkOut.reverse": (world, random) => {
    const row = pickRow<Id>(
      world,
      random,
      `SELECT id FROM ${ROOMS} AND status = 'checked_out'`
    );
    if (row !== undefined)
      attempt(world, "stays.checkOut.reverse", { bookingRoom: row.id });
  },
  "folio.postNights": (world) => {
    attempt(world, "folio.postNights", {});
  },
  "folio.post": (world, random) => {
    const booking = pickRow<Id>(
      world,
      random,
      "SELECT id FROM accommodation_booking WHERE deleted_at IS NULL"
    );
    if (booking !== undefined)
      attempt(world, "folio.post", {
        booking: booking.id,
        description: "Minibar",
        quantity: random.int(1, 40_000),
        unitPrice: random.int(1, 9_999_999),
        on: random.pick([dayAt(world, -1), null]),
      });
  },
  "folio.line": (world, random) => {
    const row = pickRow<{ id: string; folio_id: string; amount: number }>(
      world,
      random,
      "SELECT id, folio_id, amount FROM accommodation_folio_line"
    );
    if (row === undefined) return;
    const amount = random.int(1, Math.max(1, Math.abs(row.amount)));
    const other = pickRow<Id>(world, random, FOLIOS);
    const { folio_id: folio, id: line } = row;
    const [channel, input] = random.pick<readonly [string, object]>([
      ["folio.correct", { line, amount: random.chance(0.5) ? amount : 0 }],
      ["folio.discount", { folio, line: null, amount }],
      ["folio.discount", { folio, line, amount }],
      ["folio.transfer", { lines: [line], to: other?.id }],
      [
        "folio.split",
        {
          folio,
          lines: [line],
          title: "Öteki",
          guest: random.chance(0.5) ? world.company : null,
        },
      ],
    ]);
    attempt(world, channel, { reason: "Yanlış yazıldı", ...input });
  },
  "folio.route": (world, random) => {
    const booking = pickRow<Id>(
      world,
      random,
      "SELECT id FROM accommodation_booking WHERE deleted_at IS NULL"
    );
    if (booking !== undefined)
      attempt(world, "folio.route", {
        booking: booking.id,
        kind: random.pick(["room", "extra"]),
        guest: random.chance(0.7) ? world.company : null,
      });
  },
  "folio.close": (world, random) => {
    const folio = pickRow<Id & { status: string }>(
      world,
      random,
      "SELECT id, status FROM accommodation_folio WHERE deleted_at IS NULL"
    );
    if (folio !== undefined)
      attempt(
        world,
        folio.status === "closed" ? "folio.reopen" : "folio.close",
        {
          folio: folio.id,
          withInvoice: random.chance(0.5),
          asDebt: random.chance(0.5),
        }
      );
  },
  "billing.invoice.issue": (world, random) => {
    // Its account closes in the same step: a draft of another step is seldom still there.
    const folio = pickRow<Id>(
      world,
      random,
      "SELECT id FROM accommodation_folio WHERE status = 'open' AND charged > 0 AND deleted_at IS NULL"
    );
    if (folio !== undefined)
      attempt(world, "folio.close", { folio: folio.id, withInvoice: true });
    const invoice = pickRow<Id & { version: number }>(
      world,
      random,
      "SELECT id, version FROM commercialdocument_document WHERE status = 'draft' AND deleted_at IS NULL"
    );
    if (invoice !== undefined)
      attempt(world, "billing.invoice.issue", {
        invoice: invoice.id,
        version: invoice.version,
      });
  },
  "billing.collect": (world, random) => {
    const folio = pickRow<Id & { account_id: string; booking_id: string }>(
      world,
      random,
      FOLIOS
    );
    const booking = pickRow<Id>(
      world,
      random,
      "SELECT id FROM accommodation_booking WHERE deleted_at IS NULL"
    );
    if (booking !== undefined)
      attempt(world, "billing.collect", {
        ...random.pick([
          { booking: booking.id },
          { folio: folio?.id ?? null, booking: booking.id },
          { guest: folio?.account_id ?? world.company },
        ]),
        amount: random.int(1, 400_000),
        method: random.pick(WAYS),
      });
  },
  "billing.refund": (world, random) => {
    const folio = pickRow<Id & { over: number }>(
      world,
      random,
      "SELECT id, paid - charged AS over FROM accommodation_folio WHERE paid > charged"
    );
    if (folio !== undefined)
      attempt(world, "billing.refund", {
        folio: folio.id,
        amount: random.int(1, folio.over),
        method: "cash",
        reason: "Fazla ödeme",
      });
  },
  "billing.collect.reverse": (world, random) => {
    const row = pickRow<Id>(
      world,
      random,
      "SELECT id FROM treasury_movement WHERE deleted_at IS NULL AND party_account_id IS NOT NULL"
    );
    if (row !== undefined)
      attempt(world, "billing.collect.reverse", {
        movement: row.id,
        reason: "Yanlış yazıldı",
      });
  },
  "treasury.session.close": (world) => {
    const { tills } = world.host.call<{
      tills: { summary: { session: Id; expected: number } }[];
    }>("treasury.session.read", {});
    attempt(world, "treasury.session.close", {
      counts: tills.map(({ summary }) => ({
        sessionId: summary.session.id,
        counted: Math.max(0, summary.expected),
      })),
    });
  },
  "housekeeping.setStatus": (world, random) => {
    attempt(world, "housekeeping.setStatus", {
      rooms: [random.pick(world.rooms)],
      status: random.pick(["clean", "dirty", "inspect"]),
    });
  },
  "housekeeping.plan": (world) => attempt(world, "housekeeping.plan", {}),
  "housekeeping.distribute": (world, random) => {
    attempt(world, "housekeeping.distribute", {
      staff: random.chance(0.5) ? world.staff : [random.pick(world.staff)],
      again: random.chance(0.3),
    });
  },
  "housekeeping.fault": (world, random) => {
    attempt(world, "housekeeping.fault", {
      room: random.pick(world.rooms),
      note: "Klima",
      until: random.chance(0.6) ? dayAt(world, random.int(1, 4)) : null,
    });
  },
  day: ({ clock }) => {
    clock.now += DAY_MS;
  },
  /** The clock on to 00:30: what is asked then may be for the night before. */
  midnight: ({ clock }) => {
    const day = new Date(clock.now + 3 * HOUR_MS + DAY_MS);
    clock.now = Date.parse(`${day.toISOString().slice(0, 10)}T00:30:00+03:00`);
  },
  "nightaudit.close": (world, random) => {
    attempt(world, "folio.postNights", {});
    const read = world.host.call<{
      day: string;
      arrivals: readonly Id[];
    } | null>("nightaudit.read", {});
    if (read === null) return;
    for (const { id } of read.arrivals)
      attempt(world, "bookings.cancelRoom", {
        bookingRoom: id,
        reason: "Gelmedi",
      });
    if (random.chance(0.7))
      attempt(world, "treasury.session.close", {
        counts: world.host
          .call<{
            tills: { summary: { session: Id; expected: number } }[];
          }>("treasury.session.read", {})
          .tills.map(({ summary }) => ({
            sessionId: summary.session.id,
            counted: Math.max(0, summary.expected),
          })),
      });
    attempt(world, "nightaudit.close", { day: read.day });
  },
  undo: (world) => {
    const house = (): string =>
      JSON.stringify(
        readAll(
          world,
          "SELECT id, off_sale_json FROM accommodation_room WHERE deleted_at IS NULL ORDER BY 1"
        )
      );
    const was = house();
    try {
      world.engine.undo.undo();
      done.add("undo");
    } catch {
      // Nothing to take back, or a later change stands on it.
    }
    // A room's change taken back never was, on the days that were closed since either.
    if (house() !== was) world.closed.clear();
  },
};

/** The nights a house looks at: some behind, all a random booking may reach. */
const rangeOf = (world: World) => ({
  arrivalOn: dayAt(world, 0),
  departureOn: dayAt(world, 20),
});

/** Everything the reports say of a day. */
const reportsOf = ({ host }: World, day: string): string => {
  const period = { from: day, to: day };
  const report = (id: string, by?: string): unknown => {
    const { rows, totals } = host.call<{
      rows: { values: unknown }[];
      totals: unknown;
    }>("dashboard.report.page", {
      id,
      request: { filters: { period, ...(by === undefined ? {} : { by }) } },
    });
    return [rows.map(({ values }) => values), totals];
  };
  return JSON.stringify([
    report("occupancy", "day"),
    report("occupancy", "type"),
    report("income", "kind"),
    report("collections"),
    report("seasons"),
    host.call("billing.book.read", period),
  ]);
};

/** What must hold, each failing as a test does. */
const INVARIANTS: readonly {
  readonly name: Invariant<World>["name"];
  readonly check: (world: World) => void;
}[] = [
  {
    // Section 3.4/6.
    name: "a closed day is whole, and nothing is written on it after",
    check: (world) => {
      const through = world.engine.days.closedThrough();
      // Before its first day there was no house: the rooms written on that day fill it.
      if (through === null || through < DAY) return;
      expect(
        readAll(
          world,
          `SELECT l.id FROM accommodation_folio_line l
           JOIN accommodation_business_day d ON d.business_date = l.business_date
           WHERE l.created_at > d.closed_at`
        )
      ).toEqual([]);
      expect(
        readAll(
          world,
          `SELECT id FROM ${ROOMS} AND status = 'in_house'
             AND COALESCE(posted_until, arrival_on) <= '${through}'`
        )
      ).toEqual([]);
    },
  },
  {
    name: "what is written later leaves a closed day's reports as they were",
    check: (world) => {
      const through = world.engine.days.closedThrough();
      // Before its first day there was no house: the rooms written on that day fill it.
      if (through === null || through < DAY) return;
      if (!world.closed.has(through))
        world.closed.set(through, reportsOf(world, through));
      // One of the closed days in every state, each in its turn.
      const days = [...world.closed];
      const [day, said] = days[
        Math.floor(world.clock.now / 7) % days.length
      ] as [string, string];
      expect(`${day} ${reportsOf(world, day)}`).toBe(`${day} ${said}`);
    },
  },
  {
    name: "the day end expects of the cards what was taken since the last count",
    check: (world) => {
      const open = readAll<Id & { account_id: string }>(
        world,
        "SELECT id, account_id FROM treasury_session WHERE status = 'open' AND deleted_at IS NULL"
      );
      if (open.length === 0) return;
      const { tills } = world.host.call<{
        tills: readonly { comparisons: readonly { expected: number }[] }[];
      }>("treasury.session.read", {});
      const [{ taken }] = readAll<{ taken: number }>(
        world,
        `SELECT COALESCE(SUM(m.amount), 0) AS taken FROM treasury_movement m, treasury_account a,
           (SELECT COALESCE(MAX(closed_at), '') AS at, COALESCE(MAX(closing_date), '') AS day FROM treasury_session
             WHERE account_id = '${(open[0] as { account_id: string }).account_id}' AND deleted_at IS NULL) c
         WHERE a.id = m.account_id AND a.kind = 'pos' AND m.date >= c.day AND m.created_at > c.at`
      ) as [{ taken: number }];
      expect(
        tills.flatMap(({ comparisons }) =>
          comparisons.map(({ expected }) => expected)
        )
      ).toEqual(taken === 0 ? [] : [taken]);
    },
  },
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
            !plan.takes.some(({ kind }) => kind === "block") &&
            // As a room closed, one taken off sale leaves the bookings short of it.
            readAll(
              world,
              "SELECT id FROM accommodation_room WHERE sellable = 0"
            ).length === 0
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
    name: "a room is written with its agency's share, by who pays it",
    check: (world) => {
      // A night on the agency's own account is the net of what the booking says; on any other
      // account it is the whole.
      const nights = readAll<{
        id: string;
        amount: number;
        own: number;
        share: number;
        gross: number;
      }>(
        world,
        `SELECT l.id AS id, l.amount AS amount, b.commission_pct AS share,
           COALESCE(f.account_id = b.payer_id, 0) AS own,
           (SELECT json_extract(n.value, '$.amount') FROM json_each(r.nights_json) n
             WHERE json_extract(n.value, '$.on') = l.night_on) AS gross
         FROM accommodation_folio_line l
         JOIN accommodation_folio f ON f.id = l.folio_id
         JOIN accommodation_booking_room r ON r.id = l.source_id
         JOIN accommodation_booking b ON b.id = r.booking_id
         WHERE l.about = 'room' AND l.kind = 'room' AND l.reverses_id IS NULL
           AND b.payer_id IS NOT NULL
           AND l.id NOT IN (SELECT reverses_id FROM accommodation_folio_line WHERE reverses_id IS NOT NULL)`
      );
      for (const { amount, gross, id, own, share } of nights)
        if (gross !== null)
          expect(
            [gross, lessShare(gross, share)],
            `${id} ${String(own)}`
          ).toContain(amount);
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
          OR EXISTS (SELECT 1 FROM accommodation_stay_guest g WHERE g.stay_id = s.id
            AND g.entered_on <> s.entered_on)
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
  {
    // Section 3.4/5.
    name: "an account is what its lines add up to, and one debt says the same",
    check: (world) => {
      expect(
        readAll(
          world,
          `SELECT * FROM (SELECT f.code, f.charged, f.paid, f.kind, f.status,
            COALESCE((SELECT SUM(l.amount) FROM accommodation_folio_line l
              WHERE l.folio_id = f.id AND l.about <> 'money'), 0) AS written,
            COALESCE((SELECT SUM(l.amount) FROM accommodation_folio_line l
              WHERE l.folio_id = f.id AND l.about = 'money'), 0) AS money,
            COALESCE((SELECT SUM(CASE m.side WHEN 'debit' THEN m.amount ELSE -m.amount END) FROM party_movement m
              WHERE m.source_type = 'accommodation.folio' AND m.source_id = f.id), 0) AS debt
          FROM accommodation_folio f) WHERE charged <> written OR paid <> -money OR debt <> charged
            OR charged < 0 OR (kind = 'guest' AND status = 'closed' AND charged < paid)`
        )
      ).toEqual([]);
    },
  },
  {
    name: "a payer owes what was charged less what was paid",
    check: (world) => {
      expect(
        readAll(
          world,
          `SELECT * FROM (SELECT a.id, COALESCE((SELECT b.debit - b.credit FROM party_balance b
              WHERE b.account_id = a.id), 0) AS balance,
            COALESCE((SELECT SUM(CASE m.side WHEN 'debit' THEN m.amount ELSE -m.amount END) FROM party_movement m
              WHERE m.account_id = a.id), 0) AS moved,
            COALESCE((SELECT SUM(f.charged) FROM accommodation_folio f WHERE f.account_id = a.id), 0)
              - COALESCE((SELECT SUM(m.amount) FROM treasury_movement m
                WHERE m.party_account_id = a.id AND m.deleted_at IS NULL), 0) AS said
          FROM party_account a) WHERE balance <> said OR balance <> moved`
        )
      ).toEqual([]);
    },
  },
  {
    // Section 3.4/6.
    name: "a night is charged once, with its tax",
    check: (world) => {
      const standing = `accommodation_folio_line l WHERE l.reverses_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM accommodation_folio_line r WHERE r.reverses_id = l.id)`;
      expect(
        readAll(
          world,
          `SELECT l.source_id, l.night_on FROM ${standing} AND l.about = 'room'
           GROUP BY 1, 2 HAVING COUNT(*) > 1`
        )
      ).toEqual([]);
      // The discount of a whole booking is shared between the price and its tax: seen below.
      const ownPrice = `l.source_type <> '${DISCOUNT_SOURCE}'`;
      const taxes = new Map(
        readAll<{ source_id: string; amount: number }>(
          world,
          `SELECT l.source_id, l.amount FROM ${standing} AND l.about = 'lodging_tax' AND ${ownPrice}`
        ).map(({ source_id, amount }) => [source_id, amount])
      );
      const priced = readAll<{ id: string; amount: number }>(
        world,
        `SELECT l.id, l.amount FROM ${standing} AND l.about IN ('room','room_discount') AND ${ownPrice}`
      );
      for (const { id, amount } of priced)
        expect(taxes.get(id) ?? 0, id).toBe(lodgingTax(amount, 100) + 0);
      expect(
        [...taxes.keys()].filter((id) => !priced.some((one) => one.id === id))
      ).toEqual([]);
    },
  },
  {
    name: "the discount of a whole booking is all on its open accounts",
    check: (world) => {
      const accounts = readAll<{
        booking: string;
        rate: number | null;
        amount: number | null;
        closed: number;
        gross: number;
        off: number;
      }>(
        world,
        `SELECT b.id AS booking, b.discount_rate AS rate, b.discount_amount AS amount, f.status = 'closed' AS closed,
           COALESCE(SUM(CASE WHEN l.source_type <> '${DISCOUNT_SOURCE}' AND l.about <> 'fee' THEN l.amount END), 0) AS gross,
           COALESCE(SUM(CASE WHEN l.source_type = '${DISCOUNT_SOURCE}' THEN -l.amount END), 0) AS off
         FROM accommodation_booking b JOIN accommodation_folio f ON f.booking_id = b.id
         LEFT JOIN accommodation_folio_line l ON l.folio_id = f.id AND l.about <> 'money'
         WHERE f.account_id IS NOT b.payer_id GROUP BY f.id`
      );
      for (const { amount, booking, closed, gross, off, rate } of accounts) {
        expect(off, booking).toBeGreaterThanOrEqual(0);
        if (closed === 1) continue;
        if (rate !== null)
          // Each part is rounded by itself.
          expect(Math.abs(off - (gross * rate) / 10_000), booking).toBeLessThan(
            20
          );
        else if (amount === null) expect(off, booking).toBe(0);
      }
      for (const booking of new Set(accounts.map((one) => one.booking))) {
        const own = accounts.filter((one) => one.booking === booking);
        const amount = own[0]?.amount ?? null;
        if (amount === null || own.some(({ closed }) => closed === 1)) continue;
        const sum = (of: "gross" | "off"): number =>
          own.reduce((total, one) => total + one[of], 0);
        expect(sum("off"), booking).toBe(Math.min(amount, sum("gross")));
      }
    },
  },
  {
    name: "a room asks for what its state asks for",
    check: (world) => {
      const rooms = readAll<{ id: string; state: string; kinds: string }>(
        world,
        `SELECT m.id AS id, COALESCE(h.status, 'clean') AS state, COALESCE((SELECT
             GROUP_CONCAT(t.kind) FROM accommodation_hk_task t WHERE t.room_id = m.id
               AND t.status = 'open' AND t.deleted_at IS NULL), '') AS kinds
         FROM accommodation_room m LEFT JOIN accommodation_hk_status h
           ON h.room_id = m.id AND h.deleted_at IS NULL`
      );
      for (const { id, kinds, state } of rooms) {
        const open = kinds.split(",").filter(Boolean);
        expect(open.includes("fault"), id).toBe(state === "out_of_order");
        if (state === "dirty")
          expect(["departure", "stayover"], id).toContain(open[0]);
        if (state === "inspect") expect(open, id).toContain("inspect");
      }
      // One thing at a time. A mark of yesterday that is taken back opens yesterday's task
      // again beside today's; the next morning closes it.
      expect(
        readAll(
          world,
          `SELECT room_id FROM accommodation_hk_task WHERE status = 'open' AND deleted_at IS NULL
           GROUP BY room_id, business_date HAVING COUNT(*) > 1`
        )
      ).toEqual([]);
      // What closed a room for a fault is over when the fault is.
      expect(
        readAll(
          world,
          `SELECT b.id FROM accommodation_room_block b JOIN accommodation_hk_task t ON t.id = b.source_id
           WHERE b.deleted_at IS NULL AND t.status <> 'open' AND b.ends_on > '${dayAt(world, 0)}'`
        )
      ).toEqual([]);
    },
  },
  {
    name: "an invoice says what its account was charged",
    check: (world) => {
      const drafts = readAll<Id>(
        world,
        `SELECT id FROM commercialdocument_document WHERE deleted_at IS NULL`
      );
      for (const { id } of drafts) {
        const { document, folio } = world.host.call<{
          document: { totals: { payable: number } };
          folio: string;
        }>("billing.invoice.detail", { invoice: id });
        const [sum] = readAll<{ status: string; total: number }>(
          world,
          `SELECT f.status AS status, SUM(CASE WHEN l.about IN ('money','fee') THEN 0 ELSE l.amount END) AS total
           FROM accommodation_folio f JOIN accommodation_folio_line l ON l.folio_id = f.id
           WHERE f.id = '${folio}'`
        );
        expect(sum).toEqual({
          status: "closed",
          total: document.totals.payable,
        });
      }
    },
  },
];

/** The houses are built in parts, each with its own time limit; what they did is counted over all. */
const PARTS = [0, 1, 2, 3];
const SEEDS = Number(process.env["SEEDS"] ?? 200);

it.each(PARTS)(
  "keeps every random house whole, part %i",
  (part) => {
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
        seeds: Array.from({ length: SEEDS }, (_, index) => index + 1).filter(
          (seed) => seed % PARTS.length === part
        ),
        length: 60,
        ops: [
          "bookings.create",
          "bookings.create",
          "stays.checkIn",
          ...Object.keys(STEPS),
        ],
        run,
      })
    ).toEqual([]);
  },
  300_000
);

it("did every operation in some house", () => {
  expect([...done].sort()).toEqual([
    "agency.allotment.setRange",
    "agency.contract.activate",
    "agency.contract.end",
    "billing.collect",
    "billing.collect.reverse",
    "billing.invoice.issue",
    "billing.refund",
    "bookings.assignRoom",
    "bookings.autoAssign",
    "bookings.booking:save",
    "bookings.cancel",
    "bookings.cancelRoom",
    "bookings.changeRoom",
    "bookings.confirm",
    "bookings.create",
    "bookings.discount",
    "bookings.noShow",
    "bookings.reopen",
    "channels.import.commit",
    "folio.close",
    "folio.correct",
    "folio.discount",
    "folio.post",
    "folio.postNights",
    "folio.reopen",
    "folio.route",
    "folio.split",
    "folio.transfer",
    "housekeeping.distribute",
    "housekeeping.fault",
    "housekeeping.plan",
    "housekeeping.setStatus",
    "nightaudit.close",
    "rooms.block:save",
    "rooms.room:save",
    "stays.checkIn",
    "stays.checkIn.reverse",
    "stays.checkOut",
    "stays.checkOut.reverse",
    "stays.moveRoom",
    "treasury.session.close",
    "undo",
  ]);
});
