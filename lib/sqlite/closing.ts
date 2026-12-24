import { createStore } from "@handijitcom/data/sqlite";
import type { CashSession } from "@handijitcom/domain-treasury";
import { accommodationError } from "@handijitcom/engine-accommodation";

import { roomTitle } from "./modules/rooms";
import { ACCOMMODATION_TABLE } from "./schema";
import type { AccommodationWorld } from "./world";

/** A room of a booking that keeps a day from being closed. */
type OpenRoom = {
  readonly id: string;
  readonly booking: string;
  readonly code: string;
  readonly name: string;
  readonly room: string;
  readonly arrivalOn: string;
  readonly departureOn: string;
};
type Till = Pick<
  CashSession,
  "closingDate" | "counted" | "difference" | "expected" | "id" | "openingDate"
>;
type Amounts = { readonly name: string; readonly amount: number };
/** What a day came to, as the reports say it. */
type DayFigures = {
  readonly rooms: number;
  readonly sold: number;
  /** In hundredths of a percent. */
  readonly occupancy: number;
  /** The price of a room sold that night, on average. */
  readonly average: number;
  /** What was served that day, whenever it is paid. */
  readonly income: readonly Amounts[];
  readonly incomeTotal: number;
  /** The money that moved on the day itself. */
  readonly money: readonly (Amounts & { readonly method: string })[];
  readonly moneyTotal: number;
  readonly tills: readonly Till[];
};
type DayState = {
  readonly day: string;
  /** Booked for that night or before, and never came. */
  readonly arrivals: readonly OpenRoom[];
  /** Should have left by then, and are in. */
  readonly departures: readonly OpenRoom[];
  readonly pendingNotices: number;
  /** Rooms with a night of that day or before on no account yet. */
  readonly unposted: number;
  /** The till opened by then and not counted since. */
  readonly openTill: string | null;
  readonly figures: DayFigures;
};
type ClosedDay = {
  readonly id: string;
  readonly day: string;
  readonly closedAt: string;
  readonly closedBy: string | null;
  readonly pendingNotices: number;
};

type Closing = {
  readonly stateOf: (day: string) => DayState;
  readonly figuresOf: (day: string) => DayFigures;
  readonly close: (day: string, keeper: string | null) => string;
  readonly need: (id: string) => ClosedDay;
  readonly list: (page: {
    readonly offset: number;
    readonly limit: number;
    readonly search: string;
  }) => { readonly rows: readonly ClosedDay[]; readonly total: number };
  /** Whether the house has a day to close, and how many. */
  readonly waiting: () => {
    readonly day: string;
    readonly days: number;
  } | null;
  /** Forgets the days closed over a house that has nothing left of them. */
  readonly forget: () => void;
};

/** A closed day by any part of its date, as the screens write it. */
const WRITTEN_AS = "instr(strftime('%d.%m.%Y', d.business_date), ?) > 0";

/** Günü kapat: what a day still asks for, and the day closed with its report. */
const createClosing = (world: AccommodationWorld): Closing => {
  const { clock, data, days, ops, outputs } = world;
  const store = createStore(data, ACCOMMODATION_TABLE.business_day);
  const count = (sql: string, day: string): number =>
    (data.db.prepare(sql).get(day) as { n: number }).n;
  const roomsWhere = (condition: string, day: string): OpenRoom[] =>
    data.db
      .prepare(
        `SELECT r.id AS id, r.booking_id AS booking, b.code AS code, b.contact_name AS name,
           COALESCE(${roomTitle("m")}, y.name) AS room, r.arrival_on AS arrivalOn, r.departure_on AS departureOn
         FROM accommodation_booking_room r JOIN accommodation_booking b ON b.id = r.booking_id
         JOIN accommodation_room_type y ON y.id = r.room_type_id
         LEFT JOIN accommodation_room m ON m.id = r.room_id
         WHERE r.deleted_at IS NULL AND r.status IN ('active','in_house') AND ${condition}
         ORDER BY r.arrival_on, b.code`
      )
      .all(day) as OpenRoom[];

  /** A report's rows on one day: the figures are the reports' own. */
  const rowsOf = (
    id: string,
    day: string,
    filters: Readonly<Record<string, unknown>> = {}
  ): readonly Readonly<Record<string, unknown>>[] =>
    (
      (ops["dashboard.report.page"] as (input: unknown) => unknown)({
        id,
        request: {
          filters: { period: { from: day, to: day }, ...filters },
          limit: 500,
        },
      }) as { value: { rows: { values: Readonly<Record<string, unknown>> }[] } }
    ).value.rows.map(({ values }) => values);
  const total = (rows: readonly Amounts[]): number =>
    rows.reduce((sum, { amount }) => sum + amount, 0);
  const figuresOf = (day: string): DayFigures => {
    const [night = {}] = rowsOf("occupancy", day, { by: "day" });
    const income = rowsOf("income", day, { by: "kind" }).map((row) => ({
      name: row["name"] as string,
      amount: row["total"] as number,
    }));
    const money = rowsOf("collections", day).map((row) => ({
      name: row["kind"] as string,
      method: row["method"] as string,
      amount: row["net"] as number,
    }));
    const figure = (key: string): number => (night[key] ?? 0) as number;
    return {
      rooms: figure("rooms"),
      sold: figure("sold"),
      occupancy: figure("occupancy"),
      average: figure("average"),
      income,
      incomeTotal: total(income),
      money,
      moneyTotal: total(money),
      tills: data.db
        .prepare(
          `SELECT id, opening_date AS openingDate, closing_date AS closingDate, expected, counted, difference
           FROM treasury_session WHERE deleted_at IS NULL AND status = 'closed'
             AND opening_date <= ?1 AND closing_date >= ?1 ORDER BY closed_at, id`
        )
        .all(day) as Till[],
    };
  };
  const stateOf: Closing["stateOf"] = (day) => ({
    day,
    arrivals: roomsWhere("r.status = 'active' AND r.arrival_on <= ?", day),
    departures: roomsWhere(
      "r.status = 'in_house' AND r.departure_on <= ?",
      day
    ),
    pendingNotices: count(
      `SELECT COUNT(*) AS n FROM accommodation_guest_notice n
       JOIN accommodation_stay_guest g ON g.id = n.stay_guest_id AND g.deleted_at IS NULL
       WHERE n.deleted_at IS NULL AND n.status = 'pending' AND n.due_on <= ?`,
      day
    ),
    unposted: count(
      `SELECT COUNT(*) AS n FROM accommodation_booking_room WHERE deleted_at IS NULL
       AND status IN ('active','in_house') AND status = 'in_house' AND arrival_on <= ?1
       AND COALESCE(posted_until, arrival_on) <= ?1 AND COALESCE(posted_until, arrival_on) < departure_on`,
      day
    ),
    openTill: (
      data.db
        .prepare(
          `SELECT MIN(opening_date) AS day FROM treasury_session
             WHERE deleted_at IS NULL AND status = 'open' AND opening_date <= ?`
        )
        .get(day) as { day: string | null }
    ).day,
    figures: figuresOf(day),
  });

  const CLOSED = `SELECT d.id AS id, d.business_date AS day, d.closed_at AS closedAt,
      e.name AS closedBy, d.pending_notices AS pendingNotices
    FROM accommodation_business_day d LEFT JOIN employee_staff e ON e.id = d.closed_by_id
    WHERE d.deleted_at IS NULL`;
  const refuse = (message: string, reason: string): never => {
    throw accommodationError("BLOCKED", message, undefined, { reason });
  };
  return {
    stateOf,
    figuresOf,
    close: (day, keeper) => {
      if (days.next() !== day)
        throw accommodationError(
          "CONFLICT",
          "Bu gün kapatılmış ya da sırası değil; sayfayı yenileyin."
        );
      const state = stateOf(day);
      if (state.arrivals.length > 0)
        refuse(
          "Gelmeyen misafir var; girişini yapın, tarihini değiştirin ya da gelmedi deyin.",
          "arrivals"
        );
      if (state.departures.length > 0)
        refuse(
          "Çıkış günü geçen misafir var; çıkışını yapın ya da uzatın.",
          "departures"
        );
      if (state.unposted > 0)
        refuse(
          "Oda ücretleri hesaplara yazılmamış; sayfayı yenileyin.",
          "nights"
        );
      if (state.openTill !== null)
        refuse("Kasa sayılmadı; önce Gün sonu yapıp farkı görün.", "till");
      const id = store.insert({
        business_date: day,
        closed_at: new Date(clock.now()).toISOString(),
        closed_by_id: keeper,
        pending_notices: state.pendingNotices,
      })["id"] as string;
      days.close(day);
      // Kept as it stood: what is printed later is this one.
      outputs.render({ output: "audit-report", record: id });
      return id;
    },
    need: (id) => {
      const row = data.db.prepare(`${CLOSED} AND d.id = ?`).get(id) as
        ClosedDay | undefined;
      if (row === undefined)
        throw accommodationError("NOT_FOUND", "Kapanan gün bulunamadı.");
      return row;
    },
    list: ({ offset, limit, search }) => ({
      rows: data.db
        .prepare(
          `${CLOSED} AND ${WRITTEN_AS} ORDER BY d.business_date DESC LIMIT ? OFFSET ?`
        )
        .all(search, limit, offset) as ClosedDay[],
      total: (
        data.db
          .prepare(
            `SELECT COUNT(*) AS n FROM accommodation_business_day d
             WHERE d.deleted_at IS NULL AND ${WRITTEN_AS}`
          )
          .get(search) as { n: number }
      ).n,
    }),
    waiting: () => {
      const day = days.next();
      if (day === null) return null;
      // A house with nothing in it yet has no day to close.
      const isUsed =
        days.closedThrough() !== null ||
        count(
          `SELECT EXISTS (SELECT 1 FROM accommodation_booking_room
             WHERE deleted_at IS NULL AND arrival_on <= ? AND status <> 'cancelled') AS n`,
          day
        ) === 1;
      return isUsed ? { day, days: days.waiting() } : null;
    },
    forget: () => {
      for (const { id, version } of store.list({}) as {
        id: string;
        version: number;
      }[])
        store.remove(id, version);
    },
  };
};

export type { ClosedDay, Closing, DayFigures, DayState, OpenRoom };
export { createClosing };
