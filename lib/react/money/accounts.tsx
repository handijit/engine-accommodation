import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  ContentCard,
  Reference,
  TableCard,
  useNavigation,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import { invoiceColumns } from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import {
  FOLIO_KINDS,
  FOLIO_STATE_TONES,
  FOLIO_STATES,
  MOVEMENT_KINDS,
  PAYMENT_WAYS,
} from "@handijitcom/engine-accommodation";
import {
  ChipGroup,
  Combobox,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  StatusBadge,
  toast,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  amountText,
  DayField,
  dayText,
  Fact,
  Facts,
  labelIn,
  LeftText,
  METHOD_OF,
  MoneyField,
  moneyText,
  TextField,
  useOpen,
} from "../kit";
import { listTab, TabbedList } from "../parts/list";
import type { AccountsTab, Route } from "../routes";
import { CollectAny, MethodField, PayDialog } from "./collect";
import { PaymentDialog } from "./payment";
import type { Account } from "./types";
import { readOnlyAs } from "../parts/record-table";

type PaymentRow = {
  readonly id: string;
  readonly number: string | null;
  readonly date: string;
  readonly guest: string | null;
  readonly party_name: string | null;
  readonly movement_kind: string;
  readonly method: string | null;
  readonly description: string | null;
  readonly amount: number;
  readonly is_taken_back: boolean;
};
type InvoiceRow = SalesInvoiceRow & {
  readonly guest: string | null;
  readonly reference: string | null;
};

/** The columns of accounts; the closed ones say the day they are paid in. */
const accountColumns = (isClosed: boolean): DataTableColumn<Account>[] =>
  readOnlyAs("computed", [
    {
      key: "title",
      label: "Hesap",
      isAlwaysVisible: true,
      render: (row) => row.title,
    },
    { key: "rooms", label: "Oda", render: (row) => row.rooms ?? "–" },
    {
      key: "charged",
      label: "Toplam",
      isMoney: true,
      render: (row) => amountText(row.charged),
    },
    {
      key: "paid",
      label: "Ödenen",
      isMoney: true,
      render: (row) => amountText(row.paid),
    },
    {
      key: "left",
      label: "Kalan",
      isMoney: true,
      isAlwaysVisible: true,
      render: (row) => <LeftText kurus={row.left} />,
    },
    ...(isClosed
      ? [
          {
            key: "state",
            label: "Durum",
            render: (row: Account) => (
              <StatusBadge tone={FOLIO_STATE_TONES[row.state] ?? "neutral"}>
                {labelIn(FOLIO_STATES, row.state) ?? ""}
              </StatusBadge>
            ),
          },
          {
            key: "due",
            label: "Ödeme tarihi",
            render: (row: Account) => dayText(row.due_on) ?? "–",
          },
        ]
      : []),
    {
      key: "party",
      label: "Kim ödüyor",
      render: (row) =>
        row.folio_kind === "guest"
          ? row.party_name
          : `${row.party_name} · ${labelIn(FOLIO_KINDS, row.folio_kind) ?? ""}`,
    },
    {
      key: "opened",
      label: "Açılış",
      render: (row) => formatDay(row.opened_on),
    },
    {
      key: "booking",
      label: "Rezervasyon no",
      render: (row) => row.booking_code,
    },
    { key: "code", label: "Hesap no", render: (row) => row.code },
  ]);

const PAYMENT_COLUMNS: DataTableColumn<PaymentRow>[] = readOnlyAs("final", [
  {
    key: "party",
    label: "Kim",
    isAlwaysVisible: true,
    // The first column opens the row's own receipt; who paid is opened from there.
    render: (row) => row.party_name ?? "–",
  },
  {
    key: "description",
    label: "Açıklama",
    render: (row) => row.description || "–",
  },
  {
    key: "amount",
    label: "Tutar",
    isMoney: true,
    isAlwaysVisible: true,
    render: (row) => moneyText(row.amount),
  },
  {
    key: "method",
    label: "Ödeme türü",
    render: (row) => labelIn(PAYMENT_WAYS, row.method) ?? "–",
  },
  {
    key: "kind",
    label: "Tür",
    render: (row) =>
      row.is_taken_back ? (
        <StatusBadge tone="neutral">Geri alındı</StatusBadge>
      ) : (
        (labelIn(MOVEMENT_KINDS, row.movement_kind) ?? "–")
      ),
  },
  {
    key: "date",
    label: "Tarih",
    isAlwaysVisible: true,
    render: (row) => formatDay(row.date),
  },
  { key: "number", label: "Makbuz no", render: (row) => row.number ?? "–" },
]);

/** The invoices' columns: the package's, the name opening the card. */
const useInvoiceColumns = (): DataTableColumn<InvoiceRow>[] => {
  const open = useOpen();
  return readOnlyAs("final", invoiceColumns<InvoiceRow>()).map((column) => ({
    ...column,
    // The list comes in its own order; no heading sorts it.
    isSortable: false,
    ...(column.key === "party_name"
      ? {
          render: (row: InvoiceRow) => (
            <Reference
              text={row.party_name}
              onOpen={open("guest", row.guest)}
            />
          ),
        }
      : {}),
  }));
};

type Dialog = "book" | "collect" | "pay";

/** Kasada ve bankada ne var. */
const Balances = ({ round }: { readonly round: number }): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(
    () => call<{ cash: number; bank: number }>("billing.balances"),
    [round]
  );
  return (
    <p data-testid="till-balances">
      {load.data === null
        ? ""
        : `Kasada ${moneyText(load.data.cash) ?? ""} · Bankada ${moneyText(load.data.bank) ?? ""}`}
    </p>
  );
};

/** Hesaplar ve kasa: who owes what, the invoices, the money that moved and the day end. */
const AccountsPage = ({
  tab = "open",
  hasClosing,
}: {
  /** The house closes its days. */
  readonly hasClosing: boolean;
  readonly tab?: AccountsTab;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const invoices = useInvoiceColumns();
  const [round, setRound] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [movement, setMovement] = useState<string | null>(null);
  const collect = { label: "Tahsil et", onClick: () => setDialog("collect") };
  const changed = (): void => {
    setDialog(null);
    setMovement(null);
    setRound(round + 1);
  };
  const accounts = (
    id: "closed" | "open",
    label: string,
    state: readonly string[],
    empty: { readonly title: string; readonly description: string }
  ) =>
    listTab<Account>({
      id,
      label,
      channel: "folio.folio",
      filters: { state },
      sort: { field: "opened_on", direction: "desc" },
      noun: "hesap",
      placeholder: "Ad, oda, hesap no ya da rezervasyon no",
      columns: accountColumns(id === "closed"),
      totals: ({ charged, left, paid }) =>
        `Toplam ${moneyText(charged) ?? ""} · ödenen ${moneyText(paid) ?? ""} · kalan ${moneyText(left) ?? ""}`,
      onOpen: (row) => navigation.navigate({ view: "account", id: row.id }),
      empty,
    });
  return (
    <>
      <TabbedList
        title="Hesaplar ve kasa"
        tab={tab}
        onTab={(id) =>
          navigation.replace({ view: "accounts", tab: id as AccountsTab })
        }
        round={round}
        primaryAction={
          tab === "till"
            ? {
                label: "Gün sonu",
                onClick: () => navigation.navigate({ view: "day-end" }),
              }
            : collect
        }
        moreActions={[
          {
            id: "pay",
            label: "Ödeme yap",
            isWrite: true,
            onSelect: () => setDialog("pay"),
          },
          {
            id: "book",
            label: "Yeni gider ya da gelir",
            isWrite: true,
            onSelect: () => setDialog("book"),
          },
          {
            id: "day-end",
            label: "Gün sonu",
            onSelect: () => navigation.navigate({ view: "day-end" }),
          },
          {
            id: "day-ends",
            label: "Geçmiş gün sonları",
            onSelect: () => navigation.navigate({ view: "day-ends" }),
          },
          ...(hasClosing
            ? [
                {
                  id: "close-day",
                  label: "Günü kapat",
                  onSelect: () => navigation.navigate({ view: "close-day" }),
                },
                {
                  id: "closed-days",
                  label: "Kapanan günler",
                  onSelect: () => navigation.navigate({ view: "closed-days" }),
                },
              ]
            : []),
        ]}
        tabs={[
          accounts("open", "Açık hesaplar", ["open"], {
            title: "Açık hesap yok.",
            description:
              "Kapora alınınca ya da misafir girince rezervasyonun hesabı kendiliğinden açılır.",
          }),
          accounts("closed", "Kapalı", ["waiting", "overdue", "paid"], {
            title: "Kapanmış hesap yok.",
            description:
              "Çıkışta ödenen hesaplar ve firmadan beklenenler burada durur.",
          }),
          listTab<InvoiceRow>({
            id: "invoices",
            label: "Faturalar",
            channel: "billing.invoice",
            noun: "fatura",
            placeholder: "Fatura no ya da ad",
            columns: invoices,
            onOpen: (row) =>
              navigation.navigate({ view: "invoice", id: row.id }),
            empty: {
              title: "Henüz fatura yok.",
              description: "Hesap kapanırken faturasının taslağı hazırlanır.",
            },
          }),
          listTab<PaymentRow>({
            id: "till",
            label: "Kasa",
            channel: "billing.payment",
            noun: "hareket",
            placeholder: "Makbuz no ya da ad",
            columns: PAYMENT_COLUMNS,
            onOpen: (row) => setMovement(row.id),
            hint: "Satıra tıklayınca makbuzu açılır; yanlışsa oradan geri alınır",
            above: <Balances round={round} />,
            empty: {
              title: "Kasada henüz hareket yok.",
              description: "Tahsilat, ödeme ve giderlerin hepsi burada durur.",
              action: collect,
            },
          }),
        ]}
        panels={[
          {
            id: "book",
            label: "Gelir-gider defteri",
            content: <Book round={round} />,
            primaryAction: {
              label: "Yeni gider ya da gelir",
              onClick: () => setDialog("book"),
            },
          },
        ]}
        testId="accounts"
      />
      {dialog === "collect" && (
        <CollectAny onClose={() => setDialog(null)} onCollected={changed} />
      )}
      {dialog === "pay" && (
        <PayDialog onClose={() => setDialog(null)} onPaid={changed} />
      )}
      {dialog === "book" && (
        <BookDialog onClose={() => setDialog(null)} onSaved={changed} />
      )}
      {movement !== null && (
        <PaymentDialog
          movement={movement}
          onClose={() => setMovement(null)}
          onChanged={changed}
        />
      )}
    </>
  );
};

type BookRow = {
  readonly way: "in" | "out";
  readonly name: string;
  readonly total: number;
  readonly count: number;
};

/** Gelir-gider defteri: what came in and went out between two days, by its kind. */
const Book = ({ round }: { readonly round: number }): ReactElement => {
  const { call } = useEngine();
  const today = todayIso();
  const [range, setRange] = useState({
    from: `${today.slice(0, 8)}01`,
    to: today,
  });
  const isWhole = range.from !== "" && range.to >= range.from;
  const load = useLoad(
    () =>
      isWhole
        ? call<{
            rows: readonly BookRow[];
            income: number;
            expense: number;
            net: number;
          }>("billing.book.read", range)
        : Promise.resolve(null),
    [range.from, range.to, round]
  );
  return (
    <>
      <ContentCard title="Dönem">
        <FormGrid>
          {(
            [
              ["from", "İlk gün"],
              ["to", "Son gün"],
            ] as const
          ).map(([field, label]) => (
            <FormGridItem key={field} span={6}>
              <Field
                label={label}
                error={
                  field === "to" && !isWhole
                    ? "Son gün ilk günden önce olamaz."
                    : undefined
                }
              >
                {(props) => (
                  <DateField
                    {...props}
                    value={range[field]}
                    onChange={(event) =>
                      setRange({ ...range, [field]: event.target.value })
                    }
                  />
                )}
              </Field>
            </FormGridItem>
          ))}
          <FormGridItem span={12}>
            <Facts>
              <Fact label="Giren">{moneyText(load.data?.income)}</Fact>
              <Fact label="Çıkan">{moneyText(load.data?.expense)}</Fact>
              <Fact label="Kalan">{moneyText(load.data?.net)}</Fact>
            </Facts>
          </FormGridItem>
        </FormGrid>
      </ContentCard>
      <TableCard title="Türlerine göre">
        <DataTable<BookRow>
          label="Türlerine göre"
          rows={load.data?.rows ?? []}
          getRowKey={({ way, name }) => `${way}:${name}`}
          emptyMessage="Bu günlerde para girip çıkmadı."
          columns={readOnlyAs("computed", [
            {
              key: "name",
              label: "Tür",
              isAlwaysVisible: true,
              render: (row) => row.name,
            },
            {
              key: "count",
              label: "Hareket",
              isNumeric: true,
              render: (row) => row.count,
            },
            {
              key: "in",
              label: "Giren",
              isMoney: true,
              isAlwaysVisible: true,
              render: (row) => (row.way === "in" ? moneyText(row.total) : ""),
            },
            {
              key: "out",
              label: "Çıkan",
              isMoney: true,
              isAlwaysVisible: true,
              render: (row) => (row.way === "out" ? moneyText(-row.total) : ""),
            },
          ])}
        />
      </TableCard>
    </>
  );
};

/** Yeni gider ya da gelir: money that is of no guest. */
const BookDialog = ({
  onClose,
  onSaved,
}: {
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const categories = useLoad(
    () =>
      call<Readonly<Record<"expense" | "income", readonly string[]>>>(
        "billing.book.categories"
      ),
    []
  );
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const [category, setCategory] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<"cash" | "transfer">("cash");
  const [note, setNote] = useState("");
  const [today] = useState(() => todayIso());
  const [date, setDate] = useState<string | null>(today);
  const save = useFormSave(["category", "amount", "method", "note", "date"]);
  const accept = useAccept();
  const known = categories.data?.[kind] ?? [];
  const own = typed.trim();
  // A name that is not on the list is offered as a new one: it is kept once it is used.
  const names = [
    ...known,
    ...[category, own].filter(
      (name): name is string =>
        name !== null &&
        name !== "" &&
        !known.some(
          (each) =>
            each.toLocaleLowerCase("tr") === name.toLocaleLowerCase("tr")
        )
    ),
  ].filter(
    (name, index, all) =>
      all.indexOf(name) === index &&
      name.toLocaleLowerCase("tr").includes(own.toLocaleLowerCase("tr"))
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Yeni gider ya da gelir"
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={
        category !== null || amount !== null || note !== "" || date !== today
      }
      error={save.error}
      onSubmit={async () => {
        const entry = {
          kind,
          category: category ?? "",
          amount: amount ?? 0,
          method: METHOD_OF[method],
          note,
          date,
        };
        const isDone = await save.run(
          () =>
            accept(entry, (yes) =>
              call("billing.book.add", { ...entry, ...yes })
            ),
          date === null ? [{ field: "date", message: "Tarihini yazın." }] : []
        );
        if (!isDone) return;
        toast.success(
          `${formatMoney((amount ?? 0) as never)} ${kind === "expense" ? "gider" : "gelir"} yazıldı.`
        );
        onSaved();
      }}
      size="compact"
      testId="book-dialog"
      reads={[categories]}
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Yönü">
            {({ id }) => (
              <ChipGroup<"expense" | "income">
                id={id}
                label="Yönü"
                options={[
                  { value: "expense", label: "Gider" },
                  { value: "income", label: "Gelir" },
                ]}
                value={kind}
                onChange={(next) => {
                  if (next === null) return;
                  setKind(next);
                  setCategory(null);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="Türü"
            isRequired
            hint="Listede yoksa adını yazıp seçin."
            error={save.fieldError("category")}
          >
            {({ id, ...aria }) => (
              <Combobox<string>
                {...aria}
                id={id}
                label="Türü"
                options={names.map((name) => ({ value: name, label: name }))}
                value={category}
                onChange={setCategory}
                onSearch={setTyped}
                labels={{
                  placeholder: "Seçin",
                  searchPlaceholder: "Tür adı",
                  emptyMessage: "Bulunamadı.",
                  clearLabel: "Seçimi kaldır",
                }}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            isRequired
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MethodField
            value={method}
            methods={["cash", "transfer"]}
            onChange={(way) => setMethod(way === "cash" ? "cash" : "transfer")}
            error={save.fieldError("method")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <DayField
            label="Tarih"
            value={date}
            onChange={setDate}
            error={save.fieldError("date")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <TextField
            label="Açıklama"
            value={note}
            onChange={setNote}
            error={save.fieldError("note")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { AccountsPage };
