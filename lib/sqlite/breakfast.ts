import { omit } from "@handijitcom/engine-accommodation";

import { roomTitle } from "./modules/rooms";
import type { AccommodationWorld } from "./world";

/** A room at breakfast. */
type BreakfastRow = {
  readonly id: string;
  readonly room: string;
  readonly name: string;
  readonly adults: number;
  readonly children: number;
  readonly board: string;
  /** Expected today and not in yet: counted for tomorrow. */
  readonly isComing: boolean;
};

/**
 * The rooms with breakfast on a morning: who slept the night before with a board that has it.
 * For a morning still to come they are who stays over, and who is expected today.
 */
const breakfastOf = (
  { clock, data }: AccommodationWorld,
  on: string
): readonly BreakfastRow[] =>
  (
    data.db
      .prepare(
        `SELECT r.id AS id, ${roomTitle("m")} AS room, m.code_key AS place, b.contact_name AS name,
           r.adults AS adults, json_array_length(r.child_ages_json) AS children,
           r.board_code AS board, 0 AS isComing
         FROM accommodation_stay s JOIN accommodation_booking_room r ON r.id = s.booking_room_id
         JOIN accommodation_booking b ON b.id = r.booking_id
         JOIN accommodation_room m ON m.id = s.room_id
         WHERE s.deleted_at IS NULL AND r.board_code <> 'RO' AND (
           (?1 <= ?2 AND s.night_from < ?1 AND (s.left_on IS NULL OR s.left_on >= ?1))
           OR (?1 > ?2 AND s.left_on IS NULL AND r.departure_on >= ?1))
         UNION ALL
         SELECT r.id, COALESCE(${roomTitle("m")}, ''), COALESCE(m.code_key, 'zzz'), b.contact_name,
           r.adults, json_array_length(r.child_ages_json), r.board_code, 1
         FROM accommodation_booking_room r JOIN accommodation_booking b ON b.id = r.booking_id
         LEFT JOIN accommodation_room m ON m.id = r.room_id
         WHERE r.deleted_at IS NULL AND r.status = 'active' AND b.status <> 'option'
           AND r.board_code <> 'RO' AND r.arrival_on < ?1 AND r.arrival_on <= ?2
           AND r.departure_on >= ?1 AND ?1 > ?2
         ORDER BY place, name`
      )
      .all(on, clock.today()) as (Omit<BreakfastRow, "isComing"> & {
      isComing: number;
      place: string;
    })[]
  ).map((row) => ({ ...omit(row, "place"), isComing: row.isComing === 1 }));

export type { BreakfastRow };
export { breakfastOf };
