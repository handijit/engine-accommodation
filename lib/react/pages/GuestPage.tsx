import { formatDay, formatMoney, todayIso } from "@handijitcom/app-kit";
import {
  AccountState,
  ContentCard,
  RecordPage,
  TableCard,
  useAccountStatus,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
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

import { bookingColumns } from "../booking/columns";
import type { Booking } from "../booking/types";
import { AskFirst } from "../dialogs/confirm";
import { MergeDialog } from "../dialogs/guest";
import { Message } from "../dialogs/message";
import { act, dayText, Fact, labelIn } from "../kit";
import { Related } from "../parts/related";
import type { Route } from "../routes";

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

type Dialog = "edit" | "merge" | "message" | "preferences" | "remove";

/** Misafir: the card, what they like, their bookings and the account. */
const GuestPage = ({
  id,
  tab = "summary",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const [guest, account] = await Promise.all([
      call<Guest>("party.account:get", id),
      call<Account>("party.account.state", { guest: id }),
    ]);
    return { guest, account };
  }, [id, round]);
  const guest = load.data?.guest ?? null;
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
            id: "merge",
            label: "Aynı kişiyi birleştir",
            isWrite: true,
            onSelect: () => setDialog("merge"),
          },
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
                filters={{ guest: [id] }}
                columns={bookingColumns({ isOfGuest: true })}
                noun="rezervasyon"
                empty="Henüz rezervasyonu yok."
                onOpen={(row) =>
                  navigation.navigate({ view: "booking", id: row.id })
                }
              />
            ),
          },
          {
            id: "account",
            label: "Hesap",
            frame: "cards",
            content: <DebtsCard debts={load.data?.account.debts ?? []} />,
          },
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
      ) : dialog === "message" ? (
        <Message
          to={{ name: guest.name, phone: guest.phone, asks: [] }}
          onClose={close}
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
            navigation.navigate({ view: "guests" });
            toast.success(`${guest.name} silindi.`, {
              action: {
                label: "Geri al",
                onClick: () =>
                  void act(async () => {
                    await call("party.account:restore", {
                      id,
                      version: gone.version,
                    });
                    navigation.navigate({ view: "guest", id });
                  }),
              },
            });
          }}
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
      columns={[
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
      ]}
    />
  </TableCard>
);

export { GuestPage };
