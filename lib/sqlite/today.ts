import { addDays } from "@handijitcom/date";
import {
  ACCOMMODATION_RECORD_TYPES,
  freeByNight,
  ROOM_STATES,
} from "@handijitcom/engine-accommodation";

import type { Closing } from "./closing";
import type { Housekeeping } from "./housekeeping";
import { roomTitle } from "./modules/rooms";
import { FOLIO_LEFT } from "./folios";
import { shownDay } from "./money";
import type { AccommodationWorld } from "./world";

/** Something that waits on Bugün: a line with the booking it opens, or the account. */
type TodayItem = {
  readonly group:
    | "close-day"
    | "reminder"
    | "guest-reminder"
    | "expired"
    | "late-arrival"
    | "overstay"
    | "owing"
    | "refund"
    | "overdue"
    | "overbooked"
    | "not-ready"
    | "unassigned";
  readonly id: string;
  readonly record: string;
  readonly title: string;
  readonly text: string;
  readonly tone: "danger" | "warning";
  /** A reminder's own version: it is ticked off where it stands. */
  readonly version?: number;
  /** The money it is about, kuruş. */
  readonly amount?: number;
};
/** Bugün's figures, each the count of the list it opens. */
type TodayFigures = {
  readonly arrivals: number;
  readonly inHouse: number;
  readonly departures: number;
  readonly notices: number;
  /** The rooms left tonight; below zero where a type is sold twice. */
  readonly freeTonight: number;
};

/** The most lines of one kind; the lists hold the rest, and `waiting` counts them all. */
const MOST = 50;

type Line = {
  readonly id: string;
  readonly record: string;
  readonly name: string;
  readonly code: string;
  readonly what: string;
} & Counted;
/** A row with how many there are of its kind, past the ones that are read. */
type Counted = { readonly many: number };
const MANY = "COUNT(*) OVER () AS many";

/** Bugün as its page reads it: who comes, who is in, who leaves, and what waits. */
const readToday = (
  { clock, data: { db }, house, wallNow }: AccommodationWorld,
  keeping: Pick<Housekeeping, "isOn">,
  closing: Pick<Closing, "waiting">
): {
  readonly day: string;
  readonly figures: TodayFigures;
  readonly items: readonly TodayItem[];
  /** How many wait in all: `items` may hold fewer. */
  readonly waiting: number;
} => {
  const today = clock.today();
  let waiting = 0;
  const counted = <Found extends Counted>(
    found: readonly Found[]
  ): readonly Found[] => {
    waiting += found[0]?.many ?? 0;
    return found;
  };
  const count = (sql: string, ...params: string[]): number =>
    (db.prepare(sql).get(...params) as { n: number }).n;
  // Only those to come and in the house are asked for: said again, or their index is not read.
  const rows = (condition: string, ...params: string[]): number =>
    count(
      `SELECT COUNT(*) AS n FROM accommodation_booking_room
       WHERE deleted_at IS NULL AND status IN ('active','in_house') AND ${condition}`,
      ...params
    );
  const lines = (
    what: string,
    condition: string,
    ...params: string[]
  ): Line[] =>
    db
      .prepare(
        `SELECT r.id AS id, r.booking_id AS record, b.contact_name AS name, b.code AS code, ${what} AS what, ${MANY}
         FROM accommodation_booking_room r JOIN accommodation_booking b ON b.id = r.booking_id
         JOIN accommodation_room_type y ON y.id = r.room_type_id
         LEFT JOIN accommodation_room m ON m.id = r.room_id
         WHERE r.deleted_at IS NULL AND r.status IN ('active','in_house') AND ${condition}
         ORDER BY r.arrival_on, r.id LIMIT ${String(MOST)}`
      )
      .all(...params) as Line[];
  const items = (
    group: TodayItem["group"],
    tone: TodayItem["tone"],
    found: readonly Line[],
    text: (what: string) => string
  ): TodayItem[] =>
    counted(found).map(({ id, record, name, code, what }) => ({
      group,
      id: `${group}:${id}`,
      record,
      title: `${name} · ${code}`,
      text: text(what),
      tone,
    }));

  /** Accounts that ask for something: money to take, to give back, or past its day. */
  const accounts = (
    group: "owing" | "refund" | "overdue",
    condition: string,
    text: (due: string) => string,
    ...params: string[]
  ): TodayItem[] =>
    counted(
      db
        .prepare(
          `SELECT t.id AS id, t.code AS code, t.title AS name, t.due_on AS due, ${FOLIO_LEFT} AS "left", ${MANY}
           FROM accommodation_folio t WHERE t.deleted_at IS NULL AND ${condition}
           ORDER BY t.opened_on, t.id LIMIT ${String(MOST)}`
        )
        .all(...params) as {
        id: string;
        code: string;
        name: string;
        due: string | null;
        left: number;
        many: number;
      }[]
    ).map(({ id, code, name, due, left }) => ({
      group,
      id: `${group}:${id}`,
      record: id,
      title: `${name} · ${code}`,
      text: text(due ?? ""),
      amount: Math.abs(left),
      tone: group === "overdue" ? "danger" : "warning",
    }));
  /** The rooms of an open account's booking: whether one is in that state. */
  const hasRoom = (state: string): string =>
    `EXISTS (SELECT 1 FROM accommodation_booking_room r WHERE r.booking_id = t.booking_id
      AND r.deleted_at IS NULL AND ${state})`;

  const tonight = { arrivalOn: today, departureOn: addDays(today, 1) };
  const plan = house.planOf(tonight);
  const types = new Set(plan.rooms.map(({ typeId }) => typeId));
  const expired = db
    .prepare(
      `SELECT id, id AS record, contact_name AS name, code, option_until AS what, ${MANY}
       FROM accommodation_booking WHERE deleted_at IS NULL AND status = 'option' AND option_until < ?
       ORDER BY option_until LIMIT ${String(MOST)}`
    )
    .all(wallNow()) as Line[];
  const toClose = closing.waiting();
  /** What was put off to today or before, with the booking or the guest it is about. */
  const reminders = counted(
    db
      .prepare(
        `SELECT k.id AS id, k.version AS version, k.title AS what, k.due_date AS due,
           b.id AS booking, a.id AS guest, COALESCE(b.contact_name || ' · ' || b.code, c.name) AS title, ${MANY}
         FROM reminder_task k
         LEFT JOIN accommodation_booking b ON k.target_type = '${ACCOMMODATION_RECORD_TYPES.booking}'
           AND b.id = k.target_id AND b.deleted_at IS NULL
         LEFT JOIN party_account a ON k.target_type = 'party.account'
           AND a.id = k.target_id AND a.deleted_at IS NULL
         LEFT JOIN party_contact c ON c.id = a.contact_id
         WHERE k.deleted_at IS NULL AND k.status = 'open' AND k.due_date <= ?
           AND COALESCE(b.id, a.id) IS NOT NULL
         ORDER BY k.due_date, k.created_at, k.id LIMIT ${String(MOST)}`
      )
      .all(today) as {
      id: string;
      version: number;
      what: string;
      due: string;
      booking: string | null;
      guest: string | null;
      title: string;
      many: number;
    }[]
  ).map(({ id, version, what, due, booking, guest, title }): TodayItem => ({
    group: booking === null ? "guest-reminder" : "reminder",
    id,
    version,
    record: booking ?? (guest as string),
    title,
    text: due < today ? `${what} (${shownDay(due)})` : what,
    tone: due < today ? "danger" : "warning",
  }));
  const all: readonly TodayItem[] = [
    ...(toClose === null
      ? []
      : [
          {
            group: "close-day" as const,
            id: "close-day",
            record: toClose.day,
            title: "Günü kapat",
            text:
              toClose.days === 1
                ? `${shownDay(toClose.day)} günü kapatılmadı.`
                : `${shownDay(toClose.day)} gününden beri ${String(toClose.days)} gün kapatılmadı.`,
            tone:
              toClose.days === 1 ? ("warning" as const) : ("danger" as const),
          },
        ]),
    ...reminders,
    ...items(
      "overstay",
      "danger",
      lines(
        roomTitle("m"),
        "r.status = 'in_house' AND r.departure_on < ?",
        today
      ),
      (room) => `Oda ${room}: çıkış günü geçti; çıkışını yapın ya da uzatın.`
    ),
    ...items(
      "late-arrival",
      "danger",
      lines("r.arrival_on", "r.status = 'active' AND r.arrival_on < ?", today),
      (on) => `${shownDay(on)} günü gelecekti; giriş yapılmadı.`
    ),
    ...items("expired", "danger", expired, (until) => {
      const [on = "", time = ""] = until.split("T");
      return `Opsiyonu ${shownDay(on)} ${time}'de doldu; kesinleştirin ya da iptal edin.`;
    }),
    ...accounts(
      "overdue",
      `t.status = 'closed' AND t.due_on < ?1 AND ${FOLIO_LEFT} > 0`,
      (due) => `Ödeme tarihi ${shownDay(due)} idi.`,
      today
    ),
    ...accounts(
      "owing",
      `t.status = 'open' AND t.kind = 'guest' AND t.charged > t.paid AND (${hasRoom("r.status = 'in_house' AND r.departure_on <= ?1")}
          OR NOT ${hasRoom("r.status IN ('active','in_house')")})`,
      () => "Çıkıyor ya da çıktı; tahsil edilecek.",
      today
    ),
    ...accounts(
      "refund",
      `t.status = 'open' AND t.paid > t.charged AND NOT ${hasRoom("r.status IN ('active','in_house')")}`,
      () => "Fazla ödemesi var; iade edilecek."
    ),
    ...items(
      "overbooked",
      "danger",
      lines(
        "y.name",
        "r.status = 'active' AND r.overbook_reason <> '' AND r.room_id IS NULL"
      ),
      (type) => `${type}: fazla satış, odası yok.`
    ),
    ...items(
      "unassigned",
      "warning",
      lines(
        "y.name",
        "r.status = 'active' AND r.room_id IS NULL AND r.overbook_reason = '' AND r.arrival_on BETWEEN ?1 AND date(?1, '+1 day')",
        today
      ),
      (type) => `${type}: oda atanmadı.`
    ),
    // Who comes today to a room that is not ready for them.
    ...(keeping.isOn()
      ? items(
          "not-ready",
          "warning",
          lines(
            `${roomTitle("m")} || '|' || (SELECT h.status FROM accommodation_hk_status h WHERE h.room_id = r.room_id AND h.deleted_at IS NULL)`,
            `r.status = 'active' AND r.arrival_on <= ?1 AND r.departure_on > ?1 AND EXISTS (
                SELECT 1 FROM accommodation_hk_status h WHERE h.room_id = r.room_id
                  AND h.status <> 'clean' AND h.deleted_at IS NULL)`,
            today
          ),
          (what) => {
            const [room, state] = what.split("|");
            const label = ROOM_STATES.find(({ value }) => value === state);
            return `Oda ${String(room)}: ${String(label?.label).toLocaleLowerCase("tr-TR")}; misafiri bugün geliyor.`;
          }
        )
      : []),
  ];
  return {
    day: today,
    figures: {
      arrivals: rows("status = 'active' AND arrival_on <= ?", today),
      inHouse: rows("status = 'in_house'"),
      departures: rows("status = 'in_house' AND departure_on <= ?", today),
      notices: count(
        `SELECT COUNT(*) AS n FROM accommodation_guest_notice n
         JOIN accommodation_stay_guest g ON g.id = n.stay_guest_id AND g.deleted_at IS NULL
         WHERE n.deleted_at IS NULL AND n.status = 'pending'`
      ),
      freeTonight: [...types]
        .flatMap((type) => freeByNight(type, tonight, plan))
        .reduce((sum, { free }) => sum + free, 0),
    },
    items: all,
    waiting: waiting + (toClose === null ? 0 : 1),
  };
};

export type { TodayFigures, TodayItem };
export { readToday };
