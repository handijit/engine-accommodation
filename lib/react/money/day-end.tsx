import { formatDay } from "@handijitcom/app-kit";
import {
  ListPage,
  useNavigation,
  useReadOnly,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { CashSession } from "@handijitcom/domain-treasury";
import { CashCloseWizard } from "@handijitcom/domain-treasury/react";
import type { CashClosePort } from "@handijitcom/domain-treasury/react";
import { DataTable, formatMoney } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { countText, LIST_LIMIT } from "../kit";
import type { Page } from "../kit";
import type { Route } from "../routes";

/** The till counted once, the difference explained, the day closed. */
const DayEndWizard = ({
  isClosing = false,
}: {
  readonly isClosing?: boolean;
}): ReactElement => {
  const { call, print, printMerged } = useEngine();
  const navigation = useNavigation<Route>();
  const leave = (): void =>
    navigation.replace(
      isClosing ? { view: "close-day" } : { view: "accounts", tab: "till" }
    );
  return (
    <CashCloseWizard
      port={{
        read: () =>
          call<Awaited<ReturnType<CashClosePort["read"]>>>(
            "treasury.session.read"
          ),
        // Asking for the till opens its day.
        open: () => Promise.resolve(),
        close: (counts) => call("treasury.session.close", { counts }),
        print: (sessions) =>
          sessions.length === 1
            ? print({ output: "cash-close", record: sessions[0] as string })
            : printMerged(
                sessions.map((record) => ({ output: "cash-close", record }))
              ),
      }}
      onDone={leave}
    />
  );
};

/** The days closed before, each with its report to print again. */
const DayEndsPage = (): ReactElement => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const list = useLoad(
    () =>
      call<Page<CashSession>>("treasury.session.list", { limit: LIST_LIMIT }),
    []
  );
  const closed = (list.data?.rows ?? []).filter(
    (row) =>
      row.closingDate !== null && formatDay(row.closingDate).includes(search)
  );
  return (
    <ListPage
      title="Geçmiş gün sonları"
      primaryAction={{
        label: "Gün sonu yap",
        isWrite: true,
        onClick: () => navigation.navigate({ view: "day-end" }),
      }}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: "Tarih (21.12.2026)",
      }}
      footer={{
        count: countText({ rows: closed, total: closed.length }, "gün"),
        hint: "Satıra tıklayınca gün sonu tutanağı açılır",
      }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={closed.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={{ title: "Henüz kapanmış gün yok." }}
      testId="day-ends"
    >
      <DataTable<CashSession>
        label="Geçmiş gün sonları"
        rows={closed}
        getRowKey={(row) => row.id}
        onRowActivate={(row) =>
          void print({ output: "cash-close", record: row.id })
        }
        columns={[
          {
            key: "day",
            label: "Gün",
            isAlwaysVisible: true,
            render: (row) => formatDay(row.closingDate as string),
          },
          {
            key: "expected",
            label: "Kasada olması gereken",
            isMoney: true,
            render: (row) => formatMoney(row.expected ?? 0),
          },
          {
            key: "counted",
            label: "Sayılan",
            isMoney: true,
            render: (row) => formatMoney(row.counted ?? 0),
          },
          {
            key: "difference",
            label: "Fark",
            isMoney: true,
            render: (row) =>
              row.difference === 0 || row.difference === null
                ? formatMoney(0)
                : row.difference > 0
                  ? `Fazla ${formatMoney(row.difference)}`
                  : `Eksik ${formatMoney(-row.difference)}`,
          },
          { key: "note", label: "Not", render: (row) => row.note ?? "–" },
        ]}
      />
    </ListPage>
  );
};

/** Gün sonu; asking for the till opens its day, so a read-only program shows the closed ones. */
const DayEndPage = (props: { readonly isClosing?: boolean }): ReactElement =>
  useReadOnly() === null ? <DayEndWizard {...props} /> : <DayEndsPage />;

export { DayEndPage, DayEndsPage };
