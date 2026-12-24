import { useProgramRecordCells } from "@handijitcom/app-kit/program-react";
import { DataTable } from "@handijitcom/ui";
import type { DataTableColumn, DataTableReadOnlyReason } from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";

type Columns<Row> = readonly DataTableColumn<Row>[];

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

/**
 * The rows of a record: a column whose key is one of its fields is typed in place, as the record's
 * own form would take it; `isClosed` names the rows, or a row's one column, the engine no longer
 * changes.
 */
const RecordTable = <Row extends { readonly id: string }>({
  record,
  columns,
  isClosed,
  onChanged,
  ...table
}: Omit<ComponentProps<typeof DataTable<Row>>, "columns"> & {
  /** The record's id or its channel (`bookings.booking`). */
  readonly record: string;
  readonly columns: Columns<Row>;
  readonly isClosed?: ((row: Row, key: string) => boolean) | undefined;
  /** A cell was saved: read the rows again. */
  readonly onChanged: () => void;
}): ReactElement => {
  const cells = useProgramRecordCells<Row & Readonly<Record<string, unknown>>>(
    record,
    { onChanged }
  ) as unknown as (
    key: string
  ) => Pick<DataTableColumn<Row>, "edit" | "readOnly">;
  const typed = columns.map((column): DataTableColumn<Row> => {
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
  return <DataTable<Row> {...table} columns={typed} />;
};

export { readOnlyAs, RecordTable };
