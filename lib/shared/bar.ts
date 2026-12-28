import { BOOKING_ROOM } from "./records/bookings";

/**
 * The lists of Konaklayanlar the bottom bar and Bugün count, by the company's day: a figure is as many
 * as the list it opens has.
 */
const barLists = (today: string) =>
  ({
    occupied: { record: BOOKING_ROOM, filters: { state: ["in_house"] } },
    /** Who comes today, and who was to come before and did not. */
    arriving: {
      record: BOOKING_ROOM,
      filters: { state: ["active"], arrival: { from: null, to: today } },
    },
    /** Who leaves today, and who should have. */
    leaving: {
      record: BOOKING_ROOM,
      filters: { state: ["in_house"], departure: { from: null, to: today } },
    },
  }) as const;
/** What the bar says: the rooms by their lists, what is owed to the house, and its money. */
type BarFigure =
  keyof ReturnType<typeof barLists> | "bank" | "cash" | "receivable";

export type { BarFigure };
export { barLists };
