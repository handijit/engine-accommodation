import type { DataContext } from "@handijitcom/data/sqlite";
import { packJournal } from "@handijitcom/data/sqlite";
import { expect } from "vitest";

/** The journal's entries of one block, of which the last is never packed. */
const BLOCK = 1_000;
const KEPT_MS = 90 * 86_400_000;

/**
 * Ninety days pass and the program rests: every journal entry there is goes into compressed blocks,
 * as in a file of life size. Newer entries follow them, since the last ones stay as rows.
 */
const restAfterNinetyDays = (
  { data }: { readonly data: DataContext },
  pass: () => void
): void => {
  const written = data.journal.lastSeq();
  data.transaction(() => {
    for (let index = 0; index < 2 * BLOCK; index += 1)
      data.journal.event({
        type: "test.filler",
        table: "test",
        rowId: String(index),
      });
  });
  pass();
  const packed = packJournal(data.db, data.transaction, {
    before: new Date(Date.parse(data.now()) - KEPT_MS).toISOString(),
    limit: 20,
  });
  expect(packed).toBeGreaterThanOrEqual(written);
};

export { restAfterNinetyDays };
