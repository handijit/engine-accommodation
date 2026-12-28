import { accommodationError } from "@handijitcom/engine-accommodation";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Closing } from "../closing";
import { accept, day, id, nothing } from "../input";
import { closeTills, tillCounts } from "../till-days";
import type { AccommodationWorld } from "../world";

/** `nightaudit`: a day that is over, closed once everything of it is seen. */
const nightauditModule = (
  world: AccommodationWorld,
  closing: Closing
): OperationTable => {
  const { days, db, operations } = world;
  return operationTable(operations, "nightaudit", {
    // The oldest day not closed and what it still asks for; null when no day waits.
    "nightaudit.read": operation({
      input: nothing,
      run: () => {
        const on = days.next();
        return on === null
          ? null
          : { ...closing.stateOf(on), waiting: days.waiting() };
      },
    }),
    "nightaudit.close": operation({
      // The day the page shows: another one closed meanwhile is not closed unseen.
      input: z.object({
        day,
        keeper: id.nullable().default(null),
        /** The till counted on the same page: closed with the day, or neither is. */
        counts: tillCounts.default([]),
        accept,
      }),
      write: true,
      run: ({ accept: yes, counts, day: on, keeper }) => {
        if (
          keeper !== null &&
          db
            .prepare(
              "SELECT 1 FROM employee_staff WHERE id = ? AND deleted_at IS NULL"
            )
            .get(keeper) === undefined
        )
          throw accommodationError(
            "NOT_FOUND",
            "Görevli bulunamadı.",
            "keeper"
          );
        if (counts.length > 0) closeTills(world, counts, yes);
        return { id: closing.close(on, keeper), left: days.waiting() };
      },
    }),
    "nightaudit.list": operation({
      input: z.object({
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(400).default(50),
        /** Any part of the day as it is written: 21.12.2026. */
        search: z.string().trim().max(20).default(""),
      }),
      run: closing.list,
    }),
  });
};

export { nightauditModule };
