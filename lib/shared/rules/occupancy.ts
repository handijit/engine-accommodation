import { addDays } from "@handijitcom/date";

import type { Hold } from "./contract";
import { nightsOf } from "./nights";
import type { StayDays } from "./nights";

/** A room of the house as the plan sees it. */
type HouseRoom = {
  readonly id: string;
  readonly typeId: string;
  /** Whether it is sold at all; one that is not is in no count. */
  readonly isSellable: boolean;
};

/** What takes a room, or a place of a type while no room is given: a booking's room, a block. */
type Take = StayDays & {
  readonly id: string;
  readonly kind: "booking" | "block";
  readonly roomId: string | null;
  readonly typeId: string;
  /** The guests are in: a room not left on its day is still taken. */
  readonly isIn: boolean;
};

type HousePlan = {
  readonly rooms: readonly HouseRoom[];
  readonly takes: readonly Take[];
  /** What the agencies' contracts still keep of the nights. */
  readonly holds: readonly Hold[];
  readonly today: string;
};

type Asked = StayDays & {
  /** The booking room being changed: it does not stand in its own way. */
  readonly except?: string;
  /** The contract it is sold by: what that keeps is its own. */
  readonly contract?: string | null;
};

/** The day a room is free again; guests who should have left by today have it tonight too. */
const freeFrom = (take: Take, today: string): string =>
  take.isIn && take.departureOn < today ? addDays(today, 1) : take.departureOn;

const meets = (take: Take, asked: Asked, today: string): boolean =>
  take.id !== asked.except &&
  take.arrivalOn < asked.departureOn &&
  freeFrom(take, today) > asked.arrivalOn;

/** What already has a room in some of the nights asked for (engine document section 3.4/1). */
const roomConflicts = (
  roomId: string,
  asked: Asked,
  { takes, today }: HousePlan
): readonly Take[] =>
  takes.filter((take) => take.roomId === roomId && meets(take, asked, today));

/**
 * How many rooms of a type are left on each night (section 3.4/2): those sold and not taken by
 * their number, less the bookings that wait for a room. A booking given a room of another type
 * takes that room's place and leaves its own type's. Below zero the type is sold twice. What the
 * agencies' contracts keep is not left for others (`held`), but never sells a type twice.
 */
const freeByNight = (
  typeId: string,
  asked: Asked,
  { holds, rooms, takes, today }: HousePlan
): readonly {
  readonly on: string;
  readonly free: number;
  readonly held: number;
}[] => {
  const ofType = rooms.filter(
    (room) => room.typeId === typeId && room.isSellable
  );
  const met = takes
    .filter((take) => meets(take, asked, today))
    .map((take) => ({ ...take, until: freeFrom(take, today) }));
  // Read once, not once a night: a season has thousands of them.
  const keptOn = new Map<string, number>();
  for (const hold of holds)
    if (hold.typeId === typeId && hold.contractId !== asked.contract)
      keptOn.set(hold.on, (keptOn.get(hold.on) ?? 0) + hold.rooms);
  return nightsOf(asked).map((on) => {
    const now = met.filter((take) => take.arrivalOn <= on && take.until > on);
    const taken = new Set(now.map(({ roomId }) => roomId));
    const left =
      ofType.filter(({ id }) => !taken.has(id)).length -
      now.filter((take) => take.roomId === null && take.typeId === typeId)
        .length;
    const held = Math.min(keptOn.get(on) ?? 0, Math.max(0, left));
    return { on, free: left - held, held };
  });
};

/** The nights on which no room of the type is left. */
const soldOutNights = (
  typeId: string,
  asked: Asked,
  plan: HousePlan
): readonly string[] =>
  freeByNight(typeId, asked, plan)
    .filter(({ free }) => free <= 0)
    .map(({ on }) => on);

/**
 * The rooms of a type that are free on every night asked for, the best first: the one left closest
 * before the arrival, so the long gaps stay whole; then in the house's order.
 */
const freeRooms = (
  typeId: string,
  asked: Asked,
  plan: HousePlan
): readonly string[] => {
  const leftBefore = (roomId: string): string =>
    plan.takes
      .filter(
        (take) =>
          take.roomId === roomId &&
          take.id !== asked.except &&
          take.arrivalOn < asked.arrivalOn
      )
      .reduce(
        (last, take) => (take.departureOn > last ? take.departureOn : last),
        ""
      );
  return plan.rooms
    .filter(
      (room) =>
        room.typeId === typeId &&
        room.isSellable &&
        roomConflicts(room.id, asked, plan).length === 0
    )
    .map(({ id }) => ({ id, left: leftBefore(id) }))
    .sort((one, other) =>
      one.left === other.left ? 0 : one.left > other.left ? -1 : 1
    )
    .map(({ id }) => id);
};

/** A booking's room that waits for its number. */
type Waiting = StayDays & { readonly id: string; readonly typeId: string };

/**
 * A room for each booking that waits for one, the longest stay first; one that finds no room free
 * for all its nights is left out. Nobody is put in a room for part of the stay.
 */
const assignRooms = (
  waiting: readonly Waiting[],
  plan: HousePlan
): readonly { readonly id: string; readonly roomId: string }[] => {
  const ordered = [...waiting].sort(
    (one, other) => nightsOf(other).length - nightsOf(one).length
  );
  let takes = plan.takes;
  return ordered.flatMap((one) => {
    const [roomId] = freeRooms(
      one.typeId,
      {
        arrivalOn: one.arrivalOn,
        departureOn: one.departureOn,
        except: one.id,
      },
      { ...plan, takes }
    );
    if (roomId === undefined) return [];
    takes = [
      ...takes.filter(({ id }) => id !== one.id),
      { ...one, kind: "booking", roomId, isIn: false },
    ];
    return [{ id: one.id, roomId }];
  });
};

export type { Asked, HousePlan, HouseRoom, Take, Waiting };
export { assignRooms, freeByNight, freeRooms, roomConflicts, soldOutNights };
