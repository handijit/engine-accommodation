import {
  hasWord,
  rangeClause,
  searchOver,
} from "@handijitcom/engine-kit/sqlite";
import type { Clause } from "@handijitcom/engine-kit/sqlite";
import type {
  RecordService,
  RecordServiceQuery,
} from "@handijitcom/engine-kit";

/** The filter a list's search goes in as. */
const TEXT = "text";

/**
 * The search of a list whose words stand in other tables: every word in one of the `parts`, each
 * an SQL test of one word. The texts are found first and not joined row by row, which a hundred
 * thousand rows feel at every key.
 */
const searchIn = (
  parts: readonly string[]
): {
  readonly filter: Readonly<Record<string, (value: unknown) => Clause>>;
  readonly list: (list: RecordService["list"]) => RecordService["list"];
} => ({
  filter: {
    [TEXT]: (value: unknown) =>
      searchOver(parts, (value as readonly string[]).join(" ")),
  },
  list:
    (list: RecordService["list"]): RecordService["list"] =>
    ({ search, filters, ...query }: RecordServiceQuery) =>
      list({
        ...query,
        search: "",
        filters: search === "" ? filters : { ...filters, [TEXT]: [search] },
      }),
});

/** The bookings with the word in their number, name, phone, voucher or group. */
const bookingHas = (column: string): string =>
  `${column} IN (SELECT sb.id FROM accommodation_booking sb WHERE sb.deleted_at IS NULL AND ${hasWord("sb.search")})`;
/** The rooms with the word in their number or name. */
const roomHas = (column: string): string =>
  `${column} IN (SELECT sr.id FROM accommodation_room sr WHERE ${hasWord("sr.search")})`;

/** A record's from-to filter over a day column (a bare column name filters by equality). */
const between =
  (column: string) =>
  (value: unknown): Clause =>
    rangeClause(column, value);

export { between, bookingHas, roomHas, searchIn };
