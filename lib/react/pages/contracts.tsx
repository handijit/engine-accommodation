import { formatDay, formatPct } from "@handijitcom/app-kit";
import type { FormRead } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  readAll,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  CONTRACT_STATE_TONES,
  CONTRACT_STATES,
  FORM_FIELDS,
  RATE_MODES,
} from "@handijitcom/engine-accommodation";
import { StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { GuestSelect, labelIn } from "../kit";
import type { Named, Option } from "../kit";
import { listTab } from "../parts/list";
import type { ListTab } from "../parts/list";

/** An agency's contract (`agency.contract`). */
type Contract = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly account: string;
  readonly agency: string;
  readonly name: string;
  readonly title: string;
  readonly starts_on: string;
  readonly ends_on: string;
  readonly rate_mode: string;
  readonly commission_pct: number | null;
  readonly release_days: number;
  readonly state: string;
};

/** "Net", or the share the agency keeps: "Komisyonlu, %15". */
const rateText = ({
  rate_mode: mode,
  commission_pct: share,
}: Contract): string =>
  [labelIn(RATE_MODES, mode), share === null ? null : formatPct(share as never)]
    .filter(Boolean)
    .join(", ");

const contractColumns = ({
  isOfAgency = false,
} = {}): readonly DataTableColumn<Contract>[] => [
  ...(isOfAgency
    ? []
    : [
        {
          key: "agency",
          readOnly: "page" as const,
          label: "Acenta",
          isAlwaysVisible: true,
          render: (row: Contract) => row.agency,
        },
      ]),
  {
    key: "name",
    readOnly: "page",
    label: "Kontrat",
    isAlwaysVisible: true,
    render: (row) => row.name,
  },
  {
    key: "starts_on",
    label: "İlk gece",
    render: (row) => formatDay(row.starts_on),
  },
  {
    key: "ends_on",
    label: "Son gece",
    render: (row) => formatDay(row.ends_on),
  },
  {
    key: "rate_mode",
    // With its share: one is not chosen without the other.
    readOnly: "page",
    label: "Fiyat türü",
    render: (row) => labelIn(RATE_MODES, row.rate_mode) ?? "–",
  },
  {
    key: "commission_pct",
    label: "Komisyon",
    isNumeric: true,
    render: ({ commission_pct: share }) =>
      share === null || share === 0 ? "–" : formatPct(share as never),
  },
  {
    key: "state",
    label: "Durum",
    render: (row) => <ContractState state={row.state} />,
  },
];

const ContractState = ({ state }: { readonly state: string }): ReactElement => (
  <StatusBadge tone={CONTRACT_STATE_TONES[state] ?? "neutral"}>
    {labelIn(CONTRACT_STATES, state) ?? ""}
  </StatusBadge>
);

/** Acenta kontratları, the list of Fiyatlar. */
const contractsTab = ({
  add,
  onOpen,
}: {
  readonly add: { readonly label: string; readonly onClick: () => void };
  readonly onOpen: (id: string) => void;
}): ListTab =>
  listTab<Contract>({
    id: "contracts",
    label: "Acenta kontratları",
    channel: "agency.contract",
    sort: { field: "starts_on", direction: "desc" },
    noun: "kontrat",
    placeholder: "Acenta, kontrat adı ya da no",
    columns: contractColumns(),
    onOpen: ({ id }) => onOpen(id),
    empty: {
      title: "Henüz acenta kontratı yok.",
      description:
        "Acentayla anlaştığınız fiyatları ve ayırdığınız odaları burada tutun; rezervasyonu kontratı seçerek yazarsınız.",
      action: add,
    },
  });

/** A contract's own words: the agency, its days, the kind of price and the release. */
const ContractDialog = ({
  row,
  onClose,
  onSaved,
}: {
  /** Null: a new one. */
  readonly row: Contract | null;
  readonly onClose: () => void;
  readonly onSaved: (id: string) => void;
}): ReactElement => {
  const [agency, setAgency] = useState<Named | null>(
    row === null ? null : { id: row.account, name: row.agency }
  );
  return (
    <ProgramRecordDialog
      record="agency_contract"
      row={row}
      fields={FORM_FIELDS.contract}
      renderField={{
        account: ({ control, label, onChange }) => (
          <GuestSelect
            control={control}
            label={label}
            kind="agency"
            value={agency}
            onChange={(picked) => {
              setAgency(picked);
              onChange(picked?.id ?? null);
            }}
          />
        ),
      }}
      title={
        row === null
          ? "Yeni acenta kontratı"
          : `Kontratı düzenle · ${row.title}`
      }
      {...(row === null
        ? {
            description:
              "Kaydedince kontratın sayfası açılır; fiyatları ve kontenjanı orada yazarsınız.",
          }
        : {})}
      onClose={onClose}
      onSaved={({ id }) => onSaved(id)}
    />
  );
};

/** The contracts a booking can be sold by; none where the house has no agencies. */
const useContracts = (
  isOn: boolean
): {
  readonly rows: readonly Contract[];
  readonly options: readonly Option[];
  /** What a form drawn from them waits for. */
  readonly read: FormRead;
} => {
  const { call } = useEngine();
  const load = useLoad(
    () =>
      isOn
        ? readAll<Contract>(call, "agency.contract:list", {
            filters: { state: ["active"] },
          })
        : Promise.resolve(null),
    [isOn]
  );
  const rows = load.data ?? [];
  return {
    rows,
    options: rows.map(({ id, title }) => ({ value: id, label: title })),
    read: load,
  };
};

export type { Contract };
export {
  ContractDialog,
  contractColumns,
  contractsTab,
  rateText,
  useContracts,
};
