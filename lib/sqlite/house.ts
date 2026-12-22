import type { DataContext } from "@handijitcom/data/sqlite";
import type {
  HousePlan,
  HouseRoom,
  StayDays,
  Take,
} from "@handijitcom/engine-accommodation";
import type { CompanyClock } from "@handijitcom/engine-kit/sqlite";

import { holdsOf } from "./allotment";

/** The rooms and what takes them, as the pure rules (`shared/rules/occupancy`) read them. */
type House = {
  /** Every room, and all that may meet some days. */
  readonly planOf: (days: StayDays) => HousePlan;
};

/**
 * The rooms of the bookings still to come or in the house. A guest who came late, or who changed
 * rooms, has the room from that night on.
 */
const BOOKED = `SELECT r.id AS id, 'booking' AS kind, r.room_id AS roomId, r.room_type_id AS typeId,
    MAX(r.arrival_on, COALESCE(s.night_from, r.arrival_on)) AS arrivalOn,
    r.departure_on AS departureOn, r.status = 'in_house' AS isIn
  FROM accommodation_booking_room r INDEXED BY accommodation_booking_room_live_idx
  LEFT JOIN accommodation_stay s
    ON s.booking_room_id = r.id AND s.left_on IS NULL AND s.deleted_at IS NULL
  WHERE r.deleted_at IS NULL AND r.status IN ('active','in_house') AND r.arrival_on < ?1
    AND (r.departure_on > ?2 OR r.status = 'in_house')`;
const BLOCKED = `SELECT b.id AS id, 'block' AS kind, b.room_id AS roomId, m.room_type_id AS typeId,
    b.starts_on AS arrivalOn, b.ends_on AS departureOn, 0 AS isIn
  FROM accommodation_room_block b JOIN accommodation_room m ON m.id = b.room_id
  WHERE b.deleted_at IS NULL AND b.starts_on < ?1 AND b.ends_on > ?2`;

type TakeRow = Omit<Take, "isIn"> & { readonly isIn: number };

const createHouse = (
  { db }: Pick<DataContext, "db">,
  clock: Pick<CompanyClock, "today">
): House => ({
  planOf: ({ arrivalOn, departureOn }) => ({
    today: clock.today(),
    holds: holdsOf(db, { arrivalOn, departureOn }, clock.today()),
    rooms: (
      db
        .prepare(
          `SELECT id, room_type_id AS typeId, sellable AS isSellable FROM accommodation_room
           WHERE deleted_at IS NULL ORDER BY code_key`
        )
        .all() as (Omit<HouseRoom, "isSellable"> & { isSellable: number })[]
    ).map((room) => ({ ...room, isSellable: room.isSellable === 1 })),
    takes: [BOOKED, BLOCKED].flatMap((sql) =>
      (db.prepare(sql).all(departureOn, arrivalOn) as TakeRow[]).map(
        (take) => ({
          ...take,
          isIn: take.isIn === 1,
        })
      )
    ),
  }),
});

export type { House };
export { createHouse };
