import { formatDay } from "@handijitcom/app-kit";
import {
  ContentCard,
  ListPage,
  NewRecordPage,
  PatternState,
  useNavigation,
  useReadOnly,
  useTabState,
} from "@handijitcom/app-kit/react";
import {
  readAll,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { Load } from "@handijitcom/app-kit/program-react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import {
  Alert,
  FormGrid,
  FormGridItem,
  toast,
  TotalsList,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  ChoiceField,
  countText,
  LIST_LIMIT,
  MoneyField,
  moneyText,
  TextField,
} from "../kit";
import type { Named, Page } from "../kit";
import type { Route } from "../routes";
import { OpenedTable, readOnlyAs } from "../parts/record-table";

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
/** `treasury.session.read`: the one till of the house. */
type Till = {
  readonly summary: {
    readonly session: { readonly id: string };
    readonly expected: number;
  };
  readonly comparisons: readonly {
    readonly label: string;
    readonly expected: number;
  }[];
};
type Count = {
  readonly counted: number | null;
  /** The card total of the device; null: not compared. */
  readonly card: number | null;
  readonly note: string;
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
    <OpenedTable<OpenRoom>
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

/** What is in the drawer, on the page that closes the day. */
const TillFields = ({
  till: { comparisons, summary },
  openedOn,
  count,
  errors,
  onChange,
}: {
  readonly till: Till;
  readonly openedOn: string;
  readonly count: Count;
  readonly errors: Readonly<Record<string, string>>;
  readonly onChange: (patch: Partial<Count>) => void;
}): ReactElement => {
  const [card] = comparisons;
  const difference = (count.counted ?? summary.expected) - summary.expected;
  return (
    <ContentCard title="Kasa sayımı">
      <p>{`Kasa ${formatDay(openedOn)} gününden beri sayılmadı; gün bu sayımla birlikte kapanır.`}</p>
      <FormGrid>
        <FormGridItem span={6}>
          <MoneyField
            label="Sayılan tutar"
            isRequired
            value={count.counted}
            error={errors["counted"]}
            hint={`Kasada olması gereken ${moneyText(summary.expected) ?? ""}.`}
            onChange={(counted) => onChange({ counted })}
          />
        </FormGridItem>
        {card !== undefined && (
          <FormGridItem span={6}>
            <MoneyField
              label="Cihazın kart toplamı"
              value={count.card}
              hint={`Programda ${moneyText(card.expected) ?? ""}. Karşılaştırmayacaksanız boş bırakın.`}
              onChange={(reported) => onChange({ card: reported })}
            />
          </FormGridItem>
        )}
        {difference !== 0 && (
          <FormGridItem span={12}>
            <TextField
              label="Fark nedeni"
              isRequired
              value={count.note}
              error={errors["note"]}
              hint={`Kasa ${gapText(difference)}.`}
              onChange={(note) => onChange({ note })}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </ContentCard>
  );
};

const NOT_COUNTED: Count = { counted: null, card: null, note: "" };

const CloseDayForm = ({
  read,
  till,
  onNext,
  onStale,
  loads,
}: {
  readonly read: DayToClose;
  /** The till to count with the day; null when it was counted. */
  readonly till: Till | null;
  /** Another day waits: it is read. */
  readonly onNext: () => void;
  /** Refused: money may have moved since, so the day is read again. */
  readonly onStale: () => void;
  /** The day and its till, read again after either. */
  readonly loads: readonly Load<unknown>[];
}): ReactElement => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const accept = useAccept();
  const [keeper, setKeeper] = useState<string | null>(null);
  const [count, setCount] = useState(NOT_COUNTED);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const staff = useLoad(
    () =>
      readAll<Named>(call, "staff.employee:list", {
        filters: { active: true },
      }),
    []
  );
  const { arrivals, day, departures, figures, openTill, pendingNotices } = read;
  const isWaiting = arrivals.length + departures.length > 0;
  const shown = formatDay(day);
  const validate = (): string | null => {
    if (isWaiting)
      return "Listedekiler sonuçlanmadan gün kapanmaz; satıra tıklayıp rezervasyonunu açın.";
    if (till === null) return null;
    const found: Readonly<Record<string, string>> =
      count.counted === null
        ? { counted: "Çekmecede saydığınız tutarı yazın." }
        : count.counted !== till.summary.expected && count.note.trim() === ""
          ? { note: "Farkın nedenini yazın." }
          : {};
    setErrors(found);
    return Object.keys(found).length === 0
      ? null
      : "Kasa sayılmadan gün kapanmaz.";
  };
  const save = async (): Promise<void> => {
    const [card] = till?.comparisons ?? [];
    let closed: { readonly id: string; readonly left: number };
    try {
      const asked = {
        day,
        keeper,
        counts:
          till === null
            ? []
            : [
                {
                  sessionId: till.summary.session.id,
                  counted: count.counted,
                  comparisons:
                    card === undefined || count.card === null
                      ? []
                      : [{ ...card, reported: count.card }],
                  note: count.note.trim() || null,
                },
              ],
      };
      closed = await accept(asked, (yes) =>
        call("nightaudit.close", { ...asked, ...yes })
      );
    } catch (cause) {
      onStale();
      throw cause;
    }
    toast.success(
      `${shown} günü kapatıldı.`,
      till === null
        ? undefined
        : { description: "Kasa tutanağı Geçmiş gün sonları'ndadır." }
    );
    if (closed.left > 0) onNext();
    else navigation.replace({ view: "today" });
    await print({ output: "audit-report", record: closed.id });
  };
  return (
    <NewRecordPage
      title={`Günü kapat · ${shown}`}
      testId="close-day"
      reads={[...loads, staff]}
      isDirty={keeper !== null || count !== NOT_COUNTED}
      onCancel={() => navigation.navigate({ view: "today" })}
      validate={validate}
      saveLabel="Günü kapat"
      onSave={save}
    >
      {read.waiting > 1 && (
        <Alert tone="info">
          {`${String(read.waiting)} gün kapatılmayı bekliyor; en eskisinden başlanır.`}
        </Alert>
      )}
      {isWaiting && (
        <Alert tone="warning">
          Gelmeyenleri iptal edin ya da giriş yapın; çıkış günü geçenlerin
          çıkışını yapın ya da süresini uzatın. Satıra tıklayınca rezervasyon
          açılır.
        </Alert>
      )}
      {arrivals.length > 0 && (
        <ContentCard title="Gelmeyenler">
          <OpenRooms
            label="Gelmeyenler"
            rows={arrivals}
            day={(row) => row.arrivalOn}
          />
        </ContentCard>
      )}
      {departures.length > 0 && (
        <ContentCard title="Çıkış günü geçenler">
          <OpenRooms
            label="Çıkış günü geçenler"
            rows={departures}
            day={(row) => row.departureOn}
          />
        </ContentCard>
      )}
      {!isWaiting && (
        <>
          {pendingNotices > 0 && (
            <Alert tone="warning">
              {`${String(pendingNotices)} kimlik bildirimi bekliyor; gün yine de kapanır, raporda yazar.`}
            </Alert>
          )}
          {till !== null && (
            <TillFields
              till={till}
              openedOn={openTill ?? day}
              count={count}
              errors={errors}
              onChange={(patch) => {
                setCount((kept) => ({ ...kept, ...patch }));
                setErrors({});
              }}
            />
          )}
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
                  isTotal: true,
                },
                {
                  term: "Doluluk",
                  description: `${String(figures.sold)} / ${String(figures.rooms)} oda, ${percent(figures.occupancy)}`,
                },
                {
                  term: "Ortalama oda fiyatı",
                  description: moneyText(figures.average) ?? "",
                },
              ]}
            />
          </ContentCard>
          <ContentCard title={`${shown} tahsilatı ve kasa`}>
            <p>O takvim günü giren ve çıkan para; gelirle eşit olmayabilir.</p>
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
          </ContentCard>
          {(staff.data?.length ?? 0) > 0 && (
            <FormGrid>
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
            </FormGrid>
          )}
          <Alert tone="info">
            {`Kapanan güne kayıt yazılmaz ve gün yeniden açılmaz; ${shown} için düzeltme bugüne yazılır.`}
          </Alert>
        </>
      )}
    </NewRecordPage>
  );
};

/** The days closed, each with its report to print again. */
const ClosedDaysPage = (): ReactElement => {
  const { call, print } = useEngine();
  const [search, setSearch] = useTabState("search", "");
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
      <OpenedTable<ClosedDay>
        label="Kapanan günler"
        rows={rows}
        getRowKey={(row) => row.id}
        onRowActivate={(row) =>
          print({ output: "audit-report", record: row.id })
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
    const read = await call<DayToClose | null>("nightaudit.read");
    return {
      read,
      till:
        (read?.openTill ?? null) === null
          ? null
          : ((await call<{ tills: readonly Till[] }>("treasury.session.read"))
              .tills[0] ?? null),
    };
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
        <CloseDayForm
          key={read.day}
          read={read}
          till={load.data?.till ?? null}
          onNext={load.reload}
          onStale={load.reload}
          loads={[load]}
        />
      )}
    </PatternState>
  );
};

/** Günü kapat; with no day to close, or read-only, the days closed before. */
const CloseDayPage = (): ReactElement =>
  useReadOnly() === null ? <CloseDay /> : <ClosedDaysPage />;

export { ClosedDaysPage, CloseDayPage };
