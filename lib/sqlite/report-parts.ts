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

export type { Option };
export { choices, words };
