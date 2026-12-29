import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  useNavigation,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  barLists,
  ID_KINDS,
  NATIONALITIES,
  nationalityName,
  NOTICE_KINDS,
  NOTICE_STATE_TONES,
  NOTICE_STATES,
  BOARDS,
} from "@handijitcom/engine-accommodation";
import type { GuestIdentity } from "@handijitcom/engine-accommodation";
import {
  FormGrid,
  FormGridItem,
  formatPhone,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import { dateCell, searchCell, textCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { AutoAssignDialog } from "../booking/room-dialogs";
import { partyText } from "../booking/stay";
import type { BookingRoomRow } from "../booking/types";
import {
  dayText,
  labelIn,
  LeftText,
  plusDays,
  saveCell,
  TextField,
} from "../kit";
import { PostDialog } from "../money/line-dialogs";
import { listTab, TabbedList } from "../parts/list";
import type { OccupantsTab, Route } from "../routes";
import { CheckOutDialog } from "./check-out";
import { CorrectIdentityDialog } from "./correct";
import { readOnlyAs } from "../parts/record-table";

type OccupantRow = {
  readonly id: string;
  readonly name: string;
  readonly room_title: string;
  readonly nationality: string;
  readonly id_kind: string | null;
  readonly id_no: string | null;
  readonly birth_on: string | null;
  readonly booking: string;
  readonly entered_on: string;
  readonly left_on: string | null;
};
type BreakfastRow = {
  readonly id: string;
  readonly room: string;
  readonly name: string;
  readonly adults: number;
  readonly children: number;
  readonly board: string;
};
type NoticeRow = {
  readonly id: string;
  /** The guest of the stay it is of. */
  readonly guest: string;
  readonly name: string;
  readonly room_title: string;
  readonly nationality: string;
  readonly id_kind: string | null;
  readonly id_no: string | null;
  readonly birth_on: string | null;
  readonly father_name: string | null;
  readonly mother_name: string | null;
  readonly notice_kind: string;
  readonly due_on: string;
  readonly state: string;
  readonly is_open: boolean;
};

/** Elle bildirildi: the user has entered these on the police's own screen. */
const NoticeDialog = ({
  rows,
  onClose,
  onSaved,
}: {
  readonly rows: readonly NoticeRow[];
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [note, setNote] = useState("");
  const save = useFormSave(["note"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${String(rows.length)} bildirimi işaretle`}
      description="Program kolluğa bilgi göndermez. Kendi bildirim ekranınızda girdiğiniz kayıtları burada işaretleyin."
      submitLabel="Elle bildirildi"
      isSubmitting={save.isSaving}
      isDirty={note !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("stays.notice.markManual", {
            notices: rows.map(({ id }) => id),
            note,
          })
        );
        if (!isDone) return;
        toast.success(`${String(rows.length)} bildirim işaretlendi.`);
        onSaved();
      }}
      size="compact"
      testId="notice-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <TextField
            label="Not"
            value={note}
            placeholder="Bildirim no"
            error={save.fieldError("note")}
            onChange={setNote}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

type Dialog =
  | { readonly kind: "out" | "post"; readonly room: BookingRoomRow }
  | { readonly kind: "assign" }
  | { readonly kind: "correct"; readonly guest: string; readonly name: string }
  | { readonly kind: "notice"; readonly rows: readonly NoticeRow[] };

/** Konaklayanlar: who comes, who is in, who leaves, and what the police are told. */
const OccupantsPage = ({
  tab = "arriving",
}: {
  readonly tab?: OccupantsTab;
}): ReactElement => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [round, setRound] = useState(0);
  const today = todayIso();
  const lists = barLists(today);
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const waiting = useLoad(
    () =>
      call<readonly unknown[]>("bookings.autoAssign.preview", { day: today }),
    [round]
  );
  const openBooking = (id: string): void =>
    navigation.navigate({ view: "booking", id });
  /** One word of a guest's identity, checked as the check-in checks it. */
  const correct = (
    guest: string,
    patch: Partial<GuestIdentity>
  ): Promise<string | null> =>
    saveCell(async () => {
      await call("stays.guest.change", { guest, ...patch });
      changed();
    });
  /** The identity's cells, of a row that says whose it is; a child with a parent shows no paper. */
  const identityCells = <Row extends OccupantRow | NoticeRow>(
    guestOf: (row: Row) => string
  ) => ({
    idNo: textCell<Row>({
      canEdit: ({ id_kind: kind }) => kind !== null,
      maxLength: 30,
      value: (row) => row.id_no ?? "",
      onSave: (row, idNo) => correct(guestOf(row), { idNo }),
    }),
    nationality: searchCell<Row>({
      options: [...NATIONALITIES],
      labels: {
        placeholder: "Seçin",
        searchPlaceholder: "Ülke ara",
        emptyMessage: "Bulunamadı.",
      },
      value: (row) => row.nationality,
      valueLabel: (row) => nationalityName(row.nationality),
      onSave: (row, nationality) =>
        nationality === null
          ? "Uyruğunu seçin."
          : correct(guestOf(row), { nationality }),
    }),
    birthOn: dateCell<Row>({
      max: today,
      value: (row) => row.birth_on,
      onSave: (row, birthOn) => correct(guestOf(row), { birthOn }),
    }),
  });
  const ofNotice = identityCells<NoticeRow>(({ guest }) => guest);
  const ofOccupant = identityCells<OccupantRow>(({ id }) => id);
  const button = (
    label: string,
    name: string,
    run: () => void
  ): ReactElement => (
    <WriteButton
      type="button"
      variant={UIVariant.SECONDARY}
      size={UISize.XSMALL}
      aria-label={`${name}: ${label}`}
      onClick={(event) => {
        event.stopPropagation();
        run();
      }}
    >
      {label}
    </WriteButton>
  );
  const paper = (
    label: string,
    item: { readonly output: string; readonly record: string }
  ): ReactElement => (
    <WriteButton
      isWrite={false}
      type="button"
      variant={UIVariant.SECONDARY}
      onClick={() => print(item)}
    >
      {label}
    </WriteButton>
  );
  const roomColumns = (
    actions: (row: BookingRoomRow) => ReactElement | null
  ): readonly DataTableColumn<BookingRoomRow>[] =>
    readOnlyAs("page", [
      {
        key: "name",
        label: "Ad soyad",
        isAlwaysVisible: true,
        render: (row) => row.contact_name,
      },
      {
        key: "room",
        label: "Oda",
        isAlwaysVisible: true,
        render: (row) => row.room_title ?? "Atanmadı",
      },
      { key: "type", label: "Oda tipi", render: (row) => row.type_name },
      {
        key: "arrival",
        label: "Giriş",
        render: (row) =>
          row.state === "active" && row.arrival_on < today ? (
            <StatusBadge tone="danger">
              {`${formatDay(row.arrival_on)} · gelmedi`}
            </StatusBadge>
          ) : (
            formatDay(row.arrival_on)
          ),
      },
      {
        key: "departure",
        label: "Çıkış",
        render: (row) =>
          row.state === "in_house" && row.departure_on < today ? (
            <StatusBadge tone="danger">
              {`${formatDay(row.departure_on)} · geçti`}
            </StatusBadge>
          ) : (
            formatDay(row.departure_on)
          ),
      },
      {
        key: "left",
        label: "Kalan",
        isMoney: true,
        render: (row) => <LeftText kurus={row.left} />,
      },
      // Before what may be scrolled to: a row's buttons are never cut by the edge.
      {
        key: "actions",
        srLabel: "İşlemler",
        isAlwaysVisible: true,
        isPrintHidden: true,
        render: actions,
      },
      {
        key: "party",
        label: "Kişi",
        render: (row) => partyText(row.adults, row.children),
      },
      {
        key: "board",
        label: "Pansiyon tipi",
        render: (row) => labelIn(BOARDS, row.board),
      },
      {
        key: "phone",
        label: "Telefon",
        render: (row) => (row.phone === null ? "–" : formatPhone(row.phone)),
      },
      { key: "code", label: "Rezervasyon no", render: (row) => row.code },
    ]);
  const rooms = (
    id: "arriving" | "in" | "leaving",
    label: string,
    filters: Readonly<Record<string, unknown>>,
    empty: { readonly title: string; readonly description: string },
    actions: (row: BookingRoomRow) => ReactElement | null
  ) =>
    listTab<BookingRoomRow>({
      id,
      label,
      channel: "bookings.room",
      filters,
      ...(id === "arriving"
        ? {}
        : { sort: { field: "departure_on", direction: "asc" as const } }),
      noun: "oda",
      placeholder: "Ad, telefon, rezervasyon no ya da oda",
      columns: roomColumns(actions),
      onOpen: (row) => openBooking(row.booking),
      empty,
    });
  return (
    <>
      <TabbedList
        title={term("occupant.plural")}
        tab={tab}
        round={round}
        onTab={(id) =>
          navigation.replace({ view: "occupants", tab: id as OccupantsTab })
        }
        {...(tab === "arriving" && (waiting.data?.length ?? 0) > 0
          ? {
              primaryAction: {
                label: "Odaları ata",
                onClick: () => setDialog({ kind: "assign" }),
              },
            }
          : {})}
        {...(tab === "breakfast"
          ? {
              actions: (
                <>
                  {paper("Yarının listesini yazdır", {
                    output: "breakfast-list",
                    record: plusDays(today, 1),
                  })}
                  {paper("Listeyi yazdır", {
                    output: "breakfast-list",
                    record: today,
                  })}
                </>
              ),
            }
          : tab === "in" || tab === "notices"
            ? {
                actions: paper("Konaklayan listesini yazdır", {
                  output: "guest-list",
                  record: today,
                }),
              }
            : {})}
        tabs={[
          rooms(
            "arriving",
            "Gelecekler",
            lists.arriving.filters,
            {
              title: "Bugün gelecek misafir yok.",
              description:
                "Giriş günü gelen ve geçen rezervasyonların odaları burada durur.",
            },
            (row) =>
              row.is_option
                ? null
                : button("Giriş yap", row.contact_name, () =>
                    navigation.navigate({ view: "check-in", id: row.id })
                  )
          ),
          rooms(
            "in",
            "İçeride",
            lists.occupied.filters,
            {
              title: "İçeride misafir yok.",
              description: "Girişi yapılan odalar burada durur.",
            },
            (row) => (
              <span className="accommodation-row-actions">
                {button("Hesaba ekle", row.contact_name, () =>
                  setDialog({ kind: "post", room: row })
                )}
                {button("Çıkış yap", row.contact_name, () =>
                  setDialog({ kind: "out", room: row })
                )}
              </span>
            )
          ),
          rooms(
            "leaving",
            "Çıkacaklar",
            lists.leaving.filters,
            {
              title: "Bugün çıkacak misafir yok.",
              description: "Çıkış günü gelen ve geçen odalar burada durur.",
            },
            (row) =>
              button("Çıkış yap", row.contact_name, () =>
                setDialog({ kind: "out", room: row })
              )
          ),
          listTab<BreakfastRow>({
            id: "breakfast",
            label: "Kahvaltı",
            channel: "stays.breakfast",
            record: "booking_room",
            idOf: ({ id }) => id,
            noun: "oda",
            placeholder: "Ad ya da oda",
            hint: "Dün gece kalan ve pansiyon tipinde kahvaltı olan odalar.",
            columns: readOnlyAs("page", [
              {
                key: "room",
                label: "Oda",
                isAlwaysVisible: true,
                render: (row) => row.room,
              },
              {
                key: "name",
                label: "Ad soyad",
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              {
                key: "party",
                label: "Kişi",
                render: (row) => partyText(row.adults, row.children),
              },
              {
                key: "board",
                label: "Pansiyon tipi",
                render: (row) => labelIn(BOARDS, row.board),
              },
            ]),
            empty: {
              title: "Bu sabah kahvaltı verilecek oda yok.",
              description:
                "Dün gece kalan ve pansiyon tipinde kahvaltı olan odalar burada durur.",
            },
          }),
          listTab<NoticeRow>({
            id: "notices",
            label: "Kimlik bildirimi",
            channel: "stays.notice",
            filters: { open: true },
            noun: "bildirim",
            placeholder: "Ad, belge no ya da oda",
            onOpen: ({ guest, name }) =>
              setDialog({ kind: "correct", guest, name }),
            hint: "Program kolluğa bilgi göndermez; kendi bildirim ekranınızda girip burada işaretleyin.",
            columns: readOnlyAs("page", [
              {
                key: "name",
                label: "Ad soyad",
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              {
                key: "kind",
                label: "Bildirim",
                render: (row) => labelIn(NOTICE_KINDS, row.notice_kind),
              },
              { key: "room", label: "Oda", render: (row) => row.room_title },
              {
                key: "id",
                label: "Kimlik",
                isAlwaysVisible: true,
                render: (row) =>
                  [labelIn(ID_KINDS, row.id_kind), row.id_no]
                    .filter(Boolean)
                    .join(" "),
                edit: ofNotice.idNo,
              },
              {
                key: "nationality",
                label: "Uyruk",
                edit: ofNotice.nationality,
                render: (row) => nationalityName(row.nationality),
              },
              {
                key: "birth",
                label: "Doğum",
                edit: ofNotice.birthOn,
                render: (row) => dayText(row.birth_on) ?? "–",
              },
              {
                key: "parents",
                label: "Baba ve ana adı",
                render: (row) =>
                  [row.father_name, row.mother_name]
                    .filter(Boolean)
                    .join(", ") || "–",
              },
              {
                key: "due",
                label: "Gün",
                render: (row) => formatDay(row.due_on),
              },
              {
                key: "state",
                label: "Durum",
                render: (row) => (
                  <StatusBadge
                    tone={NOTICE_STATE_TONES[row.state] ?? "neutral"}
                  >
                    {labelIn(NOTICE_STATES, row.state) ?? ""}
                  </StatusBadge>
                ),
              },
            ]),
            bulk: [
              {
                label: "Elle bildirildi",
                onSelect: (rows) => setDialog({ kind: "notice", rows }),
              },
            ],
            empty: {
              title: "Bekleyen bildirim yok.",
              description:
                "Girişte, çıkışta ve oda değişikliğinde bildirilecek konaklayanlar burada bekler.",
            },
          }),
          listTab<OccupantRow>({
            id: "all",
            label: "Tümü",
            channel: "stays.guest",
            noun: "konaklayan",
            placeholder: "Ad, belge no ya da oda",
            columns: readOnlyAs("page", [
              {
                key: "name",
                label: "Ad soyad",
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              { key: "room", label: "Oda", render: (row) => row.room_title },
              {
                key: "nationality",
                label: "Uyruk",
                edit: ofOccupant.nationality,
                render: (row) => nationalityName(row.nationality),
              },
              {
                key: "id",
                label: "Belge no",
                render: (row) => row.id_no ?? "–",
                edit: ofOccupant.idNo,
              },
              {
                key: "in",
                label: "Giriş",
                render: (row) => formatDay(row.entered_on),
              },
              {
                key: "out",
                label: "Çıkış",
                render: (row) => dayText(row.left_on) ?? "İçeride",
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                isPrintHidden: true,
                render: ({ id, name }) =>
                  button("Kimliği düzelt", name, () =>
                    setDialog({ kind: "correct", guest: id, name })
                  ),
              },
            ]),
            onOpen: (row) => openBooking(row.booking),
            empty: {
              title: "Henüz konaklayan yok.",
              description: "Giriş yapılan herkes burada kayıtlı kalır.",
            },
          }),
        ]}
        testId="occupants"
      />
      {dialog === null ? null : dialog.kind === "assign" ? (
        <AutoAssignDialog day={today} onClose={close} onSaved={changed} />
      ) : dialog.kind === "correct" ? (
        <CorrectIdentityDialog
          guest={dialog.guest}
          name={dialog.name}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "notice" ? (
        <NoticeDialog rows={dialog.rows} onClose={close} onSaved={changed} />
      ) : dialog.kind === "post" ? (
        <PostDialog
          to={{ booking: dialog.room.booking }}
          name={`Oda ${dialog.room.room_title ?? ""}, ${dialog.room.contact_name}`}
          onClose={close}
          onSaved={changed}
        />
      ) : (
        <CheckOutDialog
          rooms={[dialog.room]}
          onClose={close}
          onSaved={changed}
        />
      )}
    </>
  );
};

export { OccupantsPage };
