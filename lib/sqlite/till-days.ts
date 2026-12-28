import type { CashSession, TreasuryApi } from "@handijitcom/domain-treasury";
import { z } from "zod";

import { id } from "./input";
import type { AccommodationWorld } from "./world";

/** The most sessions the till's owner answers at once. */
const BATCH = 500;

/**
 * The tills counted, the newest first, by any part of their closing day as the screens write it
 * ("21.12.2026"): every one is looked at, not only the newest.
 */
const closedSessions = (
  { listSessions }: Pick<TreasuryApi, "listSessions">,
  search: string,
  { offset, limit }: { readonly offset: number; readonly limit: number }
): { readonly rows: readonly CashSession[]; readonly total: number } => {
  const found: CashSession[] = [];
  for (let from = 0, isMore = true; isMore; from += BATCH) {
    const { rows, total } = listSessions({ offset: from, limit: BATCH });
    found.push(
      ...rows.filter(
        ({ closingDate }) =>
          closingDate !== null &&
          closingDate.split("-").reverse().join(".").includes(search)
      )
    );
    isMore = from + rows.length < total;
  }
  return { rows: found.slice(offset, offset + limit), total: found.length };
};

/** What was counted in each till, and the card total its device tells. */
const tillCounts = z.array(
  z.object({
    sessionId: id,
    counted: z.number().int().min(0),
    comparisons: z
      .array(
        z.object({
          label: z.string(),
          expected: z.number().int(),
          reported: z.number().int(),
        })
      )
      .default([]),
    note: z.string().nullable().default(null),
  })
);

/** Closes the tills counted, each with its paper kept as it stood. */
const closeTills = (
  {
    clock,
    outputs,
    services: { treasury },
  }: Pick<AccommodationWorld, "clock" | "outputs" | "services">,
  counts: z.output<typeof tillCounts>,
  yes: readonly string[]
): readonly { readonly id: string; readonly difference: number | null }[] => {
  const closed = treasury.closeSessions(
    counts.map((count) => ({
      ...count,
      date: clock.today(),
      accept: yes,
    })) as never
  );
  for (const session of closed)
    outputs.render({ output: "cash-close", record: session.id });
  return closed.map(({ id: session, difference }) => ({
    id: session,
    difference,
  }));
};

export { closedSessions, closeTills, tillCounts };
