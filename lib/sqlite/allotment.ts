import type { DataContext } from "@handijitcom/data/sqlite";
import type { Hold, StayDays } from "@handijitcom/engine-accommodation";

type Db = DataContext["db"];
/** A room sold by a contract. */
type SoldRoom = {
  readonly id: string;
  readonly contractId: string;
  readonly typeId: string;
  readonly arrivalOn: string;
  readonly departureOn: string;
};

/**
 * The day a room's sold nights end: of a guest who left before their time, the first night that is
 * not on the account. A night charged though nobody slept it stays sold.
 */
const SOLD_UNTIL = `CASE r.status WHEN 'checked_out' THEN COALESCE(r.posted_until, r.departure_on)
  ELSE r.departure_on END`;
const ROOM = `r.id AS id, b.contract_id AS contractId, r.room_type_id AS typeId,
  r.arrival_on AS arrivalOn, ${SOLD_UNTIL} AS departureOn`;
/** What the contracts have sold of the nights still to come. */
const COMING = `SELECT ${ROOM} FROM accommodation_booking_room r INDEXED BY accommodation_booking_room_live_idx
  JOIN accommodation_booking b ON b.id = r.booking_id
  WHERE r.deleted_at IS NULL AND r.status IN ('active','in_house') AND r.arrival_on < ?1
    AND r.departure_on > ?2 AND b.contract_id IS NOT NULL`;
/** What one contract sold of any nights, those behind too. */
const EVER = `SELECT ${ROOM} FROM accommodation_booking b JOIN accommodation_booking_room r ON r.booking_id = b.id
  WHERE b.contract_id = ?3 AND b.deleted_at IS NULL AND b.arrival_on < ?1 AND b.departure_on > ?2
    AND r.deleted_at IS NULL AND r.status IN ('active','in_house','checked_out')`;
/**
 * The rooms the contracts in force keep: those of a night whose release day has not come. By the
 * nights first, whichever were asked for before: a prepared statement keeps the plan of its first.
 */
const KEPT = `SELECT a.contract_id AS contractId, a.room_type_id AS typeId, a.day AS "on", a.rooms AS rooms
  FROM accommodation_allotment a INDEXED BY accommodation_allotment_day_idx
  CROSS JOIN accommodation_agency_contract c ON c.id = a.contract_id
  WHERE a.deleted_at IS NULL AND a.rooms > 0 AND a.day < ?1 AND a.day >= ?2
    AND a.day > date(?3, '+' || c.release_days || ' days')
    AND c.deleted_at IS NULL AND c.status = 'active' AND a.day BETWEEN c.starts_on AND c.ends_on`;

/** How many of the rooms a contract has on a night, of a type. */
const countOn = (
  sold: readonly SoldRoom[],
  { contractId, on, typeId }: Omit<Hold, "rooms">
): number =>
  sold.filter(
    (room) =>
      room.contractId === contractId &&
      room.typeId === typeId &&
      room.arrivalOn <= on &&
      room.departureOn > on
  ).length;

/** What the agencies have not sold yet of the rooms kept for them. */
const holdsOf = (
  db: Db,
  { arrivalOn, departureOn }: StayDays,
  today: string
): readonly Hold[] => {
  const kept = db.prepare(KEPT).all(departureOn, arrivalOn, today) as Hold[];
  if (kept.length === 0) return [];
  const sold = db.prepare(COMING).all(departureOn, arrivalOn) as SoldRoom[];
  return kept
    .map((hold) => ({ ...hold, rooms: hold.rooms - countOn(sold, hold) }))
    .filter(({ rooms }) => rooms > 0);
};

/** What a contract still has of a type on its allotted nights; a night sold freely is not in it. */
const allotmentLeft = (
  db: Db,
  {
    contract,
    roomType,
  }: { readonly contract: string; readonly roomType: string },
  { arrivalOn, departureOn }: StayDays,
  except?: string
): readonly { readonly on: string; readonly left: number }[] => {
  const given = db
    .prepare(
      `SELECT day AS "on", rooms FROM accommodation_allotment WHERE contract_id = ? AND room_type_id = ?
         AND day >= ? AND day < ? AND deleted_at IS NULL ORDER BY day`
    )
    .all(contract, roomType, arrivalOn, departureOn) as {
    on: string;
    rooms: number;
  }[];
  if (given.length === 0) return [];
  const sold = (
    db.prepare(EVER).all(departureOn, arrivalOn, contract) as SoldRoom[]
  ).filter(({ id }) => id !== except);
  return given.map(({ on, rooms }) => ({
    on,
    left: rooms - countOn(sold, { contractId: contract, on, typeId: roomType }),
  }));
};

export { allotmentLeft, countOn, EVER, holdsOf, SOLD_UNTIL };
export type { SoldRoom };
