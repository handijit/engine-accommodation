import type { RoomState, RoomTask } from "@handijitcom/engine-accommodation";

/** A room of `housekeeping.board`. */
type BoardRoom = {
  readonly id: string;
  readonly title: string;
  readonly floor: string;
  readonly type_name: string;
  readonly state: RoomState;
  readonly guest: string | null;
  readonly departure_on: string | null;
  readonly arrival: string | null;
  readonly closed_until: string | null;
  readonly task: RoomTask | null;
  readonly note: string | null;
  readonly staff: string | null;
  readonly staff_name: string | null;
};
type LostItem = {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly description: string;
  readonly where: string;
  readonly found_on: string;
  readonly found_by: string | null;
  readonly state: string;
  readonly returned_to: string | null;
  readonly closed_on: string | null;
};
type Keeper = { readonly id: string; readonly name: string };

export type { BoardRoom, Keeper, LostItem };
