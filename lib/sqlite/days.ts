import type { AccessStore } from "@handijitcom/access/sqlite";
import { addDays } from "@handijitcom/date";
import {
  accommodationError,
  isDayClosed,
  nightCount,
} from "@handijitcom/engine-accommodation";

import { shownDay } from "./money";

/** Every package's rows at once: a closed day is closed for all of them. */
const EVERY = "*";

/** The day before today, as the desk may still write on it. */
type PreviousDay = {
  readonly on: string;
  readonly isOpen: boolean;
  /** Why it takes nothing any more, for who might look for it; null: it does, or it is long over. */
  readonly why: string | null;
};
/**
 * The house's days (engine document section 0): every row carries the day and the hour it was
 * written; a day that is over is closed once, and takes no row after that.
 */
type Days = {
  /** Whether the house closes its days. */
  readonly isOn: () => boolean;
  readonly closedThrough: () => string | null;
  readonly isClosed: (day: string) => boolean;
  readonly previous: () => PreviousDay;
  /** The day itself while it is open, otherwise today: where a correction of its rows goes. */
  readonly openOr: (day: string) => string;
  /** The oldest day that is over and not closed; null when there is none. */
  readonly next: () => string | null;
  /** How many days wait to be closed. */
  readonly waiting: () => number;
  readonly close: (day: string) => void;
  /** Runs something that rewrites the past as a whole (the sample), the days open meanwhile. */
  readonly reopened: <T>(run: () => T, isKept: () => boolean) => T;
};

const createDays = ({
  checkOutTime,
  businessType,
  isModuleOn,
  periods,
  time,
  today,
}: {
  readonly businessType: () => string;
  readonly checkOutTime: () => string;
  readonly isModuleOn: () => boolean;
  readonly periods: AccessStore["periods"];
  /** The company's wall time (`HH:MM`). */
  readonly time: () => string;
  readonly today: () => string;
}): Days => {
  const isOn = (): boolean => isModuleOn() && isDayClosed(businessType());
  const closedThrough = (): string | null => periods.lockedThrough(EVERY);
  const isClosed = (day: string): boolean => day <= (closedThrough() ?? "");
  const next = (): string | null => {
    if (!isOn()) return null;
    const yesterday = addDays(today(), -1);
    const through = closedThrough();
    // The first one closed closes all there was before it.
    const day = through === null ? yesterday : addDays(through, 1);
    return day > yesterday ? null : day;
  };
  return {
    isOn,
    closedThrough,
    isClosed,
    previous: () => {
      const on = addDays(today(), -1);
      const isLate = time() >= checkOutTime();
      if (isClosed(on))
        return {
          on,
          isOpen: false,
          why: isLate
            ? null
            : `${shownDay(on)} günü kapatıldı; o güne yazılmaz.`,
        };
      // A house that closes no day has the night before until its guests have to leave.
      return { on, isOpen: isOn() || !isLate, why: null };
    },
    openOr: (day) => (isClosed(day) ? today() : day),
    next,
    waiting: () => {
      const day = next();
      return day === null
        ? 0
        : nightCount({ arrivalOn: day, departureOn: today() });
    },
    close: (day) => {
      periods.lock({ domain: EVERY, through: day, reason: "Gün kapatıldı" });
    },
    reopened: (run, isKept) => {
      const through = closedThrough();
      if (through === null) return run();
      periods.unlock(EVERY);
      const answer = run();
      if (isKept())
        periods.lock({ domain: EVERY, through, reason: "Gün kapatıldı" });
      return answer;
    },
  };
};

/** A row that would be written on a day that is closed. */
const refuseClosed = (days: Days, day: string, field: string): void => {
  if (days.isClosed(day))
    throw accommodationError(
      "PERIOD_LOCKED",
      `${shownDay(day)} günü kapatıldı; o güne yazılmaz.`,
      field
    );
};

export type { Days, PreviousDay };
export { createDays, refuseClosed };
