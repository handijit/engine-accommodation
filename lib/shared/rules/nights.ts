import { addDays } from "@handijitcom/date";

/** A stay's days: the night of the arrival is in it, the departure's is not. */
type StayDays = { readonly arrivalOn: string; readonly departureOn: string };

/** The longest stay booked at once; a longer one is extended. */
const MAX_NIGHTS = 365;

const DAY_MS = 86_400_000;

/** The nights between two days; below zero when they are the wrong way round. */
const nightCount = ({ arrivalOn, departureOn }: StayDays): number =>
  Math.round((Date.parse(departureOn) - Date.parse(arrivalOn)) / DAY_MS);

/** The nights of a stay, each by its day. */
const nightsOf = (stay: StayDays): string[] =>
  Array.from({ length: Math.max(0, nightCount(stay)) }, (_, index) =>
    addDays(stay.arrivalOn, index)
  );

/** The day of the week a night begins on: 0 is Sunday. */
const weekdayOf = (day: string): number =>
  new Date(`${day}T00:00:00Z`).getUTCDay();

export type { StayDays };
export { MAX_NIGHTS, nightCount, nightsOf, weekdayOf };
