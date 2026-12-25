import { countedMovementSql, takesBackSql } from "@handijitcom/domain-treasury";

type Option = { readonly value: string; readonly label: string };

/** A choice column in the user's words. */
const words = (column: string, options: readonly Option[]): string =>
  `CASE ${column} ${options
    .map(
      ({ value, label }) =>
        `WHEN '${value}' THEN '${label.replace(/'/g, "''")}'`
    )
    .join(" ")} ELSE '' END`;
const choices = (options: readonly Option[]): Option[] =>
  options.map(({ label }) => ({ value: label, label }));

/**
 * The money that moved, each movement on its own day: one taken back on the day it was written is a
 * mistake mended and counts as none; taken back later, a closed day's too, it stays on its day and
 * goes back on that one.
 */
const MOVED = `m.deleted_at IS NULL AND ${countedMovementSql()}`;

/**
 * What kind of money a movement is: the correction of a closed day's movement is of the kind it
 * corrects. A collection given back keeps its own name (`refund`).
 */
const MOVED_KIND = `CASE m.kind WHEN 'adjustment' THEN COALESCE(
    (SELECT first.kind FROM treasury_movement first WHERE first.id = ${takesBackSql()}), m.kind)
  ELSE m.kind END`;

/** Money of a kind that is one way: taken back, it is less of its own and none of the other's. */
const wayOf = (kind: string): string =>
  `CASE WHEN ${kind} IN ('expense','payment') THEN 'out' WHEN ${kind} = 'income' THEN 'in'
    WHEN m.amount > 0 THEN 'in' ELSE 'out' END`;

export type { Option };
export { choices, MOVED, MOVED_KIND, wayOf, words };
