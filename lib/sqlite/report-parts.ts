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
 * mistake mended and counts as none; taken back later, it stays on its day and goes back on that one.
 */
const MOVED = `m.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM treasury_movement o
  WHERE o.id IN (m.reversal_of, m.reversed_by) AND o.date = m.date)`;

export type { Option };
export { choices, MOVED, words };
