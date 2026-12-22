import type { StayDays } from "@handijitcom/engine-accommodation";
import { addDays } from "@handijitcom/date";
import { MAX_NIGHTS } from "@handijitcom/engine-accommodation";

import type { AccommodationWorld } from "./world";

/** One bar of the calendar: a room of a booking, or the nights a room is not sold. */
type CalendarItem = {
  readonly id: string;
  readonly type: "booking" | "block";
  /** The booking it opens; the block itself. */
  readonly record: string;
  /** Null: a booking that waits for a room. */
  readonly room: string | null;
  readonly roomType: string;
  readonly arrivalOn: string;
  readonly departureOn: string;
  /** A booking's state (`BOOKING_STATES`), a block's kind. */
  readonly state: string;
  readonly code: string;
  readonly name: string;
  readonly isOverbooked: boolean;
};

/**
 * Who sleeps where (`$1` is today): each stay in the room it was in, to the day it was left; a
 * guest who should have left has the room tonight too. What is still to come has its booked days.
 */
const SLEEPS = `SELECT COALESCE(s.id, r.id) AS id, r.id AS row_id, r.booking_id AS booking_id,
    COALESCE(s.room_id, r.room_id) AS room_id, r.room_type_id AS room_type_id,
    COALESCE(s.night_from, r.arrival_on) AS from_on,
    CASE WHEN s.id IS NULL THEN r.departure_on
      WHEN s.left_on IS NOT NULL THEN s.left_on
      WHEN r.departure_on < ?1 THEN date(?1, '+1 day')
      ELSE r.departure_on END AS to_on, s.left_on AS left_on,
    r.status AS status, r.nights_json AS nights_json, r.overbook_reason AS overbook_reason,
    s.id IS NOT NULL AS is_slept
  FROM accommodation_booking_room r
  LEFT JOIN accommodation_stay s ON s.booking_room_id = r.id AND s.deleted_at IS NULL
  WHERE r.deleted_at IS NULL AND r.status IN ('active','in_house','checked_out')`;
/**
 * The rows of `SLEEPS` that may reach past a day, told by the indexes before a stay is read: the
 * days booked, who is in the house, and who left later than they were to.
 */
const sleptAfter = (day: string): string =>
  `(r.departure_on > ${day} OR r.status = 'in_house' OR r.id IN (
    SELECT l.booking_room_id FROM accommodation_stay l WHERE l.left_on > ${day} AND l.deleted_at IS NULL))`;

const calendarItems = (
  { clock, data, wallNow }: AccommodationWorld,
  { arrivalOn, departureOn }: StayDays,
  roomType: string | null
): CalendarItem[] => {
  const booked = data.db
    .prepare(
      `SELECT z.id AS id, 'booking' AS type, z.booking_id AS record, z.room_id AS room,
         z.room_type_id AS roomType, z.from_on AS arrivalOn, z.to_on AS departureOn,
         CASE WHEN z.left_on IS NOT NULL THEN 'checked_out' WHEN z.status <> 'active' THEN z.status
           WHEN b.status = 'option' AND b.option_until < ?5 THEN 'expired'
           WHEN b.status = 'option' THEN 'option' ELSE 'confirmed' END AS state,
         b.code AS code, b.contact_name AS name, z.overbook_reason <> '' AS isOverbooked
       FROM (${SLEEPS} AND r.arrival_on < ?3 AND r.arrival_on >= ?4 AND ${sleptAfter("?2")}) z
       JOIN accommodation_booking b ON b.id = z.booking_id
       WHERE z.from_on < ?3 AND z.to_on > ?2
         AND (?6 IS NULL OR z.room_type_id = ?6
           OR z.room_id IN (SELECT id FROM accommodation_room WHERE room_type_id = ?6))
       ORDER BY z.from_on, z.id`
    )
    .all(
      clock.today(),
      arrivalOn,
      departureOn,
      // No stay is longer than this, a guest who will not leave aside.
      addDays(arrivalOn, -2 * MAX_NIGHTS),
      wallNow(),
      roomType
    ) as (Omit<CalendarItem, "isOverbooked"> & { isOverbooked: number })[];
  const blocked = data.db
    .prepare(
      `SELECT b.id AS id, 'block' AS type, b.id AS record, b.room_id AS room,
         m.room_type_id AS roomType, b.starts_on AS arrivalOn, b.ends_on AS departureOn,
         b.kind AS state, '' AS code, b.reason AS name, 0 AS isOverbooked
       FROM accommodation_room_block b JOIN accommodation_room m ON m.id = b.room_id
       WHERE b.deleted_at IS NULL AND b.starts_on < ?1 AND b.ends_on > ?2
         AND (?3 IS NULL OR m.room_type_id = ?3)
       ORDER BY b.starts_on, b.id`
    )
    .all(departureOn, arrivalOn, roomType) as typeof booked;
  return [...booked, ...blocked].map((item) => ({
    ...item,
    isOverbooked: item.isOverbooked === 1,
  }));
};

export type { CalendarItem };
export { calendarItems, SLEEPS, sleptAfter };
