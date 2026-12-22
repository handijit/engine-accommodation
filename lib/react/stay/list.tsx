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
  ID_KINDS,
  nationalityName,
  NOTICE_KINDS,
  NOTICE_STATE_TONES,
  NOTICE_STATES,
} from "@handijitcom/engine-accommodation";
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
import type { ReactElement } from "react";
import { useState } from "react";

import { AutoAssignDialog } from "../booking/room-dialogs";
import { partyText } from "../booking/stay";
import type { BookingRoomRow } from "../booking/types";
import { dayText, labelIn, TextField } from "../kit";
import { listTab, TabbedList } from "../parts/list";
import type { OccupantsTab, Route } from "../routes";
import { CheckOutDialog } from "./check-out";
import { guestInput, newPerson, PersonFields } from "./person";
import type { Person } from "./person";

type OccupantRow = {
  readonly id: string;
  readonly name: string;
  readonly room_title: string;
  readonly nationality: string;
  readonly id_no: string | null;
  readonly booking: string;
  readonly entered_on: string;
  readonly left_on: string | null;
};
type NoticeRow = {
  readonly id: string;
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

/** Konaklayan ekle: someone who came after the others; their notice waits like the others'. */
const AddSleeperDialog = ({
  room,
  onClose,
  onSaved,
}: {
  readonly room: BookingRoomRow;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [initial] = useState(newPerson);
  const [person, setPerson] = useState<Person>(initial);
  const names = Object.keys(guestInput(initial));
  const save = useFormSave(names.map((name) => `guest.${name}`));
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Konaklayan ekle · Oda ${room.room_title ?? ""}`}
      submitLabel="Ekle"
      isSubmitting={save.isSaving}
      isDirty={person !== initial}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("stays.addGuest", {
            stay: room.stay,
            guest: guestInput(person),
          })
        );
        if (!isDone) return;
        toast.success("Konaklayan eklendi.");
        onSaved();
      }}
      size="standard"
      testId="add-sleeper-dialog"
    >
      <PersonFields
        person={person}
        title="Kimlik"
        canBeWithParent
        errors={Object.fromEntries(
          names.flatMap((name) => {
            const said = save.fieldError(`guest.${name}`);
            return said === undefined ? [] : [[name, said]];
          })
        )}
        onChange={(patch) => setPerson((kept) => ({ ...kept, ...patch }))}
      />
    </WriteFormDialog>
  );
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
  | { readonly kind: "add" | "out"; readonly room: BookingRoomRow }
  | { readonly kind: "assign" }
  | { readonly kind: "notice"; readonly rows: readonly NoticeRow[] };

/** Konaklayanlar: who comes, who is in, who leaves, and what the police are told. */
const OccupantsPage = ({
  tab = "arriving",
}: {
  readonly tab?: OccupantsTab;
}): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [round, setRound] = useState(0);
  const today = todayIso();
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
  const roomColumns = (
    actions: (row: BookingRoomRow) => ReactElement | null
  ): readonly DataTableColumn<BookingRoomRow>[] => [
    {
      key: "room",
      label: "Oda",
      isAlwaysVisible: true,
      render: (row) => row.room_title ?? "Atanmadı",
    },
    {
      key: "name",
      label: "Ad soyad",
      isAlwaysVisible: true,
      render: (row) => row.contact_name,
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
      key: "party",
      label: "Kişi",
      render: (row) => partyText(row.adults, row.children),
    },
    {
      key: "phone",
      label: "Telefon",
      render: (row) => (row.phone === null ? "–" : formatPhone(row.phone)),
    },
    {
      key: "actions",
      srLabel: "İşlemler",
      isAlwaysVisible: true,
      isPrintHidden: true,
      render: actions,
    },
  ];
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
        tabs={[
          rooms(
            "arriving",
            "Gelecekler",
            { state: ["active"], arrival: { from: null, to: today } },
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
            { state: ["in_house"] },
            {
              title: "İçeride misafir yok.",
              description: "Girişi yapılan odalar burada durur.",
            },
            (row) => (
              <span className="accommodation-row-actions">
                {button("Konaklayan ekle", row.contact_name, () =>
                  setDialog({ kind: "add", room: row })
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
            { state: ["in_house"], departure: { from: null, to: today } },
            {
              title: "Bugün çıkacak misafir yok.",
              description: "Çıkış günü gelen ve geçen odalar burada durur.",
            },
            (row) =>
              button("Çıkış yap", row.contact_name, () =>
                setDialog({ kind: "out", room: row })
              )
          ),
          listTab<NoticeRow>({
            id: "notices",
            label: "Kimlik bildirimi",
            channel: "stays.notice",
            filters: { open: true },
            noun: "bildirim",
            placeholder: "Ad, belge no ya da oda",
            hint: "Program kolluğa bilgi göndermez; kendi bildirim ekranınızda girip burada işaretleyin.",
            columns: [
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
              },
              {
                key: "nationality",
                label: "Uyruk",
                render: (row) => nationalityName(row.nationality),
              },
              {
                key: "birth",
                label: "Doğum",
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
            ],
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
            columns: [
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
                render: (row) => nationalityName(row.nationality),
              },
              {
                key: "id",
                label: "Belge no",
                render: (row) => row.id_no ?? "–",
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
            ],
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
      ) : dialog.kind === "notice" ? (
        <NoticeDialog rows={dialog.rows} onClose={close} onSaved={changed} />
      ) : dialog.kind === "add" ? (
        <AddSleeperDialog
          room={dialog.room}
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
