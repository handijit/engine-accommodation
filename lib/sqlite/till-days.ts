import type { CashSession, TreasuryApi } from "@handijitcom/domain-treasury";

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

export { closedSessions };
