import { useProgramRecordCells } from "@handijitcom/app-kit/program-react";
import { DataTable, RecordLink } from "@handijitcom/ui";
import type {
  DataTableCellEdit,
  DataTableColumn,
  DataTableReadOnlyReason,
} from "@handijitcom/ui";
import { useRef } from "react";
import type { ComponentProps, ReactElement, ReactNode } from "react";

/** What a press on a row does; a paper answers when it is shown. */
type Open<Row> = (row: Row, index: number) => void | Promise<unknown>;
type Columns<Row> = readonly DataTableColumn<Row>[];
/** A hook: the cells saved by an operation of their own, by column; it is told how to read again. */
type CellsOf<Row> = (
  onChanged: () => void
) => Readonly<Record<string, DataTableCellEdit<Row>>>;

/** No cell but the record's own fields. */
const useNoCells = (): Readonly<Record<string, never>> => ({});

/** The columns of a table nobody types into: each one that says nothing says why. */
const readOnlyAs = <Row,>(
  reason: DataTableReadOnlyReason,
  columns: Columns<Row>
): DataTableColumn<Row>[] =>
  columns.map((column) =>
    column.edit !== undefined ||
    column.readOnly !== undefined ||
    column.srLabel !== undefined
      ? column
      : { ...column, readOnly: reason }
  );

/** The column the rows are ticked in. */
const PICKED = "picked";

/** The link of a row. A paper takes a moment to come: a second press waits for the first, as the row's does. */
const RowLink = ({
  onOpen,
  children,
}: {
  readonly onOpen: () => void | Promise<unknown>;
  readonly children: ReactNode;
}): ReactElement => {
  const isOpening = useRef(false);
  const open = (): void => {
    if (isOpening.current) return;
    const done = (): void => {
      isOpening.current = false;
    };
    isOpening.current = true;
    Promise.resolve(onOpen()).then(done, done);
  };
  return <RecordLink onOpen={open}>{children}</RecordLink>;
};

/** The columns of rows that open a page or a window: the first says so, as a link, and is not typed into. */
const openedBy = <Row,>(
  columns: Columns<Row>,
  onOpen: Open<Row>
): DataTableColumn<Row>[] => {
  const name = columns.find(
    ({ key, srLabel }) => srLabel === undefined && key !== PICKED
  );
  return columns.map((column) =>
    column === name
      ? {
          ...column,
          edit: undefined,
          readOnly: "page",
          render: (row, index) => (
            <RowLink onOpen={() => onOpen(row, index)}>
              {column.render?.(row, index)}
            </RowLink>
          ),
        }
      : column
  );
};

/** A table whose rows open something: a page, a window or a paper. */
const OpenedTable = <Row,>({
  columns,
  onRowActivate,
  ...table
}: Omit<ComponentProps<typeof DataTable<Row>>, "columns"> & {
  readonly columns: Columns<Row>;
  readonly onRowActivate: Open<Row>;
}): ReactElement => (
  <DataTable<Row>
    {...table}
    onRowActivate={onRowActivate}
    columns={openedBy(columns, onRowActivate)}
  />
);

/**
 * The rows of a record: a column whose key is one of its fields is typed in place, as the record's
 * own form would take it; `isClosed` names the rows, or a row's one column, the engine no longer
 * changes.
 */
const RecordTable = <Row extends { readonly id: string }>({
  record,
  columns,
  isClosed,
  useCells = useNoCells,
  onChanged,
  onRowActivate,
  ...table
}: Omit<ComponentProps<typeof DataTable<Row>>, "columns"> & {
  /** The record's id or its channel (`bookings.booking`). */
  readonly record: string;
  readonly columns: Columns<Row>;
  readonly isClosed?: ((row: Row, key: string) => boolean) | undefined;
  /** The same hook as long as the table stands. */
  readonly useCells?: CellsOf<Row> | undefined;
  /** A cell was saved: read the rows again. */
  readonly onChanged: () => void;
}): ReactElement => {
  const cells = useProgramRecordCells<Row & Readonly<Record<string, unknown>>>(
    record,
    { onChanged }
  ) as unknown as (
    key: string
  ) => Pick<DataTableColumn<Row>, "edit" | "readOnly">;
  const own = useCells(onChanged);
  const typed = columns.map((column): DataTableColumn<Row> => {
    const saved = own[column.key];
    if (saved !== undefined) return { ...column, edit: saved };
    if (column.edit !== undefined || column.readOnly !== undefined)
      return column;
    const { edit, readOnly } = cells(column.key);
    if (edit === undefined)
      return readOnly === undefined ? column : { ...column, readOnly };
    return {
      ...column,
      edit: {
        draw: (slot) =>
          isClosed?.(slot.row, column.key) === true
            ? slot.render(slot.row)
            : edit.draw(slot),
      },
    };
  });
  return onRowActivate === undefined ? (
    <DataTable<Row> {...table} columns={typed} />
  ) : (
    <OpenedTable<Row>
      {...table}
      onRowActivate={onRowActivate}
      columns={typed}
    />
  );
};

export type { CellsOf };
export { OpenedTable, PICKED, readOnlyAs, RecordTable };
