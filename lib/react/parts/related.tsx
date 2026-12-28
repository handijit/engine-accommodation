import { TableCard, WriteButton } from "@handijitcom/app-kit/react";
import { ListCount, useMoreList } from "@handijitcom/app-kit/program-react";
import { UIVariant } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { RecordTable } from "./record-table";
import type { CellsOf } from "./record-table";

/** On a record's page: the other records that are of it (a guest's bookings), newest first. */
const Related = <Row extends { readonly id: string }>({
  title,
  channel,
  filters,
  columns,
  isClosed,
  useCells,
  noun,
  empty,
  onOpen,
  add,
  round = 0,
  sort,
}: {
  readonly title: string;
  readonly channel: string;
  readonly filters: Readonly<Record<string, unknown>>;
  readonly columns: readonly DataTableColumn<Row>[];
  /** The rows that no longer change: their cells are only read. */
  readonly isClosed?: (row: Row, key: string) => boolean;
  readonly useCells?: CellsOf<Row>;
  readonly noun: string;
  readonly empty: string;
  readonly onOpen: (row: Row) => void;
  readonly add?: { readonly label: string; readonly onClick: () => void };
  readonly round?: number;
  /** Where the record's own order is not the newest first. */
  readonly sort?: { readonly field: string; readonly direction: "desc" };
}): ReactElement => {
  const list = useMoreList<Row>(
    `${channel}:list`,
    { filters, ...(sort === undefined ? {} : { sort }) },
    [round]
  );
  const { data } = list;
  return (
    <TableCard
      title={title}
      {...((data?.rows.length ?? 0) === 0
        ? {}
        : { footer: <ListCount list={list} noun={noun} /> })}
      {...(add === undefined
        ? {}
        : {
            toolbar: (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={add.onClick}
              >
                {add.label}
              </WriteButton>
            ),
          })}
    >
      <RecordTable<Row>
        record={channel}
        isClosed={isClosed}
        useCells={useCells}
        onChanged={list.reload}
        label={title}
        rows={data?.rows ?? []}
        getRowKey={(row) => row.id}
        onRowActivate={onOpen}
        columns={columns}
        isLoading={list.isLoading && data === null}
        error={list.error}
        emptyMessage={empty}
      />
    </TableCard>
  );
};

export { Related };
