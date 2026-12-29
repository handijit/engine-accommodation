import {
  DebtorsTable,
  formatBalance,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { DebtorRow } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { GUEST_KINDS, NATIONALITIES } from "@handijitcom/engine-accommodation";
import { formatPhone, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { NewGuestDialog } from "../dialogs/guest";
import { dayText, labelIn } from "../kit";
import { listTab, TabbedList } from "../parts/list";
import type { ListTab } from "../parts/list";
import type { GuestsTab, Route } from "../routes";

/** A guest as the program lists them (`party.account:list`). */
type GuestRow = {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly phone: string | null;
  readonly balance: number | null;
  readonly last_stay: string | null;
  readonly last_room: string | null;
  /** The bookings they stayed by. */
  readonly stays: number;
  readonly nationality: string | null;
  readonly city: string | null;
  readonly tax_number: string | null;
  readonly blacklisted: boolean;
};
/** A row of `party.account.debtors`. */
type Debtor = Omit<DebtorRow, "account"> & {
  readonly id: string;
  readonly guest: string;
};

/** What tells a card of each tab apart: a tab of one kind does not repeat it on every row. */
const columnsOf = (tab: GuestsTab): readonly DataTableColumn<GuestRow>[] => {
  const isMixed = tab === "all" || tab === "blacklisted";
  const isBusiness = tab === "company" || tab === "agency";
  return [
    {
      key: "name",
      label: "Ad",
      isAlwaysVisible: true,
      render: (row) => row.name,
    },
    {
      key: "balance",
      label: "Hesap",
      isNumeric: true,
      render: (row) =>
        (row.balance ?? 0) === 0 ? (
          "–"
        ) : (
          <strong>{formatBalance(row.balance ?? 0)}</strong>
        ),
    },
    {
      key: "phone",
      label: "Telefon",
      render: (row) => (row.phone === null ? "–" : formatPhone(row.phone)),
    },
    {
      key: "last_stay",
      label: "Son konaklama",
      render: (row) => dayText(row.last_stay) ?? "–",
    },
    {
      key: "last_room",
      label: "Son oda",
      render: (row) => row.last_room ?? "–",
    },
    {
      key: "stays",
      label: "Konaklama",
      isNumeric: true,
      render: (row) => (row.stays === 0 ? "–" : row.stays),
    },
    ...(isMixed
      ? [
          {
            key: "kind",
            label: "Tür",
            render: (row: GuestRow) => labelIn(GUEST_KINDS, row.kind) ?? "–",
          },
        ]
      : []),
    isBusiness
      ? {
          key: "tax_number",
          label: "Vergi no",
          render: (row: GuestRow) => row.tax_number ?? "–",
        }
      : {
          key: "nationality",
          label: "Uyruk",
          render: (row: GuestRow) =>
            labelIn(NATIONALITIES, row.nationality) ?? "–",
        },
    { key: "city", label: "Şehir", render: (row) => row.city ?? "–" },
    ...(tab === "blacklisted"
      ? []
      : [
          {
            key: "blacklisted",
            label: "Kara listede",
            render: (row: GuestRow) =>
              row.blacklisted ? (
                <StatusBadge tone="danger">Evet</StatusBadge>
              ) : (
                "Hayır"
              ),
          },
        ]),
  ];
};

const IMPORT =
  "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.";

/** Misafirler: the cards of guests, companies and agencies, and who owes. */
const GuestsPage = ({
  tab = "person",
  isAdding: isAsked = false,
}: {
  readonly tab?: GuestsTab;
  readonly isAdding?: boolean;
}): ReactElement => {
  const { term, lower } = useEngine();
  const navigation = useNavigation<Route>();
  const [isAdding, setAdding] = useState(false);
  const kind = tab === "company" || tab === "agency" ? tab : "guest";
  const add = {
    label: `Yeni ${kind === "guest" ? lower("guest") : (labelIn(GUEST_KINDS, kind) ?? "").toLocaleLowerCase("tr-TR")}`,
    onClick: () => setAdding(true),
  };
  const cards = (
    id: GuestsTab,
    label: string,
    filters: Readonly<Record<string, unknown>>,
    title: string,
    description: string
  ): ListTab =>
    listTab<GuestRow>({
      id,
      label,
      channel: "party.account",
      filters,
      noun: "kayıt",
      placeholder: "Ad, telefon ya da vergi no",
      columns: columnsOf(id),
      onOpen: (row) => navigation.navigate({ view: "guest", id: row.id }),
      empty: {
        title,
        description,
        ...(id === "blacklisted" ? {} : { action: add }),
      },
    });
  return (
    <>
      <TabbedList
        title={term("guest.plural")}
        tab={tab}
        onTab={(id) =>
          navigation.replace({ view: "guests", tab: id as GuestsTab })
        }
        primaryAction={add}
        tabs={[
          cards(
            "person",
            term("guest.plural"),
            { kind: ["guest"] },
            "Henüz misafir yok.",
            `Kayıt ilk girişte kendiliğinden açılır. ${IMPORT}`
          ),
          cards(
            "company",
            "Firmalar",
            { kind: ["company"] },
            "Henüz firma yok.",
            "Çalışanlarını size gönderen firmalar burada durur."
          ),
          cards(
            "agency",
            "Acentalar",
            { kind: ["agency"] },
            "Henüz acenta yok.",
            "Misafir gönderen acentalar burada durur."
          ),
          listTab<Debtor>({
            id: "debtors",
            label: "Borçlular",
            channel: "party.account.debtors",
            idOf: ({ guest }) => guest,
            noun: "kayıt",
            placeholder: "Ad, telefon ya da vergi no",
            columns: [],
            body: (rows) => (
              <DebtorsTable
                rows={rows.map((row) => ({ ...row, account: row.guest }))}
                onOpen={(id) =>
                  navigation.navigate({ view: "guest", id, tab: "account" })
                }
              />
            ),
            empty: {
              title: "Borçlu yok.",
              description:
                "Borcu olanlar burada, en eski borç önde listelenir.",
            },
          }),
          cards(
            "blacklisted",
            "Kara liste",
            { blacklisted: true },
            "Kara listede kimse yok.",
            "Dikkat edilecek misafiri kendi sayfasında işaretleyin."
          ),
          cards("all", "Tümü", {}, "Henüz kayıt yok.", IMPORT),
        ]}
        testId="guests"
      />
      {(isAdding || isAsked) && (
        <NewGuestDialog
          kind={kind}
          onClose={() => {
            setAdding(false);
            // Coming back to the tab later does not open the form again.
            if (isAsked) navigation.replace({ view: "guests", tab });
          }}
        />
      )}
    </>
  );
};

export { GuestsPage };
