import { formatDay, todayIso } from "@handijitcom/app-kit";
import { useNavigation, WriteButton } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
} from "@handijitcom/app-kit/program-react";
import { BLOCK_KINDS, FORM_FIELDS } from "@handijitcom/engine-accommodation";
import { StatusBadge, toast, UISize, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useHouse } from "../booking/house";
import { AskFirst } from "../dialogs/confirm";
import { labelIn } from "../kit";
import { listTab, TabbedList } from "../parts/list";
import type { RoomsTab, Route } from "../routes";

type RoomRow = {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly name: string | null;
  readonly title: string;
  readonly type_name: string;
  readonly base_adults: number;
  readonly max_adults: number;
  readonly max_children: number;
  readonly floor: string | null;
  readonly features: string | null;
  readonly sellable: boolean;
};
type TypeRow = {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly name: string;
  readonly base_adults: number;
  readonly max_adults: number;
  readonly max_children: number;
  readonly extra_beds: number;
  readonly active: boolean;
  readonly room_count: number;
};
type BlockRow = {
  readonly id: string;
  readonly version: number;
  readonly room_title: string;
  readonly starts_on: string;
  readonly ends_on: string;
  readonly block_kind: string;
  readonly reason: string;
};

type Kind = "block" | "room" | "type";
type Dialog = {
  readonly kind: Kind;
  /** Null: a new one. */
  readonly row: (BlockRow | RoomRow | TypeRow) | null;
};
const RECORDS: Readonly<
  Record<Kind, { readonly record: string; readonly channel: string }>
> = {
  room: { record: "room", channel: "rooms.room" },
  type: { record: "room_type", channel: "rooms.room-type" },
  block: { record: "room_block", channel: "rooms.block" },
};
const KIND_OF: Readonly<Record<RoomsTab, Kind>> = {
  rooms: "room",
  types: "type",
  blocks: "block",
};

/** How many it holds, each number in its own cell. */
const capacity = <
  Row extends Pick<TypeRow, "base_adults" | "max_adults" | "max_children">,
>(): DataTableColumn<Row>[] => [
  {
    key: "base_adults",
    label: "Olağan yetişkin",
    isNumeric: true,
    render: (row) => row.base_adults,
  },
  {
    key: "max_adults",
    label: "En çok yetişkin",
    isNumeric: true,
    render: (row) => row.max_adults,
  },
  {
    key: "max_children",
    label: "En çok çocuk",
    isNumeric: true,
    render: (row) => row.max_children,
  },
];

/** Odalar: the rooms, their types, and the nights one is not sold. */
const RoomsPage = ({
  tab = "rooms",
}: {
  readonly tab?: RoomsTab;
}): ReactElement | null => {
  const { call, term, lower } = useEngine();
  const navigation = useNavigation<Route>();
  const house = useHouse();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [removing, setRemoving] = useState<{
    readonly kind: Kind;
    readonly name: string;
    readonly row: { readonly id: string; readonly version: number };
  } | null>(null);
  const [round, setRound] = useState(0);
  if (house === null) return null;
  const { isByRoom } = house;
  const today = todayIso();
  const kind = KIND_OF[tab];
  const words: Readonly<Record<Kind, string>> = {
    room: lower("room"),
    type: lower("roomType"),
    block: "satış dışı kaydı",
  };
  const add = (of: Kind) => ({
    label: `Yeni ${words[of]}`,
    onClick: () => setDialog({ kind: of, row: null }),
  });
  const changed = (): void => {
    setDialog(null);
    setRemoving(null);
    setRound((value) => value + 1);
  };
  const remove = <
    Row extends { readonly id: string; readonly version: number },
  >(
    of: Kind,
    nameOf: (row: Row) => string,
    isOver: (row: Row) => boolean = () => false
  ): DataTableColumn<Row> => ({
    key: "actions",
    srLabel: "İşlemler",
    isPrintHidden: true,
    render: (row) => (
      <WriteButton
        type="button"
        variant={UIVariant.SECONDARY}
        size={UISize.XSMALL}
        disabled={isOver(row)}
        aria-label={`${nameOf(row)}: sil`}
        onClick={(event) => {
          event.stopPropagation();
          setRemoving({ kind: of, name: nameOf(row), row });
        }}
      >
        Sil
      </WriteButton>
    ),
  });
  return (
    <>
      <TabbedList
        title={term("room.plural")}
        tab={tab}
        round={round}
        onTab={(id) =>
          navigation.replace({ view: "rooms", tab: id as RoomsTab })
        }
        primaryAction={add(kind)}
        tabs={[
          listTab<RoomRow>({
            id: "rooms",
            label: term("room.plural"),
            channel: "rooms.room",
            noun: lower("room"),
            placeholder: "Oda no ya da ad",
            columns: [
              {
                key: "code",
                readOnly: "page",
                label: "Oda no",
                isAlwaysVisible: true,
                render: (row) => row.code,
              },
              {
                key: "name",
                label: "Oda adı",
                render: (row) => row.name ?? "–",
              },
              ...(isByRoom
                ? capacity<RoomRow>()
                : [
                    {
                      key: "room_type",
                      label: term("roomType"),
                      render: (row: RoomRow) => row.type_name,
                    },
                  ]),
              { key: "floor", label: "Kat", render: (row) => row.floor ?? "–" },
              {
                key: "features",
                label: "Özellikler",
                render: (row) => row.features ?? "–",
              },
              {
                key: "sellable",
                label: "Satış",
                render: (row) => (
                  <StatusBadge tone={row.sellable ? "success" : "neutral"}>
                    {row.sellable ? "Açık" : "Kapalı"}
                  </StatusBadge>
                ),
              },
              remove<RoomRow>("room", ({ title }) => title),
            ],
            onOpen: (row) => setDialog({ kind: "room", row }),
            empty: {
              title: `Henüz ${lower("room")} yok.`,
              description: isByRoom
                ? "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın."
                : "Önce oda tiplerini yazın; sonra odaları tek tek ya da Excel'den ekleyin.",
              action: add("room"),
            },
          }),
          ...(isByRoom
            ? []
            : [
                listTab<TypeRow>({
                  id: "types",
                  label: term("roomType.plural"),
                  channel: "rooms.room-type",
                  noun: lower("roomType"),
                  placeholder: "Ad ya da kod",
                  columns: [
                    {
                      key: "name",
                      label: "Ad",
                      isAlwaysVisible: true,
                      render: (row) => row.name,
                    },
                    { key: "code", label: "Kod", render: (row) => row.code },
                    ...capacity<TypeRow>(),
                    {
                      key: "extra_beds",
                      label: "Ek yatak",
                      isNumeric: true,
                      render: (row) => row.extra_beds,
                    },
                    {
                      key: "room_count",
                      label: "Oda",
                      isNumeric: true,
                      render: (row) => row.room_count,
                    },
                    {
                      key: "active",
                      label: "Kullanımda",
                      render: (row) => (row.active ? "Evet" : "Hayır"),
                    },
                    remove<TypeRow>("type", ({ name }) => name),
                  ],
                  onOpen: (row) => setDialog({ kind: "type", row }),
                  empty: {
                    title: `Henüz ${lower("roomType")} yok.`,
                    description:
                      "Rezervasyon ve fiyat oda tipine göredir: Standart, Aile, Suit gibi.",
                    action: add("type"),
                  },
                }),
              ]),
          listTab<BlockRow>({
            id: "blocks",
            label: term("block"),
            channel: "rooms.block",
            noun: "kayıt",
            placeholder: "Oda ya da neden",
            columns: [
              {
                key: "room_title",
                readOnly: "page",
                label: "Oda",
                isAlwaysVisible: true,
                render: (row) => row.room_title,
              },
              {
                key: "starts_on",
                label: "İlk gece",
                render: (row) => formatDay(row.starts_on),
              },
              {
                key: "ends_on",
                label: "Yeniden açılış",
                render: (row) => formatDay(row.ends_on),
              },
              {
                key: "block_kind",
                label: "Tür",
                render: (row) => labelIn(BLOCK_KINDS, row.block_kind) ?? "–",
              },
              { key: "reason", label: "Neden", render: (row) => row.reason },
              {
                key: "state",
                readOnly: "computed",
                label: "Durum",
                render: (row) =>
                  row.ends_on <= today ? (
                    <StatusBadge tone="neutral">Bitti</StatusBadge>
                  ) : row.starts_on <= today ? (
                    <StatusBadge tone="warning">Kapalı</StatusBadge>
                  ) : (
                    <StatusBadge tone="info">Gelecek</StatusBadge>
                  ),
              },
              // One whose nights are over stays in the days behind.
              remove<BlockRow>(
                "block",
                ({ room_title: title }) => title,
                ({ ends_on: to, starts_on: from }) =>
                  from < today && to <= today
              ),
            ],
            onOpen: (row) => setDialog({ kind: "block", row }),
            empty: {
              title: "Satış dışı oda yok.",
              description:
                "Arızalı ya da bakımdaki odayı tarihiyle yazın; o gecelerde satılmaz.",
              action: add("block"),
            },
          }),
        ]}
        testId="rooms"
      />
      {dialog !== null && (
        <ProgramRecordDialog
          record={RECORDS[dialog.kind].record}
          row={dialog.row}
          fields={
            dialog.kind === "room"
              ? isByRoom
                ? FORM_FIELDS.roomByName
                : FORM_FIELDS.room
              : dialog.kind === "type"
                ? FORM_FIELDS.roomType
                : FORM_FIELDS.block
          }
          title={
            dialog.row === null
              ? `Yeni ${words[dialog.kind]}`
              : `${words[dialog.kind].charAt(0).toLocaleUpperCase("tr-TR")}${words[dialog.kind].slice(1)} · ${"title" in dialog.row ? dialog.row.title : "name" in dialog.row ? dialog.row.name : dialog.row.room_title}`
          }
          onClose={() => setDialog(null)}
          onSaved={changed}
        />
      )}
      {removing !== null && (
        <AskFirst
          title={`${removing.name} silinsin mi?`}
          description={
            removing.kind === "block"
              ? "Oda bugünden sonraki gecelerde yeniden satılır; geçen geceler satış dışı kalır."
              : "Rezervasyonda kullanılmışsa silinmez; satışa ya da kullanıma kapatabilirsiniz."
          }
          confirmLabel="Sil"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await call(`${RECORDS[removing.kind].channel}:remove`, {
              id: removing.row.id,
              version: removing.row.version,
            });
            toast.success(`${removing.name} silindi.`);
            changed();
          }}
        />
      )}
    </>
  );
};

export { RoomsPage };
