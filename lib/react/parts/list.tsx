import { ListPage, useTabState, WriteButton } from "@handijitcom/app-kit/react";
import type { ListPageProps } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { LIST_COUNT_LIMIT } from "@handijitcom/engine-kit";
import { TableCheckbox, UISize, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { countText, LIST_LIMIT } from "../kit";
import type { Page } from "../kit";
import type { Panel } from "./panel";
import { RecordTable } from "./record-table";
import type { CellsOf } from "./record-table";

/** One tab of a list: the record it lists, by which filters, and how a row is drawn and opened. */
type TabOf<Row> = {
  readonly id: string;
  readonly label: string;
  /** The record's channel (`bookings.booking`). */
  readonly channel: string;
  /** The record its rows are of, where the channel is an operation of its own. */
  readonly record?: string;
  readonly filters?: Readonly<Record<string, unknown>>;
  /** The channel is an operation of its own, not a record's list; its rows get their id here. */
  readonly idOf?: (row: Row) => string;
  readonly sort?: {
    readonly field: string;
    readonly direction: "asc" | "desc";
  };
  /** What is counted under the table ("kayıt"). */
  readonly noun: string;
  readonly placeholder: string;
  /** A column whose key is a field of the record is typed in place. */
  readonly columns: readonly DataTableColumn<Row>[];
  /** The rows that no longer change: their cells are only read. */
  readonly isClosed?: (row: Row, key: string) => boolean;
  /** The cells that are saved by an operation of their own. */
  readonly useCells?: CellsOf<Row>;
  readonly onOpen?: (row: Row) => void;
  readonly hint?: string;
  /** What stands under the tab of the record's `list.totals`, over every row and not the page's. */
  readonly totals?: (sums: Readonly<Record<string, number>>) => string;
  /** What stands over the rows (what is in the till). */
  readonly above?: ReactElement;
  /** What is done with several rows at once: rows are then ticked, and these stand over them. */
  readonly bulk?: readonly {
    readonly label: string;
    readonly onSelect: (rows: readonly Row[]) => void;
  }[];
  /** How the rows are drawn where it is not a table (a board). */
  readonly body?: (rows: readonly Row[]) => ReactElement;
  readonly empty: NonNullable<ListPageProps["empty"]>;
};
type AnyRow = { readonly id: string };
type ListTab = TabOf<AnyRow>;

/** A tab with its row's type let go: tabs of several records stand in one list. */
const listTab = <Row extends AnyRow>(tab: TabOf<Row>): ListTab =>
  tab as unknown as ListTab;

/** A list by tabs, each counted, with one search box over the tab on screen. */
const TabbedList = ({
  title,
  tabs,
  tab,
  onTab,
  round = 0,
  first = [],
  panels = [],
  ...page
}: {
  readonly title: string;
  readonly tabs: readonly ListTab[];
  /** The tab on screen; none is the first. */
  readonly tab: string | undefined;
  readonly onTab: (id: string) => void;
  /** Changes when something was saved: the rows are read again. */
  readonly round?: number;
  /** What stands before the lists (a price list). */
  readonly first?: readonly Panel[];
  /** The small lists and the rules after the lists. */
  readonly panels?: readonly Panel[];
  readonly testId: string;
} & Pick<
  ListPageProps,
  "actions" | "moreActions" | "primaryAction"
>): ReactElement => {
  const { call } = useEngine();
  const [search, setSearch] = useTabState("search", "");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const panel = [...first, ...panels].find(({ id }) => id === tab);
  const current = tabs.find(({ id }) => id === tab) ?? (tabs[0] as ListTab);
  const read = async (
    { channel, filters = {}, idOf, sort }: ListTab,
    limit: number,
    text = ""
  ): Promise<Page<AnyRow>> => {
    const asked = { ...(text === "" ? {} : { search: text }), limit };
    if (idOf === undefined)
      return call(`${channel}:list`, {
        ...asked,
        // Only a search stops counting; a tab's own number stays exact.
        ...(text === "" ? {} : { countLimit: LIST_COUNT_LIMIT }),
        ...(sort === undefined ? {} : { sort }),
        filters,
      });
    const page = await call<Page<AnyRow>>(channel, asked);
    return {
      ...page,
      rows: page.rows.map((row) => ({ ...row, id: idOf(row) })),
    };
  };
  const counts = useLoad(
    async () =>
      Object.fromEntries(
        await Promise.all(
          tabs.map(async (each) => [each.id, (await read(each, 1)).total])
        )
      ) as Readonly<Record<string, number>>,
    [round]
  );
  const list = useLoad(
    async () =>
      panel === undefined
        ? {
            tab: current.id,
            page: await read(current, LIST_LIMIT, search),
          }
        : null,
    [panel?.id ?? current.id, search, round]
  );
  const { totals } = current;
  const sums = useLoad(
    async () =>
      panel !== undefined || totals === undefined
        ? null
        : totals(
            (
              await call<{ sums: Readonly<Record<string, number>> }>(
                `${current.channel}:totals`,
                {
                  filters: current.filters ?? {},
                  ...(search === "" ? {} : { search }),
                }
              )
            ).sums
          ),
    [panel?.id ?? current.id, search, round]
  );
  const hint = totals === undefined ? current.hint : (sums.data ?? undefined);
  const items = [
    ...first.map(({ id, label }) => ({ id, label })),
    ...tabs.map(({ id, label }) => ({
      id,
      label,
      count: counts.data?.[id] ?? null,
    })),
    ...panels.map(({ id, label }) => ({ id, label })),
  ];
  const change = (id: string): void => {
    setSearch("");
    setPicked(new Set());
    onTab(id);
  };
  if (panel !== undefined)
    return (
      <ListPage
        title={title}
        tabs={{ items, activeId: panel.id, onChange: change }}
        panel={panel.content}
        {...(panel.primaryAction === undefined
          ? {}
          : { primaryAction: panel.primaryAction })}
        testId={page.testId}
      />
    );
  // The rows of the tab before are another record's: they are not drawn with this one's columns.
  const shown = list.data?.tab === current.id ? list.data.page : null;
  const rows = shown?.rows ?? [];
  // What left the list (paid, given up) is no longer ticked.
  const chosen = rows.filter(({ id }) => picked.has(id));
  const { bulk } = current;
  const ticks: DataTableColumn<AnyRow> = {
    key: "picked",
    title: "Seçim",
    isAlwaysVisible: true,
    label: (
      <TableCheckbox
        label="Hepsini seç"
        checked={rows.length > 0 && chosen.length === rows.length}
        isIndeterminate={chosen.length > 0 && chosen.length < rows.length}
        onChange={(event) =>
          setPicked(
            new Set(event.target.checked ? rows.map(({ id }) => id) : [])
          )
        }
      />
    ),
    render: (row) => (
      <TableCheckbox
        label="Satırı seç"
        checked={picked.has(row.id)}
        onChange={(event) => {
          const next = new Set(picked);
          if (event.target.checked) next.add(row.id);
          else next.delete(row.id);
          setPicked(next);
        }}
      />
    ),
  };
  return (
    <ListPage
      {...page}
      title={title}
      tabs={{ items, activeId: current.id, onChange: change }}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: current.placeholder,
      }}
      footer={{
        count: countText(shown, current.noun),
        ...(hint === undefined ? {} : { hint }),
      }}
      isLoading={shown === null && list.error === null}
      error={list.error}
      onRetry={list.reload}
      isEmpty={shown?.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={current.empty}
    >
      {current.above}
      {current.body === undefined ? (
        <RecordTable<AnyRow>
          key={current.id}
          record={current.record ?? current.channel}
          isClosed={current.isClosed}
          useCells={current.useCells}
          onChanged={() => {
            list.reload();
            counts.reload();
            sums.reload();
          }}
          label={current.label}
          rows={rows}
          getRowKey={(row) => row.id}
          {...(current.onOpen === undefined
            ? {}
            : { onRowActivate: current.onOpen })}
          columns={
            bulk === undefined
              ? [...current.columns]
              : [ticks, ...current.columns]
          }
          {...(bulk === undefined || chosen.length === 0
            ? {}
            : {
                bulkBar: (
                  <span className="accommodation-row-actions">
                    <span>{`${String(chosen.length)} seçili`}</span>
                    {bulk.map(({ label, onSelect }) => (
                      <WriteButton
                        type="button"
                        key={label}
                        variant={UIVariant.SECONDARY}
                        size={UISize.SMALL}
                        onClick={() => onSelect(chosen)}
                      >
                        {label}
                      </WriteButton>
                    ))}
                  </span>
                ),
              })}
        />
      ) : (
        current.body(rows)
      )}
    </ListPage>
  );
};

export type { ListTab };
export { listTab, TabbedList };
