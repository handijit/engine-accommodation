import { ACCOMMODATION_SAMPLE } from "@handijitcom/engine-accommodation/sqlite";
import { describe, expect, it } from "vitest";

import { openHouse } from "../support/house";
import type { House } from "../support/house";

/** The columns of what was done; the others may name a day that is still to come. */
const DONE =
  /(created|updated|occurred|returned|settled|closed|done|delivered|checked_in|checked_out|booked|changed|issued|paid|imported)_at$|^(date|business_date)$/u;

/** What the file says was done after `now`, as "table.column: how many". */
const ahead = ({ read }: Pick<House, "read">, now: number): string[] => {
  // The wall's own time is written without a zone.
  const wall = new Date(now + 3 * 3_600_000).toISOString();
  const isAhead = (value: string): boolean =>
    value.endsWith("Z")
      ? Date.parse(value) > now
      : value > wall.slice(0, value.length);
  const names = (sql: string): string[] =>
    (read(sql) as { name: string }[]).map(({ name }) => name);
  return names(
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE '%\\_fts%' ESCAPE '\\' AND name NOT LIKE 'data\\_%' ESCAPE '\\'"
  ).flatMap((table) =>
    names(`PRAGMA table_info("${table}")`)
      .filter((column) => DONE.test(column))
      .flatMap((column) => {
        const late = (
          read(
            `SELECT "${column}" AS value FROM "${table}" WHERE "${column}" IS NOT NULL`
          ) as { value: string }[]
        ).filter(({ value }) => isAhead(value));
        return late.length === 0
          ? []
          : [`${table}.${column}: ${String(late.length)}`];
      })
  );
};

describe("the sample at any hour of the day", { timeout: 60_000 }, () => {
  it.each(["00:30", "07:00", "12:00", "23:30"])(
    "has nothing done later than %s, when it is loaded",
    (time) => {
      const house = openHouse({ sector: { sample: ACCOMMODATION_SAMPLE } });
      house.clock.now = Date.parse(`2026-12-23T${time}:00+03:00`);
      house.call("sample.load");
      expect(ahead(house, house.clock.now)).toEqual([]);
    }
  );
});
