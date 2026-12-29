import { formatDay, formatMoney, todayIso } from "@handijitcom/app-kit";
import type { Period } from "@handijitcom/app-kit";
import {
  AccountState,
  ContentCard,
  RecordPage,
  StatementTable,
  TableCard,
  useAccountStatus,
  useNavigation,
  useShellNavigate,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { StatementRow } from "@handijitcom/app-kit/react";
import {
  PhoneWithMessage,
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  FORM_FIELDS,
  GUEST_KINDS,
  NATIONALITIES,
  PREFERENCE_FIELDS,
} from "@handijitcom/engine-accommodation";
import {
  Alert,
  DataTable,
  formatPhone,
  FormGrid,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { bookingColumns, isBookingClosed } from "../booking/columns";
import { useBookingCells } from "../booking/discount";
import { useHouse } from "../booking/house";
import type { Booking } from "../booking/types";
import { AskFirst } from "../dialogs/confirm";
import { MergeDialog, useUnmerge } from "../dialogs/guest";
import type { Merged } from "../dialogs/guest";
import { Message } from "../dialogs/message";
import { act, dayText, Fact, labelIn, useLanding, useOpen } from "../kit";
import type { Named } from "../kit";
import { HandDebtDialog } from "../money/charge";
import { CollectFor, PayDialog } from "../money/collect";
import { PaymentDialog } from "../money/payment";
import { filesTab } from "../parts/files";
import { RemindersCard } from "../parts/reminders";
import { Related } from "../parts/related";
import type { Route } from "../routes";
import { contractColumns } from "./contracts";
import type { Contract } from "./contracts";
import { readOnlyAs } from "../parts/record-table";

type PreferenceField = keyof typeof PREFERENCE_FIELDS;
type Guest = Readonly<Record<PreferenceField, string | null>> & {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly nationality: string | null;
  readonly birth_date: string | null;
  readonly tax_number: string | null;
  readonly tax_office: string | null;
  readonly address: string | null;
  readonly district: string | null;
  readonly city: string | null;
  readonly blacklisted: boolean;
  readonly deposit_required: boolean;
  readonly last_stay: string | null;
};
type Debt = {
  readonly movement: string;
  readonly label: string;
  readonly date: string;
  readonly open: number;
  readonly dueOn: string | null;
  readonly isOverdue: boolean;
};
/** `party.account.state`. */
type Account = {
  readonly balance: number;
  readonly dueDate: string | null;
  readonly debts: readonly Debt[];
};

/** A row of `party.account.statement`: what it is of, by the kind of its record. */
type StatementLine = Omit<StatementRow, "about" | "document"> & {
  readonly no: string;
  readonly document: string;
  readonly documentId: string;
  readonly about: {
    readonly label: string;
    readonly documentId: string;
  } | null;
};
/** What a row of the statement opens over it: money that moved, or a debt written by hand. */
type Opened = { readonly kind: "charge" | "money"; readonly id: string };

type Dialog =
  | "charge"
  | "collect"
  | "edit"
  | "merge"
  | "message"
  | "pay"
  | "preferences"
  | "remove"
  | "unmerge";

/** Misafir: the card, what they like, their bookings and the account. */
const GuestPage = ({
  id,
  tab = "summary",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, has, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const openFromNotice = useShellNavigate<Route>();
  const land = useLanding();
  const house = useHouse();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const [guest, account, merged] = await Promise.all([
      call<Guest>("party.account:get", id),
      call<Account>("party.account.state", { guest: id }),
      call<Merged | null>("party.duplicates.merged", { guest: id }),
    ]);
    return { guest, account, merged };
  }, [id, round]);
  const guest = load.data?.guest ?? null;
  const merged = load.data?.merged ?? null;
  const unmerge = useUnmerge();
  const balance = {
    balance: load.data?.account.balance ?? 0,
    dueDate: load.data?.account.dueDate ?? null,
    today: todayIso(),
  };
  const status = useAccountStatus(balance);
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const book = (): void =>
    navigation.navigate({ view: "booking-new", start: { guest: id } });
  return (
    <>
      <RecordPage
        title={guest?.name ?? term("guest")}
        {...(guest === null
          ? {}
          : {
              status: guest.blacklisted
                ? { label: "Kara listede", tone: "danger" as const }
                : status,
              meta: [
                labelIn(GUEST_KINDS, guest.kind),
                guest.phone === null ? null : formatPhone(guest.phone),
                guest.last_stay === null
                  ? null
                  : `son konaklama ${formatDay(guest.last_stay)}`,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: term("guest.plural"),
          onClick: () => navigation.navigate({ view: "guests" }),
        }}
        {...(guest === null || guest.kind === "supplier"
          ? {}
          : {
              nextStep: {
                label: "Yeni rezervasyon",
                isWrite: true,
                onClick: book,
              },
            })}
        actions={[
          {
            id: "collect",
            label: "Tahsil et",
            isWrite: true,
            onSelect: () => setDialog("collect"),
          },
          ...(balance.balance < 0
            ? [
                {
                  id: "pay",
                  label: "Ödeme yap",
                  isWrite: true,
                  onSelect: () => setDialog("pay"),
                },
              ]
            : []),
          {
            id: "charge",
            label: "Borç yaz",
            isWrite: true,
            onSelect: () => setDialog("charge"),
          },
          {
            id: "edit",
            label: "Düzenle",
            isWrite: true,
            onSelect: () => setDialog("edit"),
          },
          {
            id: "preferences",
            label: "Tercihleri yaz",
            isWrite: true,
            onSelect: () => setDialog("preferences"),
          },
          {
            id: "privacy",
            label: "Aydınlatma metnini yazdır",
            onSelect: () => print({ output: "privacy-notice", record: id }),
          },
          {
            id: "merge",
            label: "Aynı kişiyi birleştir",
            isWrite: true,
            onSelect: () => setDialog("merge"),
          },
          ...(merged === null
            ? []
            : [
                {
                  id: "unmerge",
                  label: "Birleştirmeyi geri al",
                  isWrite: true,
                  onSelect: () => setDialog("unmerge"),
                },
              ]),
          {
            id: "remove",
            label: "Sil",
            isDanger: true,
            isWrite: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "guest", id, tab: next })
        }
        isLoading={load.isLoading && guest === null}
        error={load.error}
        onRetry={load.reload}
        testId="guest"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              guest === null ? null : (
                <>
                  {guest.blacklisted && (
                    <Alert tone="danger" title="Kara listede">
                      Rezervasyonda ve girişte uyarı görünür; iş durmaz.
                    </Alert>
                  )}
                  <ContentCard title="Hesap" testId="guest-balance">
                    <AccountState balance={balance} />
                  </ContentCard>
                  <ContentCard
                    title="Bilgiler"
                    actions={
                      <WriteButton
                        type="button"
                        variant={UIVariant.SECONDARY}
                        size={UISize.XSMALL}
                        onClick={() => setDialog("edit")}
                      >
                        Bilgileri düzenle
                      </WriteButton>
                    }
                  >
                    <FormGrid>
                      <Fact label="Telefon">
                        {guest.phone === null ? null : (
                          <PhoneWithMessage
                            phone={guest.phone}
                            onWrite={() => setDialog("message")}
                          />
                        )}
                      </Fact>
                      <Fact label="E-posta">{guest.email}</Fact>
                      <Fact label="Uyruk">
                        {labelIn(NATIONALITIES, guest.nationality)}
                      </Fact>
                      <Fact label="Doğum tarihi">
                        {dayText(guest.birth_date)}
                      </Fact>
                      <Fact label="Vergi ya da T.C. kimlik no">
                        {guest.tax_number}
                      </Fact>
                      <Fact label="Vergi dairesi">{guest.tax_office}</Fact>
                      <Fact label="Adres" span={6}>
                        {[guest.address, guest.district, guest.city]
                          .filter(Boolean)
                          .join(", ") || null}
                      </Fact>
                      <Fact label="Kapora">
                        {guest.deposit_required ? "Zorunlu" : "İstenmez"}
                      </Fact>
                    </FormGrid>
                  </ContentCard>
                  {has("messaging") && <RemindersCard of={{ guest: id }} />}
                  <ContentCard
                    title="Tercihler"
                    actions={
                      <WriteButton
                        type="button"
                        variant={UIVariant.SECONDARY}
                        size={UISize.XSMALL}
                        onClick={() => setDialog("preferences")}
                      >
                        Tercihleri düzenle
                      </WriteButton>
                    }
                  >
                    <FormGrid>
                      {(
                        Object.entries(PREFERENCE_FIELDS) as [
                          PreferenceField,
                          string,
                        ][]
                      ).map(([field, label]) => (
                        <Fact key={field} label={label} span={6}>
                          {guest[field]}
                        </Fact>
                      ))}
                    </FormGrid>
                  </ContentCard>
                </>
              ),
          },
          {
            id: "bookings",
            label: term("booking.plural"),
            frame: "cards",
            content: (
              <Related<Booking>
                title={term("booking.plural")}
                channel="bookings.booking"
                sort={{ field: "arrival_on", direction: "desc" }}
                filters={{ guest: [id] }}
                columns={bookingColumns({ isOfGuest: true })}
                isClosed={isBookingClosed}
                useCells={useBookingCells}
                noun="rezervasyon"
                empty="Henüz rezervasyonu yok."
                onOpen={(row) =>
                  navigation.navigate({ view: "booking", id: row.id })
                }
              />
            ),
          },
          ...(guest?.kind === "agency" && house?.hasAgencies === true
            ? [
                {
                  id: "contracts",
                  label: "Kontratlar",
                  frame: "cards" as const,
                  content: (
                    <Related<Contract>
                      title="Kontratlar"
                      channel="agency.contract"
                      filters={{ account: [id] }}
                      columns={contractColumns({ isOfAgency: true })}
                      noun="kontrat"
                      empty="Henüz kontratı yok; Fiyatlar › Acenta kontratları'ndan ekleyin."
                      onOpen={(row) =>
                        navigation.navigate({ view: "contract", id: row.id })
                      }
                    />
                  ),
                },
              ]
            : []),
          {
            id: "account",
            label: "Hesap",
            frame: "cards",
            content: (
              <AccountTab
                guest={{ id, name: guest?.name ?? "" }}
                round={round}
                isSupplier={guest?.kind === "supplier"}
                debts={load.data?.account.debts ?? []}
                onChanged={changed}
              />
            ),
          },
          ...(has("attachments") ? [filesTab("party.account", id)] : []),
        ]}
      />
      {guest === null || dialog === null ? null : dialog === "edit" ||
        dialog === "preferences" ? (
        <ProgramRecordDialog
          record="guest"
          row={guest}
          fields={
            dialog === "edit"
              ? FORM_FIELDS.guestCard
              : FORM_FIELDS.guestPreferences
          }
          title={dialog === "edit" ? guest.name : `Tercihler · ${guest.name}`}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog === "charge" ? (
        <HandDebtDialog guest={guest} onClose={close} onDone={changed} />
      ) : dialog === "collect" ? (
        <CollectFor
          to={{ guest: id }}
          name={guest.name}
          suggested={Math.max(0, balance.balance)}
          onClose={close}
          onCollected={changed}
        />
      ) : dialog === "pay" ? (
        <PayDialog
          guest={guest}
          suggested={-balance.balance}
          onClose={close}
          onPaid={changed}
        />
      ) : dialog === "message" ? (
        <Message
          to={{ name: guest.name, phone: guest.phone, asks: [] }}
          onClose={close}
        />
      ) : dialog === "unmerge" && merged !== null ? (
        <AskFirst
          title="Birleştirme geri alınsın mı?"
          description={`${merged.name} yeniden açılır; kendi rezervasyonları, konaklamaları, belgeleri ve hesabı ona döner.`}
          confirmLabel="Birleştirmeyi geri al"
          isDanger={false}
          onClose={close}
          onConfirm={async () => {
            await unmerge(merged);
            changed();
          }}
        />
      ) : dialog === "merge" ? (
        <MergeDialog
          keep={{ id, name: guest.name }}
          phone={guest.phone}
          onClose={close}
          onMerged={changed}
        />
      ) : (
        <AskFirst
          title={`${guest.name} silinsin mi?`}
          description="Listeden kalkar. Rezervasyonu olan misafir silinmez."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={async () => {
            const gone = await call<{ version: number }>(
              "party.account:remove",
              { id, version: guest.version }
            );
            land({ view: "guests" }, "replace");
            toast.success(`${guest.name} silindi.`, {
              action: {
                label: "Geri al",
                onClick: () =>
                  void act(async () => {
                    await call("party.account:restore", {
                      id,
                      version: gone.version,
                    });
                    openFromNotice({ view: "guest", id });
                  }),
              },
            });
          }}
        />
      )}
    </>
  );
};

/** Hesap: the open debts, and every movement in a range with its document. */
const AccountTab = ({
  guest,
  round,
  isSupplier,
  debts,
  onChanged,
}: {
  readonly guest: Named;
  /** Goes up with every change of the account: the statement is read again. */
  readonly round: number;
  /** Their statement says what they were paid. */
  readonly isSupplier: boolean;
  readonly debts: readonly Debt[];
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, print, excel } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const [range, setRange] = useTabState<Period | undefined>("range", undefined);
  const [opened, setOpened] = useState<Opened | null>(null);
  const days = {
    ...(range?.from ? { from: range.from } : {}),
    ...(range?.to ? { to: range.to } : {}),
  };
  const close = (): void => setOpened(null);
  const changed = (): void => {
    close();
    onChanged();
  };
  const statement = useLoad(
    () =>
      call<{ opening: number; rows: readonly StatementLine[] }>(
        "party.account.statement",
        { guest: guest.id, ...days }
      ),
    [guest.id, round, days.from, days.to]
  );
  const item = {
    output: "account-statement",
    record: guest.id,
    params: days,
  };
  /** What a row opens: the account of a stay, money that moved, a debt written by hand. */
  const opener = ({
    document,
    documentId: id,
  }: StatementLine): { onOpen?: () => void } =>
    document === "folio"
      ? { onOpen: () => navigation.navigate({ view: "account", id }) }
      : document === "charge"
        ? { onOpen: () => setOpened({ kind: "charge", id }) }
        : document === "collection" || document === "payment"
          ? { onOpen: () => setOpened({ kind: "money", id }) }
          : {};
  return (
    <>
      {debts.length > 0 && <DebtsCard debts={debts} />}
      <StatementTable
        isSupplier={isSupplier}
        aboutLabel="Rezervasyon"
        rows={(statement.data?.rows ?? []).map((line) => ({
          ...line,
          document: { label: line.no, ...opener(line) },
          about: line.about && {
            label: line.about.label,
            onOpen: open("booking", line.about.documentId),
          },
        }))}
        opening={statement.data?.opening ?? 0}
        range={range}
        onRangeChange={setRange}
        onPrint={() => print(item)}
        onExport={() => excel(item)}
        isLoading={statement.isLoading && statement.data === null}
        error={statement.error}
        onRetry={statement.reload}
      />
      {opened?.kind === "charge" && (
        <HandDebtDialog
          debt={opened.id}
          guest={guest}
          onClose={close}
          onDone={changed}
        />
      )}
      {opened?.kind === "money" && (
        <PaymentDialog
          movement={opened.id}
          onClose={close}
          onChanged={changed}
        />
      )}
    </>
  );
};

/** What is still owed, by its paper. */
const DebtsCard = ({
  debts,
}: {
  readonly debts: readonly Debt[];
}): ReactElement => (
  <TableCard title="Açık borçlar">
    <DataTable<Debt>
      label="Açık borçlar"
      rows={debts}
      getRowKey={(row) => row.movement}
      emptyMessage="Açık borcu yok."
      columns={readOnlyAs("computed", [
        {
          key: "label",
          label: "Belge",
          isAlwaysVisible: true,
          render: (row) => row.label,
        },
        { key: "date", label: "Tarih", render: (row) => formatDay(row.date) },
        {
          key: "due",
          label: "Ödeme tarihi",
          render: (row) =>
            row.isOverdue ? (
              <StatusBadge tone="danger">{formatDay(row.dueOn)}</StatusBadge>
            ) : (
              (dayText(row.dueOn) ?? "–")
            ),
        },
        {
          key: "open",
          label: "Kalan",
          isMoney: true,
          render: (row) => formatMoney(row.open as never),
        },
      ])}
    />
  </TableCard>
);

export { GuestPage };
