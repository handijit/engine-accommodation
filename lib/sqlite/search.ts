import { searchText } from "@handijitcom/data";
import { rangeClause } from "@handijitcom/engine-kit/sqlite";
import type { Clause } from "@handijitcom/engine-kit/sqlite";
import type {
  RecordService,
  RecordServiceQuery,
} from "@handijitcom/engine-kit";

/** The words of a search, folded as the search columns are. */
const wordsOf = (text: string): string[] =>
  searchText(text)
    .split(" ")
    .filter((word) => word !== "");

/** The filter a list's search goes in as. */
const TEXT = "text";

/** Whether a column has the word a `?` is bound to, at the start of one of its own. */
const has = (column: string): string => `(' ' || ${column}) LIKE ?`;

/** A search as the condition of its words, each in one of the `parts`. */
const clauseOf = (text: string, parts: readonly string[]): Clause => {
  const word = `(${parts.join(" OR ")})`;
  const binds = word.split("?").length - 1;
  const words = wordsOf(text);
  return {
    sql: words.length === 0 ? "1" : words.map(() => word).join(" AND "),
    params: words.flatMap((one) =>
      Array.from({ length: binds }, () => `% ${one}%`)
    ),
  };
};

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
      clauseOf((value as readonly string[]).join(" "), parts),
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
  `${column} IN (SELECT sb.id FROM accommodation_booking sb WHERE sb.deleted_at IS NULL AND ${has("sb.search")})`;
/** The rooms with the word in their number or name. */
const roomHas = (column: string): string =>
  `${column} IN (SELECT sr.id FROM accommodation_room sr WHERE ${has("sr.search")})`;

/** A record's from-to filter over a day column (a bare column name filters by equality). */
const between =
  (column: string) =>
  (value: unknown): Clause =>
    rangeClause(column, value);

export { between, bookingHas, has, roomHas, searchIn };
