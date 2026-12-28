import { searchWords } from "@handijitcom/data";
import {
  allOf,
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

/** One place a word may stand in: an SQL test of it, `has` asking a column. */
type Place = (has: (column: string) => string) => string;

/** The words a search reads, as `searchOver` does. */
const MAX_WORDS = 8;
const isNumber = (word: string | undefined): boolean =>
  word !== undefined && /^\d+$/.test(word);
const hasDigits = (column: string): string => `instr(${column}, ?) > 0`;

/**
 * What a number must have in one of the places, however a phone is written there: its digits
 * without what stands before a phone. It passes over nearly every row before the tests of the
 * words, which a phone has several of.
 */
const digitsOver = (places: readonly Place[], search: string): Clause => {
  const sql = places.map((place) => place(hasDigits)).join(" OR ");
  const binds = sql.split("?").length - 1;
  return allOf(
    searchWords(search, MAX_WORDS)
      .filter((word, at, words) => isNumber(word) && !isNumber(words[at + 1]))
      .map((word) => {
        const digits = word.replace(/^(?:00)?90(?=\d{10}$)|^0(?=[2-58])/, "");
        return { sql, params: Array.from({ length: binds }, () => digits) };
      })
  );
};

/**
 * The search of a list whose words stand in other tables: every word in one of the places. The
 * texts are found first and not joined row by row, which a hundred thousand rows feel at every key.
 */
const searchIn = (
  places: readonly Place[]
): {
  readonly filter: Readonly<Record<string, (value: unknown) => Clause>>;
  readonly list: (list: RecordService["list"]) => RecordService["list"];
  readonly totals: (
    totals: NonNullable<RecordService["totals"]>
  ) => NonNullable<RecordService["totals"]>;
} => {
  /** What was typed, asked for as the filter over the places. */
  const asked = <Query extends Pick<RecordServiceQuery, "filters" | "search">>(
    query: Query
  ): Query =>
    query.search === ""
      ? query
      : {
          ...query,
          search: "",
          filters: { ...query.filters, [TEXT]: [query.search] },
        };
  return {
    filter: {
      [TEXT]: (value: unknown) => {
        const search = (value as readonly string[]).join(" ");
        return allOf([
          digitsOver(places, search),
          searchOver(
            places.map((place) => place(hasWord)),
            search
          ),
        ]);
      },
    },
    list: (list) => (query) => list(asked(query)),
    totals: (totals) => (query) => totals(asked(query)),
  };
};

/** The row's own text. */
const inText =
  (column: string): Place =>
  (has) =>
    has(column);
/** The bookings with the word in their number, name, phone, voucher or group. */
const bookingHas =
  (column: string): Place =>
  (has) =>
    `${column} IN (SELECT sb.id FROM accommodation_booking sb WHERE sb.deleted_at IS NULL AND ${has("sb.search")})`;
/** The rooms with the word in their number or name. */
const roomHas =
  (column: string): Place =>
  (has) =>
    `${column} IN (SELECT sr.id FROM accommodation_room sr WHERE ${has("sr.search")})`;
/** The bookings with such a room. */
const bookedRoomHas =
  (column: string): Place =>
  (has) =>
    `${column} IN (SELECT r.booking_id FROM accommodation_booking_room r WHERE r.deleted_at IS NULL AND ${roomHas("r.room_id")(has)})`;

/** A record's from-to filter over a day column (a bare column name filters by equality). */
const between =
  (column: string) =>
  (value: unknown): Clause =>
    rangeClause(column, value);

export type { Place };
export { between, bookedRoomHas, bookingHas, inText, roomHas, searchIn };
