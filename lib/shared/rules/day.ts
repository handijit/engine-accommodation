import { addDays } from "@handijitcom/date";

import type { StayDays } from "./nights";

/** Whose nights and services a day closes: only a hotel closes its days (section 1.1). */
const isDayClosed = (businessType: string): boolean => businessType === "hotel";

/** Until this hour a guest at the desk comes, unless told otherwise, for the night before. */
const NIGHT_ENDS = "06:00";

type Night = "previous" | "tonight";
/** What a guest at the desk may be given: which night first, and the days that makes. */
type NightChoice = StayDays & { readonly night: Night };

/**
 * The nights a guest may enter for. The night before is offered while its day takes entries: a
 * booking that waits since then keeps its days; one for today gets the night before added, and
 * who walks in after midnight moves back a night, for they buy the same number of nights. Tonight
 * leaves out the nights before, unless they can not be chosen: then the booking stands as it is.
 */
const nightChoices = (
  {
    arrivalOn,
    departureOn,
    isWalkIn,
  }: StayDays & { readonly isWalkIn: boolean },
  {
    today,
    previous,
  }: {
    readonly today: string;
    /** The day before, while it takes entries; null: it does not. */
    readonly previous: string | null;
  }
): readonly NightChoice[] => {
  if (arrivalOn > today) return [];
  const isLate = arrivalOn < today;
  return [
    ...(previous === null || departureOn < today
      ? []
      : [
          {
            night: "previous" as const,
            arrivalOn: isLate ? arrivalOn : previous,
            departureOn:
              isLate || !isWalkIn ? departureOn : addDays(departureOn, -1),
          },
        ]),
    ...(departureOn <= today
      ? []
      : [
          {
            night: "tonight" as const,
            arrivalOn: previous === null ? arrivalOn : today,
            departureOn,
          },
        ]),
  ];
};

/** The night that stands chosen at a time of the day (`HH:MM`); undefined when there is none. */
const usualNight = <T extends NightChoice>(
  choices: readonly T[],
  time: string
): T | undefined =>
  choices.find(({ night }) =>
    time < NIGHT_ENDS ? night === "previous" : night === "tonight"
  ) ?? choices[0];

export type { Night, NightChoice };
export { isDayClosed, nightChoices, usualNight };
