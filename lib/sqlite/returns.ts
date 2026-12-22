import { createStore } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import {
  accommodationError,
  roomConflicts,
  soldOutNights,
} from "@handijitcom/engine-accommodation";
import { EngineError } from "@handijitcom/engine-kit";

import type { BookingRoomRow, Bookings } from "./bookings";
import type { Folios } from "./folios";
import type { Invoicing } from "./invoicing";
import { refuseTaken } from "./modules/rooms";
import { ACCOMMODATION_TABLE } from "./schema";
import type { AccommodationWorld } from "./world";

/** A check-out that can be taken back, and what goes back with it. */
type Return = {
  readonly row: BookingRoomRow;
  readonly stay: { readonly id: string; readonly version: number };
  /** The accounts it closed. */
  readonly folios: readonly string[];
  /** The type was sold out meanwhile. */
  readonly isOversold: boolean;
};
type Returns = {
  /** What taking back a room's check-out does; refused when it cannot be. */
  readonly need: (bookingRoom: string) => Return;
  /** Whether the room's page offers it: only what would not be refused. */
  readonly isOpen: (row: BookingRoomRow) => boolean;
};

/** A guest who left by mistake, or came back for the night. */
const createReturns = (
  { clock, data, house }: AccommodationWorld,
  bookings: Bookings,
  {
    folios,
    invoicing,
  }: { readonly folios: Folios; readonly invoicing: Invoicing }
): Returns => {
  const stays = createStore(data, ACCOMMODATION_TABLE.stay);

  const need: Returns["need"] = (bookingRoom) => {
    const row = bookings.needRoom(bookingRoom);
    const today = clock.today();
    const [stay] = stays.list({
      where: "booking_room_id = ? AND left_on IS NOT NULL",
      params: [bookingRoom],
      orderBy: "checked_out_at DESC, id DESC",
      limit: 1,
    });
    if (
      row.status !== "checked_out" ||
      stay === undefined ||
      stay["left_on"] !== today
    )
      throw accommodationError(
        "WRONG_STATUS",
        "Yalnız bugün yapılan çıkış geri alınır."
      );
    // The room is theirs again for tonight and for every night they had left.
    const tomorrow = addDays(today, 1);
    const left = {
      arrivalOn: today,
      departureOn: row.departure_on > tomorrow ? row.departure_on : tomorrow,
      except: bookingRoom,
    };
    const plan = house.planOf(left);
    const room = stay["room_id"] as string;
    refuseTaken(roomConflicts(room, left, plan), "bookingRoom");
    const closed = folios
      .ofBooking(row.booking_id)
      .filter(({ kind, status }) => status === "closed" && kind === "guest")
      .map(({ id }) => id);
    closed.forEach(invoicing.refuseIssued);
    const type = plan.rooms.find(({ id }) => id === room)?.typeId as string;
    return {
      row,
      stay: { id: stay["id"] as string, version: stay["version"] as number },
      folios: closed,
      isOversold: soldOutNights(type, left, plan).length > 0,
    };
  };

  return {
    need,
    isOpen: ({ id, status }) => {
      if (status !== "checked_out") return false;
      try {
        need(id);
        return true;
      } catch (error) {
        if (error instanceof EngineError) return false;
        throw error;
      }
    },
  };
};

export type { Returns };
export { createReturns };
