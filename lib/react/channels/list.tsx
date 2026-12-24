import { formatDateTime, formatPct } from "@handijitcom/app-kit";
import { WriteButton } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
} from "@handijitcom/app-kit/program-react";
import { FORM_FIELDS } from "@handijitcom/engine-accommodation";
import { StatusBadge, toast, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { GuestSelect } from "../kit";
import type { Named } from "../kit";
import { listTab } from "../parts/list";
import type { ListTab } from "../parts/list";

/** A sales channel (`channels.channel`). */
type Channel = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly account: string | null;
  readonly account_name: string | null;
  readonly commission_pct: number | null;
  readonly active: boolean;
  /** When its last list was taken. */
  readonly imported_at: string | null;
};

/** Kanallar, a tab of the bookings. */
const channelsTab = ({
  add,
  onImport,
  onOpen,
  onRemove,
}: {
  readonly add: { readonly label: string; readonly onClick: () => void };
  readonly onImport: (channel: Channel) => void;
  readonly onOpen: (channel: Channel) => void;
  readonly onRemove: (channel: Channel) => void;
}): ListTab =>
  listTab<Channel>({
    id: "channels",
    label: "Kanallar",
    channel: "channels.channel",
    noun: "kanal",
    placeholder: "Kanal adı",
    columns: [
      {
        key: "name",
        label: "Kanal",
        isAlwaysVisible: true,
        render: (row) => row.name,
      },
      {
        key: "account",
        label: "Oda ücretini ödeyen",
        render: (row) => row.account_name ?? "Misafir",
      },
      {
        key: "commission_pct",
        label: "Komisyon",
        render: (row) =>
          row.commission_pct === null
            ? "–"
            : formatPct(row.commission_pct as never),
      },
      {
        key: "imported_at",
        readOnly: "log",
        label: "Son liste",
        render: (row) =>
          row.imported_at === null
            ? "Alınmadı"
            : formatDateTime(row.imported_at),
      },
      {
        key: "active",
        label: "Kullanımda",
        render: (row) => (
          <StatusBadge tone={row.active ? "success" : "neutral"}>
            {row.active ? "Evet" : "Hayır"}
          </StatusBadge>
        ),
      },
      {
        key: "actions",
        srLabel: "İşlemler",
        isPrintHidden: true,
        render: (row) => (
          <span className="accommodation-row-actions">
            {row.active && (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.XSMALL}
                aria-label={`${row.name}: listeyi al`}
                onClick={(event) => {
                  event.stopPropagation();
                  onImport(row);
                }}
              >
                Listeyi al
              </WriteButton>
            )}
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.XSMALL}
              aria-label={`${row.name}: sil`}
              onClick={(event) => {
                event.stopPropagation();
                onRemove(row);
              }}
            >
              Sil
            </WriteButton>
          </span>
        ),
      },
    ],
    onOpen,
    empty: {
      title: "Henüz kanal yok.",
      description:
        "Oda sattığınız siteleri ekleyin; sitenin rezervasyon listesini Excel ya da CSV olarak indirip buradan alırsınız.",
      action: add,
    },
  });

/** A channel's own words: its name, and who pays the rooms it sells. */
const ChannelDialog = ({
  row,
  onClose,
  onSaved,
}: {
  /** Null: a new one. */
  readonly row: Channel | null;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const [account, setAccount] = useState<Named | null>(
    row === null || row.account === null
      ? null
      : { id: row.account, name: row.account_name ?? "" }
  );
  return (
    <ProgramRecordDialog
      record="channel"
      row={row}
      fields={FORM_FIELDS.channel}
      renderField={{
        account: ({ control, label, onChange }) => (
          <GuestSelect
            control={control}
            label={label}
            value={account}
            onChange={(picked) => {
              setAccount(picked);
              onChange(picked?.id ?? null);
            }}
          />
        ),
      }}
      title={row === null ? "Yeni kanal" : `Kanalı düzenle · ${row.name}`}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
};

const ChannelRemoval = ({
  row,
  onClose,
  onRemoved,
}: {
  readonly row: Channel;
  readonly onClose: () => void;
  readonly onRemoved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  return (
    <AskFirst
      title={`${row.name} silinsin mi?`}
      description="Rezervasyonu olan kanal silinmez; kullanımdan kaldırabilirsiniz."
      confirmLabel="Sil"
      onClose={onClose}
      onConfirm={async () => {
        await call("channels.channel:remove", {
          id: row.id,
          version: row.version,
        });
        toast.success(`${row.name} silindi.`);
        onRemoved();
      }}
    />
  );
};

export type { Channel };
export { ChannelDialog, ChannelRemoval, channelsTab };
