import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  KanbanBoard,
  useNavigation,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
} from "@handijitcom/app-kit/program-react";
import {
  FORM_FIELDS,
  LOST_ITEM_STATE_TONES,
  LOST_ITEM_STATES,
  ROOM_STATES,
  ROOM_TASKS,
} from "@handijitcom/engine-accommodation";
import type { RoomState } from "@handijitcom/engine-accommodation";
import {
  ChipGroup,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { act, dayText, labelIn } from "../kit";
import type { Page } from "../kit";
import { listTab, TabbedList } from "../parts/list";
import type { HousekeepingTab, Route } from "../routes";
import { CloseItemDialog, RoomDialog, ShareForm, useKeepers } from "./dialogs";
import type { BoardRoom, LostItem } from "./types";

/** The board's chips besides each person: everybody, and what nobody was given. */
const EVERYBODY = "";
const NOBODY = "none";

const COLUMNS = ROOM_STATES.map(({ value, label }) => ({
  id: value,
  title: label,
  emptyText: "Bu durumda oda yok",
}));

/** A card's line of its parts, begun with a capital; none when it has nothing to say. */
const cardLine = <Key extends "subtitle" | "meta">(
  key: Key,
  parts: readonly (string | null | undefined)[]
): Partial<Record<Key, string>> => {
  const text = parts.filter(Boolean).join(" · ");
  return text === ""
    ? {}
    : ({
        [key]: `${text.charAt(0).toLocaleUpperCase("tr-TR")}${text.slice(1)}`,
      } as Record<Key, string>);
};

/** What a card says under the room's name. */
const underName = (
  room: BoardRoom,
  today: string
): readonly (string | null | undefined)[] => [
  room.task === null ? null : labelIn(ROOM_TASKS, room.task),
  room.note,
  room.guest === null
    ? null
    : room.departure_on !== null && room.departure_on <= today
      ? "bugün çıkıyor"
      : "içeride",
];

/** The rooms by how they stand, moved by hand or opened. */
const RoomBoard = ({
  rooms,
  onOpen,
  onMove,
}: {
  readonly rooms: readonly BoardRoom[];
  readonly onOpen: (room: BoardRoom) => void;
  readonly onMove: (room: BoardRoom, state: RoomState) => void;
}): ReactElement => {
  const [staff, setStaff] = useTabState("staff", EVERYBODY);
  const today = todayIso();
  const people = [
    ...new Map(
      rooms.flatMap(({ staff: id, staff_name: name }) =>
        id === null ? [] : [[id, name ?? ""] as const]
      )
    ),
  ].map(([value, label]) => ({ value, label }));
  // Who was looked at may have nothing left.
  const chosen =
    staff === NOBODY || people.some(({ value }) => value === staff)
      ? staff
      : EVERYBODY;
  const shown = rooms.filter(
    (room) =>
      chosen === EVERYBODY ||
      (chosen === NOBODY
        ? room.staff === null && room.task !== null
        : room.staff === chosen)
  );
  const byId = new Map(rooms.map((room) => [room.id, room]));
  return (
    <>
      {people.length > 0 && (
        <div className="accommodation-board-filter">
          <ChipGroup<string>
            label="Görevli"
            options={[
              { value: EVERYBODY, label: "Herkes" },
              ...people,
              { value: NOBODY, label: "Dağıtılmadı" },
            ]}
            value={chosen}
            onChange={(next) => setStaff(next ?? EVERYBODY)}
          />
        </div>
      )}
      <KanbanBoard
        label="Odaların durumu"
        columns={COLUMNS}
        cards={shown.map((room) => ({
          id: room.id,
          columnId: room.state,
          title: room.title,
          ...cardLine("subtitle", underName(room, today)),
          ...cardLine("meta", [
            room.staff_name,
            room.arrival === null ? null : "misafir gelecek",
            room.closed_until === null
              ? null
              : `${formatDay(room.closed_until)} gününe kadar satış dışı`,
          ]),
          ...(room.arrival !== null && room.state !== "clean"
            ? { tone: "danger" as const }
            : {}),
        }))}
        onMove={(id, column) => {
          const room = byId.get(id) as BoardRoom;
          if (room.state !== column) onMove(room, column as RoomState);
        }}
        onOpen={(id) => onOpen(byId.get(id) as BoardRoom)}
        testId="rooms-board"
      />
    </>
  );
};

type Dialog =
  | { readonly kind: "item"; readonly row: LostItem | null }
  | {
      readonly kind: "close";
      readonly row: LostItem;
      readonly outcome: "disposed" | "returned";
    }
  | { readonly kind: "room"; readonly room: BoardRoom; readonly to?: RoomState }
  | { readonly kind: "share"; readonly rooms: readonly BoardRoom[] };

/** Kat hizmetleri: how every room stands, who cleans it, and what was left behind. */
const HousekeepingPage = ({
  tab = "board",
}: {
  readonly tab?: HousekeepingTab;
}): ReactElement => {
  const { call, print, printMerged } = useEngine();
  const navigation = useNavigation<Route>();
  const { keepers } = useKeepers();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [round, setRound] = useState(0);
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const board = (): Promise<Page<BoardRoom>> =>
    call<Page<BoardRoom>>("housekeeping.board", {});
  const share = (): Promise<void> =>
    act(async () => {
      const { rows } = await board();
      setDialog({ kind: "share", rooms: rows });
    });
  const printSheets = (): Promise<void> =>
    act(async () => {
      const { rows } = await board();
      const sheets = [
        ...new Set(
          rows.flatMap(({ staff, task }) =>
            task === null ? [] : [staff ?? NOBODY]
          )
        ),
      ].map((record) => ({ output: "hk-list", record }));
      const [only] = sheets;
      if (only === undefined) toast.info("Bekleyen görev yok.");
      else await (sheets.length === 1 ? print(only) : printMerged(sheets));
    });
  const isStaffed = keepers !== null && keepers.length > 0;
  const add = {
    label: "Yeni kayıp eşya",
    onClick: () => setDialog({ kind: "item", row: null }),
  };
  const button = (
    row: LostItem,
    label: string,
    run: () => void
  ): ReactElement => (
    <WriteButton
      type="button"
      variant={UIVariant.SECONDARY}
      size={UISize.XSMALL}
      aria-label={`${row.description}: ${label}`}
      onClick={(event) => {
        event.stopPropagation();
        run();
      }}
    >
      {label}
    </WriteButton>
  );
  const itemColumns: readonly DataTableColumn<LostItem>[] = [
    { key: "code", label: "No", render: (row) => row.code },
    {
      key: "description",
      label: "Eşya",
      isAlwaysVisible: true,
      render: (row) => row.description,
    },
    {
      key: "where",
      label: "Nerede",
      readOnly: "page",
      render: (row) => row.where,
    },
    {
      key: "found_on",
      label: "Bulunduğu gün",
      render: (row) => formatDay(row.found_on),
    },
  ];
  const items = {
    channel: "housekeeping.lost-item",
    noun: "eşya",
    placeholder: "Eşya, yer ya da no",
  };
  return (
    <>
      <TabbedList
        title="Kat hizmetleri"
        tab={tab}
        round={round}
        onTab={(id) =>
          navigation.replace({
            view: "housekeeping",
            tab: id as HousekeepingTab,
          })
        }
        primaryAction={
          tab !== "board"
            ? add
            : isStaffed
              ? { label: "Bugünü dağıt", onClick: share }
              : {
                  label: "Yeni personel",
                  onClick: () => navigation.navigate({ view: "staff" }),
                }
        }
        moreActions={
          tab === "board"
            ? [
                {
                  id: "print",
                  label: "Temizlik listesini yazdır",
                  isWrite: false,
                  onSelect: printSheets,
                },
              ]
            : []
        }
        tabs={[
          listTab<BoardRoom>({
            id: "board",
            label: "Odalar",
            channel: "housekeeping.board",
            idOf: ({ id }) => id,
            noun: "oda",
            placeholder: "Oda, misafir ya da görevli",
            hint: "Odayı sürükleyin ya da tıklayıp durumunu değiştirin.",
            columns: [],
            body: (rooms) => (
              <RoomBoard
                rooms={rooms}
                onOpen={(room) => setDialog({ kind: "room", room })}
                onMove={(room, to) =>
                  // What is broken is asked; the rest is one drop.
                  to === "out_of_order"
                    ? setDialog({ kind: "room", room, to })
                    : void act(async () => {
                        await call("housekeeping.setStatus", {
                          rooms: [room.id],
                          status: to,
                        });
                        changed();
                      })
                }
              />
            ),
            empty: {
              title: "Henüz oda yok.",
              description: "Odalarınızı ekleyin; durumları burada izlenir.",
              action: {
                label: "Odalara git",
                onClick: () => navigation.navigate({ view: "rooms" }),
              },
            },
          }),
          listTab<LostItem>({
            ...items,
            id: "lost",
            label: "Kayıp eşya",
            filters: { state: ["stored"] },
            columns: [
              ...itemColumns,
              {
                key: "found_by",
                label: "Bulan",
                render: (row) => row.found_by ?? "–",
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                isAlwaysVisible: true,
                isPrintHidden: true,
                render: (row) => (
                  <span className="accommodation-row-actions">
                    {button(row, "Teslim et", () =>
                      setDialog({ kind: "close", row, outcome: "returned" })
                    )}
                    {button(row, "Elden çıkar", () =>
                      setDialog({ kind: "close", row, outcome: "disposed" })
                    )}
                  </span>
                ),
              },
            ],
            onOpen: (row) => setDialog({ kind: "item", row }),
            empty: {
              title: "Saklanan eşya yok.",
              description:
                "Misafirin unuttuğu eşyayı yazın; teslim edince tutanağı basılır.",
              action: add,
            },
          }),
          listTab<LostItem>({
            ...items,
            id: "closed",
            label: "Kapananlar",
            filters: { state: ["returned", "disposed"] },
            isClosed: () => true,
            columns: [
              ...itemColumns,
              {
                key: "state",
                label: "Durum",
                render: (row) => (
                  <StatusBadge
                    tone={LOST_ITEM_STATE_TONES[row.state] ?? "neutral"}
                  >
                    {labelIn(LOST_ITEM_STATES, row.state) ?? ""}
                  </StatusBadge>
                ),
              },
              {
                key: "returned_to",
                readOnly: "final",
                label: "Teslim alan",
                render: (row) => row.returned_to ?? "–",
              },
              {
                key: "closed_on",
                readOnly: "final",
                label: "Gün",
                render: (row) => dayText(row.closed_on) ?? "–",
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                isAlwaysVisible: true,
                isPrintHidden: true,
                render: (row) =>
                  row.state === "returned" ? (
                    <WriteButton
                      isWrite={false}
                      type="button"
                      variant={UIVariant.SECONDARY}
                      size={UISize.XSMALL}
                      aria-label={`${row.description}: tutanağı yazdır`}
                      onClick={(event) => {
                        event.stopPropagation();
                        return print({ output: "lost-item", record: row.id });
                      }}
                    >
                      Tutanağı yazdır
                    </WriteButton>
                  ) : null,
              },
            ],
            empty: {
              title: "Kapanan kayıt yok.",
              description:
                "Teslim edilen ve elden çıkarılan eşya burada durur.",
            },
          }),
        ]}
        testId="housekeeping"
      />
      {dialog === null ? null : dialog.kind === "room" ? (
        <RoomDialog
          room={dialog.room}
          to={dialog.to}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "share" ? (
        <ShareForm
          keepers={keepers ?? []}
          rooms={dialog.rooms}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "close" ? (
        <CloseItemDialog
          item={dialog.row}
          outcome={dialog.outcome}
          onClose={close}
          onSaved={changed}
        />
      ) : (
        <ProgramRecordDialog
          record="lost_item"
          row={dialog.row}
          fields={FORM_FIELDS.lostItem}
          title={
            dialog.row === null
              ? "Yeni kayıp eşya"
              : `Kayıp eşya · ${dialog.row.code}`
          }
          {...(dialog.row === null
            ? { initial: { found_on: todayIso() } }
            : {})}
          onClose={close}
          onSaved={changed}
        />
      )}
    </>
  );
};

export { HousekeepingPage };
