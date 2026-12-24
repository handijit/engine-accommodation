import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { expect } from "vitest";

type Tables = Readonly<Record<string, string>>;
/** What the cut-off reads of an open file: its folder, and the connection the engine writes by. */
type Opened = {
  readonly directory: string;
  readonly engine: () => { readonly db: { readonly raw: DatabaseSync } };
};

/** Every row of every table but the search index's own, as text. */
const rowsOf = (db: DatabaseSync): Tables =>
  Object.fromEntries(
    (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE '%VIRTUAL%' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts_%'"
        )
        .all() as { name: string }[]
    ).map(({ name }) => [
      name,
      JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all()),
    ])
  );

/** What the disk holds: a copy of the file and its journal, opened as after a power cut. */
const onDisk = ({ directory }: Opened): Tables => {
  const copy = mkdtempSync(join(tmpdir(), "cut-"));
  cpSync(join(directory, "data"), copy, { recursive: true });
  const db = new DatabaseSync(join(copy, "data.sqlite"));
  try {
    return rowsOf(db);
  } finally {
    db.close();
    rmSync(copy, { recursive: true });
  }
};

const changedIn = (was: Tables, now: Tables): string[] =>
  Object.keys(was).filter((table) => was[table] !== now[table]);

/**
 * Runs `step` with the first row it adds to `table` refused, as a fault or the power would stop it
 * there: neither at that moment nor afterwards does the disk hold a part of the step. Then the
 * step goes through; answers the tables it wrote.
 */
const expectWhole = (
  opened: Opened,
  table: string,
  step: () => unknown
): string[] => {
  const { raw } = opened.engine().db;
  const was = onDisk(opened);
  let seen: Tables | undefined;
  raw.function("cut_off", () => {
    seen = onDisk(opened);
    return 1;
  });
  raw.exec(
    `CREATE TEMP TRIGGER cut BEFORE INSERT ON main.${table}
     BEGIN SELECT cut_off(); SELECT RAISE(ABORT, 'cut off'); END`
  );
  expect(step).toThrow("cut off");
  raw.exec("DROP TRIGGER cut");
  expect(changedIn(was, seen as Tables)).toEqual([]);
  expect(changedIn(was, onDisk(opened))).toEqual([]);
  step();
  return changedIn(was, onDisk(opened));
};

export { expectWhole };
