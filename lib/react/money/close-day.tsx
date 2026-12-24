import { formatDay } from "@handijitcom/app-kit";
import {
  ContentCard,
  ListPage,
  PatternState,
  useNavigation,
  useReadOnly,
  Wizard,
} from "@handijitcom/app-kit/react";
import {
  readAll,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  Alert,
  Button,
  DataTable,
  FormGrid,
  FormGridItem,
  toast,
  TotalsList,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ChoiceField, countText, LIST_LIMIT, moneyText } from "../kit";
import type { Named, Page } from "../kit";
import type { Route } from "../routes";
import { readOnlyAs } from "../parts/record-table";

type OpenRoom = {
  readonly id: string;
  readonly booking: string;
  readonly code: string;
  readonly name: string;
  readonly room: string;
  readonly arrivalOn: string;
  readonly departureOn: string;
};
type Amount = { readonly name: string; readonly amount: number };
/** `nightaudit.read`. */
type DayToClose = {
  readonly day: string;
  /** How many days wait, this one among them. */
  readonly waiting: number;
  readonly arrivals: readonly OpenRoom[];
  readonly departures: readonly OpenRoom[];
  readonly pendingNotices: number;
  readonly openTill: string | null;
  readonly figures: {
    readonly rooms: number;
    readonly sold: number;
    readonly occupancy: number;
    readonly average: number;
    readonly income: readonly Amount[];
    readonly incomeTotal: number;
    readonly money: readonly (Amount & { readonly method: string })[];
    readonly moneyTotal: number;
    readonly tills: readonly {
      readonly id: string;
      readonly closingDate: string;
      readonly difference: number;
    }[];
  };
};
type ClosedDay = {
  readonly id: string;
  readonly day: string;
  readonly closedBy: string | null;
  readonly pendingNotices: number;
};

const percent = (value: number): string =>
  `%${(value / 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
/** What a till was short or over by. */
const gapText = (difference: number): string =>
  difference === 0
    ? "fark yok"
    : `${moneyText(Math.abs(difference)) ?? ""} ${difference > 0 ? "fazla" : "eksik"}`;

/** The rooms that keep the day open, each with the way to its booking. */
const OpenRooms = ({
  label,
  rows,
  day,
}: {
  readonly label: string;
  readonly rows: readonly OpenRoom[];
  readonly day: (row: OpenRoom) => string;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  return (
    <DataTable<OpenRoom>
      label={label}
      rows={[...rows]}
      getRowKey={(row) => row.id}
      onRowActivate={(row) =>
        navigation.navigate({ view: "booking", id: row.booking, tab: "rooms" })
      }
      columns={readOnlyAs("page", [
        {
          key: "name",
          label: "Misafir",
          isAlwaysVisible: true,
          render: (row) => row.name,
        },
        { key: "code", label: "No", render: (row) => row.code },
        { key: "room", label: "Oda", render: (row) => row.room },
        { key: "day", label: "Gün", render: (row) => formatDay(day(row)) },
      ])}
    />
  );
};

const CloseDayWizard = ({
  read,
  onNext,
}: {
  readonly read: DayToClose;
  /** Another day waits: it is read. */
  readonly onNext: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const [index, setIndex] = useState(0);
  const [keeper, setKeeper] = useState<string | null>(null);
  const staff = useLoad(
    () =>
      readAll<Named>(call, "staff.employee:list", {
        filters: { active: true },
      }),
    []
  );
  const { arrivals, day, departures, figures, openTill, pendingNotices } = read;
  const shown = formatDay(day);
  const steps = [
    {
      id: "guests",
      label: "Misafirler",
      validate: () =>
        arrivals.length + departures.length === 0
          ? null
          : "Listedekiler sonuçlanmadan gün kapanmaz; satıra tıklayıp rezervasyonunu açın.",
      render: () => (
        <FormGrid>
          {read.waiting > 1 && (
            <FormGridItem span={12}>
              <Alert tone="info">
                {`${String(read.waiting)} gün kapatılmayı bekliyor; en eskisinden başlanır.`}
              </Alert>
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            {arrivals.length + departures.length === 0 ? (
              <Alert tone="success">
                {`${shown} gününün gelmeyeni ve çıkmayanı yok.`}
              </Alert>
            ) : (
              <Alert tone="warning">
                Gelmeyenleri iptal edin ya da giriş yapın; çıkış günü geçenlerin
                çıkışını yapın ya da süresini uzatın. Satıra tıklayınca
                rezervasyon açılır.
              </Alert>
            )}
          </FormGridItem>
          {arrivals.length > 0 && (
            <FormGridItem span={12}>
              <ContentCard title="Gelmeyenler">
                <OpenRooms
                  label="Gelmeyenler"
                  rows={arrivals}
                  day={(row) => row.arrivalOn}
                />
              </ContentCard>
            </FormGridItem>
          )}
          {departures.length > 0 && (
            <FormGridItem span={12}>
              <ContentCard title="Çıkış günü geçenler">
                <OpenRooms
                  label="Çıkış günü geçenler"
                  rows={departures}
                  day={(row) => row.departureOn}
                />
              </ContentCard>
            </FormGridItem>
          )}
        </FormGrid>
      ),
    },
    {
      id: "money",
      label: "Gelir ve kasa",
      validate: () =>
        openTill === null ? null : "Kasa sayılmadan gün kapanmaz.",
      render: () => (
        <FormGrid>
          <FormGridItem span={12}>
            <ContentCard title={`${shown} geliri`}>
              <p>Hizmeti o gün verilenler; ödenip ödenmediğine bakılmaz.</p>
              <TotalsList
                testId="day-income"
                items={[
                  ...figures.income.map(({ amount, name }) => ({
                    term: name,
                    description: moneyText(amount) ?? "",
                  })),
                  {
                    term: "Toplam",
                    description: moneyText(figures.incomeTotal) ?? "",
                  },
                ]}
              />
            </ContentCard>
          </FormGridItem>
          <FormGridItem span={12}>
            <ContentCard title={`${shown} tahsilatı ve kasa`}>
              <p>
                O takvim günü giren ve çıkan para; gelirle eşit olmayabilir.
              </p>
              <TotalsList
                testId="day-money"
                items={[
                  ...figures.money.map(({ amount, method, name }) => ({
                    term: `${name}, ${method}`,
                    description: moneyText(amount) ?? "",
                  })),
                  {
                    term: "Net",
                    description: moneyText(figures.moneyTotal) ?? "",
                  },
                  ...figures.tills.map(({ closingDate, difference }) => ({
                    term: `Gün sonu ${formatDay(closingDate)}`,
                    description: gapText(difference),
                  })),
                ]}
              />
              {openTill !== null && (
                <Alert tone="warning">
                  {`Kasa ${formatDay(openTill)} gününden beri sayılmadı. `}
                  <Button
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.XSMALL}
                    onClick={() =>
                      navigation.navigate({ view: "day-end", isClosing: true })
                    }
                  >
                    Gün sonu yap
                  </Button>
                </Alert>
              )}
            </ContentCard>
          </FormGridItem>
        </FormGrid>
      ),
    },
    {
      id: "summary",
      label: "Özet",
      render: () => (
        <FormGrid>
          {pendingNotices > 0 && (
            <FormGridItem span={12}>
              <Alert tone="warning">
                {`${String(pendingNotices)} kimlik bildirimi bekliyor; gün yine de kapanır, raporda yazar.`}
              </Alert>
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <TotalsList
              testId="day-summary"
              items={[
                {
                  term: "Doluluk",
                  description: `${String(figures.sold)} / ${String(figures.rooms)} oda, ${percent(figures.occupancy)}`,
                },
                {
                  term: "Ortalama oda fiyatı",
                  description: moneyText(figures.average) ?? "",
                },
                {
                  term: "Gelir",
                  description: moneyText(figures.incomeTotal) ?? "",
                },
                {
                  term: "Giren ve çıkan para, net",
                  description: moneyText(figures.moneyTotal) ?? "",
                },
              ]}
            />
          </FormGridItem>
          {(staff.data?.length ?? 0) > 0 && (
            <FormGridItem span={6}>
              <ChoiceField<string>
                label="Kapatan"
                options={(staff.data ?? []).map(({ id, name }) => ({
                  value: id,
                  label: name,
                }))}
                value={keeper}
                hint="İsterseniz seçin; raporda yazar."
                onChange={setKeeper}
              />
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <Alert tone="info">
              {`Kapanan güne kayıt yazılmaz ve gün yeniden açılmaz; ${shown} için düzeltme bugüne yazılır.`}
            </Alert>
          </FormGridItem>
        </FormGrid>
      ),
    },
  ];
  return (
    <Wizard
      title={`Günü kapat · ${shown}`}
      steps={steps}
      stepIndex={index}
      onStepChange={setIndex}
      finishLabel="Günü kapat"
      isDirty={keeper !== null}
      onFinish={async () => {
        const { id, left } = await call<{ id: string; left: number }>(
          "nightaudit.close",
          { day, keeper }
        );
        toast.success(`${shown} günü kapatıldı.`);
        if (left > 0) onNext();
        else navigation.replace({ view: "today" });
        await print({ output: "audit-report", record: id });
      }}
      onCancel={() => navigation.navigate({ view: "today" })}
      testId="close-day"
    />
  );
};

/** The days closed, each with its report to print again. */
const ClosedDaysPage = (): ReactElement => {
  const { call, print } = useEngine();
  const [search, setSearch] = useState("");
  const list = useLoad(
    () =>
      call<Page<ClosedDay>>("nightaudit.list", { limit: LIST_LIMIT, search }),
    [search]
  );
  const rows = list.data?.rows ?? [];
  return (
    <ListPage
      title="Kapanan günler"
      search={{
        value: search,
        onChange: setSearch,
        placeholder: "Tarih (21.12.2026)",
      }}
      footer={{
        count: countText({ rows, total: list.data?.total ?? 0 }, "gün"),
        hint: "Satıra tıklayınca yönetici raporu açılır",
      }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={{
        title: "Kapanmış gün yok.",
        description:
          "Bir gün bitince, gece yarısından sonra Bugün sayfasından kapatırsınız.",
      }}
      testId="closed-days"
    >
      <DataTable<ClosedDay>
        label="Kapanan günler"
        rows={rows}
        getRowKey={(row) => row.id}
        onRowActivate={(row) =>
          void print({ output: "audit-report", record: row.id })
        }
        columns={readOnlyAs("final", [
          {
            key: "day",
            label: "Gün",
            isAlwaysVisible: true,
            render: (row) => formatDay(row.day),
          },
          {
            key: "keeper",
            label: "Kapatan",
            render: (row) => row.closedBy ?? "–",
          },
          {
            key: "notices",
            label: "Bekleyen kimlik bildirimi",
            render: (row) => String(row.pendingNotices),
          },
        ])}
      />
    </ListPage>
  );
};

const CloseDay = (): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(async () => {
    // The nights that are over stand on the accounts before the day is read.
    await call("folio.postNights");
    return { read: await call<DayToClose | null>("nightaudit.read") };
  }, []);
  const read = load.data?.read;
  if (read === null) return <ClosedDaysPage />;
  return (
    <PatternState
      isLoading={read === undefined && load.error === null}
      error={load.error}
      onRetry={load.reload}
    >
      {read !== undefined && (
        <CloseDayWizard key={read.day} read={read} onNext={load.reload} />
      )}
    </PatternState>
  );
};

/** Günü kapat; with no day to close, or read-only, the days closed before. */
const CloseDayPage = (): ReactElement =>
  useReadOnly() === null ? <CloseDay /> : <ClosedDaysPage />;

export { ClosedDaysPage, CloseDayPage };
