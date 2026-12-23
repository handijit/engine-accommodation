import { createTestWorld } from "@handijitcom/engine-accommodation/testing";
import type {
  TestWorld,
  TestWorldOptions,
} from "@handijitcom/engine-accommodation/testing";
import type { AccommodationWorld } from "@handijitcom/engine-accommodation/sqlite";
import { onTestFinished } from "vitest";

type Values = Readonly<Record<string, unknown>>;
type Row = Values & { readonly id: string; readonly version: number };

const DAY = "2026-12-22";
const DAY_MS = 86_400_000;

/** An amount in kuruş. */
const tl = (lira: number): number => Math.round(lira * 100);
/** A day so many from the tests' first. */
const on = (offset: number): string =>
  new Date(Date.parse(`${DAY}T00:00:00Z`) + offset * DAY_MS)
    .toISOString()
    .slice(0, 10);

/** A TR identity number whose check digits are right, one for each number. */
const tckn = (seed: number): string => {
  const first = String(100_000_000 + seed);
  const digits = [...first].map(Number) as number[];
  const at = (index: number): number => digits[index] as number;
  const odd = at(0) + at(2) + at(4) + at(6) + at(8);
  const even = at(1) + at(3) + at(5) + at(7);
  const tenth = (((odd * 7 - even) % 10) + 10) % 10;
  const last = (odd + even + tenth) % 10;
  return `${first}${String(tenth)}${String(last)}`;
};

/** A house to test: the engine over a file, a clock to move and short ways to its records. */
const openHouse = (options: TestWorldOptions = {}) => {
  // Midday in Istanbul: Tuesday, 22 December 2026, 12:00.
  const clock = { now: Date.parse(`${DAY}T09:00:00Z`) };
  let engine: AccommodationWorld | undefined;
  const world: TestWorld = createTestWorld({
    // Every row a moment of its own, as in life.
    now: () => clock.now++,
    ...options,
    sector: {
      ...options.sector,
      operations: (opened) => {
        engine = opened;
        return options.sector?.operations?.(opened) ?? {};
      },
    },
  });
  onTestFinished(world.close);
  const { call } = world;

  const add = (channel: string, values: Values): Row =>
    call<Row>(`${channel}:save`, { ...values });
  const get = (channel: string, id: string): Row =>
    call<Row>(`${channel}:get`, id);
  const change = (channel: string, row: Row, values: Values): Row =>
    call<Row>(`${channel}:save`, {
      id: row.id,
      version: get(channel, row.id).version,
      ...values,
    });
  const list = (channel: string, query: Values = {}) =>
    call<{ rows: Row[]; total: number }>(`${channel}:list`, query);
  const remove = (channel: string, row: Row): string | undefined =>
    world.refusal(`${channel}:remove`, {
      id: row.id,
      version: get(channel, row.id).version,
    });

  type Refused = {
    readonly code: string;
    readonly message: string;
    readonly fields: readonly { field: string; message: string }[];
    readonly details: Values;
  };
  /** An operation's whole refusal; it fails when the operation passes. */
  const issue = (channel: string, input: unknown): Refused => {
    const given = world.answer<Refused & { ok?: boolean }>(channel, input);
    if (given.ok !== false) throw new Error(`${channel} was not refused`);
    return given;
  };

  let count = 0;
  const type = (name: string, more: Values = {}): Row =>
    add("rooms.room-type", { code: name.slice(0, 3), name, ...more });
  const room = (kind: Row, code: string, more: Values = {}): Row =>
    add("rooms.room", { code, room_type: kind.id, ...more });
  /** One price a night for each type, the same in every season. */
  const prices = (
    lines: readonly (Values & { roomTypeId: string; price: number })[],
    effectiveFrom = DAY
  ): void => {
    const { draft } = call<{ draft: { version: number } | null }>(
      "pricing.tariff.read"
    );
    const saved = call<Row>("pricing.tariff.save", {
      effectiveFrom,
      version: draft?.version ?? null,
      lines: lines.map((line) => ({
        board: "BB",
        season: null,
        weekend: null,
        single: null,
        extra: null,
        minNights: 1,
        ...line,
      })),
    });
    call("pricing.tariff.publish", {
      revision: saved.id,
      version: saved.version,
    });
  };
  const want = (
    kind: Row,
    from: number,
    nights: number,
    more: Values = {}
  ) => ({
    roomType: kind.id,
    arrivalOn: on(from),
    departureOn: on(from + nights),
    adults: 2,
    board: "BB",
    ...more,
  });
  const book = (
    rooms: readonly ReturnType<typeof want>[],
    more: Values = {}
  ): Row =>
    call<Row>("bookings.create", {
      contactName: `Misafir ${String(++count)}`,
      channel: "phone",
      rooms,
      ...more,
    });
  type Detail = {
    booking: Row;
    rooms: (Row & {
      room: string | null;
      state: string;
      stay: string | null;
      total: number;
      nightly: { on: string; amount: number }[];
      guests: Row[];
    })[];
  };
  const detail = (booking: Row): Detail =>
    call<Detail>("bookings.detail", { booking: booking.id });
  const firstRoom = (booking: Row) =>
    detail(booking).rooms[0] as Detail["rooms"][number];
  const person = (name = "Ayşe Yılmaz", more: Values = {}) => {
    const [firstName = "", lastName = ""] = name.split(" ");
    return {
      firstName,
      lastName,
      nationality: "TR",
      idKind: "tckn",
      idNo: tckn(++count),
      ...more,
    };
  };
  const checkIn = (
    booking: Row,
    room: Row,
    guests: readonly unknown[] = [person()]
  ): string =>
    call<{ stay: string }>("stays.checkIn", {
      bookingRoom: firstRoom(booking).id,
      room: room.id,
      guests,
    }).stay;
  /** The key back: what is left of the guests' accounts is paid by card as they leave. */
  const checkOut = (stays: readonly string[], more: Values = {}) => {
    const { accounts } = call<{
      accounts: { id: string | null; kind: string; left: number }[];
    }>("stays.checkOut.preview", { stays });
    return call<{ papers: Row[]; invoices: Row[] }>("stays.checkOut", {
      stays,
      payments: accounts
        .filter(({ kind, left }) => kind === "guest" && left > 0)
        .map(({ id, left }) => ({ folio: id, amount: left, method: "card" })),
      ...more,
    });
  };
  const setting = (key: string, value: unknown): void => {
    const [kept] = Object.values(
      call<Record<string, { version?: number }>>("core.settings.get", {
        keys: [key],
      })
    );
    call("core.settings.save", {
      key,
      value,
      ...(kept?.version ? { version: kept.version } : {}),
    });
  };
  const today = () =>
    call<{
      day: string;
      figures: Record<string, number>;
      items: { group: string; title: string; text: string; tone: string }[];
      waiting: number;
    }>("dashboard.today");
  const report = (id: string, filters: Values = {}) => {
    const { rows, ...page } = call<{
      rows: { values: Values }[];
      totals: Record<string, { value: number }>;
    }>("dashboard.report.page", { id, request: { filters, limit: 500 } });
    return {
      ...page,
      rows: rows.map(({ values }) => values),
      totals: Object.fromEntries(
        Object.entries(page.totals).map(([key, { value }]) => [key, value])
      ),
    };
  };

  return {
    ...world,
    world,
    add,
    book,
    change,
    checkIn,
    checkOut,
    clock,
    days: (many: number) => {
      clock.now += many * DAY_MS;
    },
    detail,
    engine: () => engine as AccommodationWorld,
    firstRoom,
    get,
    issue,
    list,
    person,
    prices,
    remove,
    report,
    room,
    setting,
    today,
    type,
    want,
  };
};
type House = ReturnType<typeof openHouse>;

/** Two types with their rooms and prices: three standard, one suite. */
const smallHotel = (options: TestWorldOptions = {}) => {
  const house = openHouse(options);
  const standard = house.type("Standart", { max_adults: 3, max_children: 2 });
  const suite = house.type("Suit", { base_adults: 2, max_adults: 4 });
  const rooms = ["101", "102", "103"].map((code) => house.room(standard, code));
  const big = house.room(suite, "201");
  house.prices([
    {
      roomTypeId: standard.id,
      price: tl(3_000),
      weekend: tl(3_600),
      single: tl(2_400),
      extra: tl(1_000),
    },
    { roomTypeId: suite.id, price: tl(6_000), minNights: 2 },
  ]);
  return { ...house, big, rooms: rooms as [Row, Row, Row], standard, suite };
};

export type { House, Row, Values };
export { DAY, on, openHouse, smallHotel, tckn, tl };
