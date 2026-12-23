import { TableCard, WriteButton } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { Button, DataTable, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { LIST_LIMIT } from "../kit";
import type { Page } from "../kit";

/** The most rows a record's page draws of the others. */
const MOST = 1_000;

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
  sort,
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
  /** Where the record's own order is not the newest first. */
  readonly sort?: { readonly field: string; readonly direction: "desc" };
}): ReactElement => {
  const { call } = useEngine();
  const [limit, setLimit] = useState(LIST_LIMIT);
  const page = useLoad(
    () =>
      call<Page<Row>>(`${channel}:list`, {
        filters,
        limit,
        ...(sort === undefined ? {} : { sort }),
      }),
    [channel, JSON.stringify(filters), round, limit]
  );
  const total = page.data?.total ?? 0;
  const shown = page.data?.rows.length ?? 0;
  return (
    <TableCard
      title={title}
      {...(total > shown
        ? {
            footer: (
              <>
                {`${total.toLocaleString("tr")} ${noun}; en yeni ${shown.toLocaleString("tr")} gösteriliyor. `}
                {limit < MOST ? (
                  <Button
                    type="button"
                    variant={UIVariant.SECONDARY}
                    onClick={() => setLimit(MOST)}
                  >
                    Daha fazla göster
                  </Button>
                ) : (
                  "Eskilerini kendi sayfasında arayın."
                )}
              </>
            ),
          }
        : {})}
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
