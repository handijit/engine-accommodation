import { TableCard, WriteButton } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { DataTable, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { countText, LIST_LIMIT } from "../kit";
import type { Page } from "../kit";

/** On a record's page: the other records that are of it (a guest's bookings), newest first. */
const Related = <Row extends { readonly id: string }>({
  title,
  channel,
  filters,
  columns,
  noun,
  empty,
  onOpen,
  add,
  round = 0,
}: {
  readonly title: string;
  readonly channel: string;
  readonly filters: Readonly<Record<string, unknown>>;
  readonly columns: readonly DataTableColumn<Row>[];
  readonly noun: string;
  readonly empty: string;
  readonly onOpen: (row: Row) => void;
  readonly add?: { readonly label: string; readonly onClick: () => void };
  readonly round?: number;
}): ReactElement => {
  const { call } = useEngine();
  const page = useLoad(
    () => call<Page<Row>>(`${channel}:list`, { filters, limit: LIST_LIMIT }),
    [channel, JSON.stringify(filters), round]
  );
  const total = page.data?.total ?? 0;
  return (
    <TableCard
      title={title}
      {...(total > LIST_LIMIT ? { footer: countText(page.data, noun) } : {})}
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
      <DataTable<Row>
        label={title}
        rows={page.data?.rows ?? []}
        getRowKey={(row) => row.id}
        onRowActivate={onOpen}
        columns={[...columns]}
        isLoading={page.isLoading && page.data === null}
        error={page.error}
        emptyMessage={empty}
      />
    </TableCard>
  );
};

export { Related };
