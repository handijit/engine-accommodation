/** The rows a request brings when a list is read whole. */
const BATCH = 500;

/** Every row of a record's list, however many: for a choice, a sum, whatever may miss none. */
const readAll = async <Row>(
  call: <Answer>(channel: string, input: unknown) => Promise<Answer>,
  record: string,
  filters: Readonly<Record<string, unknown>> = {}
): Promise<readonly Row[]> => {
  const found: Row[] = [];
  let cursor: string | null = null;
  do {
    const page: {
      readonly rows: readonly Row[];
      readonly nextCursor: string | null;
    } = await call(`${record}:list`, {
      filters,
      limit: BATCH,
      ...(cursor === null ? {} : { cursor }),
    });
    found.push(...page.rows);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return found;
};

export { readAll };
