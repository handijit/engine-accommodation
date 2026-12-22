import { formatDay, todayIso } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  Alert,
  Checkbox,
  DataTable,
  FormGrid,
  FormGridItem,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  ChoiceField,
  labelIn,
  LIST_LIMIT,
  moneyText,
  refusedFields,
  TextField,
} from "../kit";
import type { Named, Page } from "../kit";
import { useHouse } from "./house";
import type { House } from "./house";
import {
  listPrice,
  requestOf,
  RoomFields,
  roomIssues,
  useRoomChoices,
  WhenRead,
} from "./room-form";
import type { RoomDraft } from "./room-form";
import { askedOf, firstStay, StayFields, stayIssues } from "./stay";
import type { Errors } from "./stay";
import type { BookingRoom } from "./types";

/** A refusal's fields as the room's form names them; null when it has none of them. */
const roomErrors = (cause: unknown): Errors | null => {
  const refused = refusedFields(cause);
  return refused === null
    ? null
    : Object.fromEntries(
        Object.entries(refused).map(([field, message]) => {
          const name = field.replace(/^room\.(?=.)/, "");
          return [
            name === "manual.reason"
              ? "manualReason"
              : (name.split(".")[0] as string),
            message,
          ];
        })
      );
};
/** The fields the room's form draws. */
const DRAWN = [
  "arrivalOn",
  "departureOn",
  "adults",
  "childAges",
  "roomType",
  "room",
  "board",
  "total",
  "manualReason",
  "overbookReason",
];

/** The room's form with its save: what is refused is said on its field or over the buttons. */
const RoomDialog = ({
  title,
  description,
  submitLabel,
  initial,
  house,
  except,
  isInHouse = false,
  isDirty: isPrefilled = false,
  priceOf,
  onSave,
  onClose,
}: {
  readonly title: string;
  readonly description?: string;
  readonly submitLabel: string;
  readonly initial: RoomDraft;
  readonly house: House;
  /** The booking's room being changed. */
  readonly except?: string;
  /** The guest is in: the room is changed by "Oda değiştir" alone. */
  readonly isInHouse?: boolean;
  /** What it opens with is already a change (dropped on the calendar). */
  readonly isDirty?: boolean;
  /** The price of a change, with what was agreed; none is the list's. */
  readonly priceOf?: (
    draft: RoomDraft
  ) => Promise<{ readonly total: number; readonly hint: string } | null>;
  readonly onSave: (request: ReturnType<typeof requestOf>) => Promise<unknown>;
  readonly onClose: () => void;
}): ReactElement => {
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const save = useFormSave(DRAWN);
  const choices = useRoomChoices(draft, except);
  const agreed = useLoad(
    () => (priceOf === undefined ? Promise.resolve(null) : priceOf(draft)),
    [
      JSON.stringify(askedOf(draft)),
      draft.roomType,
      draft.board,
      draft.room,
      draft.overbookReason,
    ]
  );
  const listed = choices.data === null ? null : listPrice(choices.data, draft);
  const price = agreed.data?.total ?? listed;
  const set = (patch: Partial<RoomDraft>): void => {
    setDraft((kept) => ({ ...kept, ...patch }));
    setErrors((kept) =>
      Object.fromEntries(
        Object.entries(kept).filter(([field]) => !Object.hasOwn(patch, field))
      )
    );
  };
  const type = choices.data?.types.find(({ id }) => id === draft.roomType);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={title}
      {...(description === undefined ? {} : { description })}
      submitLabel={submitLabel}
      isSubmitting={save.isSaving}
      isDirty={isPrefilled || draft !== initial}
      error={save.error}
      onSubmit={async () => {
        const found = {
          ...stayIssues(draft),
          ...roomIssues(draft, house, price),
        };
        setErrors(found);
        if (Object.keys(found).length > 0) return;
        await save.run(async () => {
          try {
            await onSave(requestOf(draft, price));
          } catch (cause) {
            const refused = roomErrors(cause);
            if (
              refused === null ||
              !Object.keys(refused).some((field) => DRAWN.includes(field))
            )
              throw cause;
            setErrors(refused);
          }
        });
      }}
      size="standard"
      testId="room-dialog"
    >
      <FormGrid>
        <StayFields stay={draft} errors={errors} onChange={set} />
      </FormGrid>
      <WhenRead isReady={choices.data !== null} error={choices.error}>
        {choices.data !== null && (
          <RoomFields
            draft={draft}
            house={house}
            choices={choices.data}
            price={price}
            priceHint={
              agreed.data?.hint ??
              (price === null
                ? "Fiyat listesinde yok; anlaşılan tutarı yazın."
                : "Bütün gecelerin toplamı, fiyat listesinden.")
            }
            errors={errors}
            isRoomAsked={!isInHouse}
            isFull={except === undefined && type?.free === 0}
            onChange={set}
          />
        )}
      </WhenRead>
    </WriteFormDialog>
  );
};

/** What a change of a room starts from: the room as it is, with what was dropped on it. */
const draftOf = (
  room: BookingRoom,
  givenType: string,
  patch: Partial<RoomDraft>
): RoomDraft => ({
  ...firstStay({
    arrivalOn: room.arrival_on,
    departureOn: room.departure_on,
    adults: room.adults,
    childAges: room.childAges,
  }),
  roomType: room.room_type,
  givenType,
  room: room.room,
  board: room.board,
  total: null,
  manualReason: "",
  overbookReason: "",
  ...patch,
});

/** Tarih, kişi ya da oda değiştir: the nights already agreed keep their price. */
const ChangeRoomDialog = ({
  room,
  patch,
  onClose,
  onSaved,
}: {
  readonly room: BookingRoom;
  readonly patch?: Partial<RoomDraft>;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const house = useHouse();
  // The room given may be of another type than the one sold.
  const given = useLoad(
    () =>
      room.room === null
        ? Promise.resolve(room.room_type)
        : call<{ room_type: string }>("rooms.room:get", room.room).then(
            (row) => row.room_type
          ),
    [room.room]
  );
  if (house === null || given.data === null) return null;
  const change = (request: ReturnType<typeof requestOf>) => ({
    ...request,
    bookingRoom: room.id,
    version: room.version,
  });
  return (
    <RoomDialog
      title={`Tarih, kişi ya da oda değiştir · ${room.contact_name}`}
      submitLabel="Değişikliği kaydet"
      initial={draftOf(room, given.data, patch ?? {})}
      house={house}
      except={room.id}
      isInHouse={room.state === "in_house"}
      isDirty={patch !== undefined}
      priceOf={async (draft) => {
        if (askedOf(draft) === null || draft.roomType === null) return null;
        try {
          const { after, difference } = await call<{
            after: { total: number };
            difference: number;
          }>(
            "bookings.changeRoom.preview",
            change(requestOf({ ...draft, total: null }, null))
          );
          return {
            total: after.total,
            hint:
              difference === 0
                ? "Tutar değişmiyor."
                : `Önceki tutar ${moneyText(room.total) as string}; fark ${difference > 0 ? "+" : "−"}${moneyText(Math.abs(difference)) as string}.`,
          };
        } catch {
          // What refuses the change is said when it is saved.
          return null;
        }
      }}
      onSave={async (request) => {
        await call("bookings.changeRoom", change(request));
        toast.success("Rezervasyon değişti.");
        onSaved();
      }}
      onClose={onClose}
    />
  );
};

/** Oda ekle: one more room on a booking that is open. */
const AddRoomDialog = ({
  booking,
  like,
  onClose,
  onSaved,
}: {
  readonly booking: Named;
  /** The room whose days it starts with. */
  readonly like: BookingRoom;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const house = useHouse();
  if (house === null) return null;
  return (
    <RoomDialog
      title={`Oda ekle · ${booking.name}`}
      submitLabel="Oda ekle"
      initial={{
        ...draftOf(like, like.room_type, { room: null }),
        ...(house.isByRoom ? { roomType: null, givenType: null } : {}),
      }}
      house={house}
      onSave={async (room) => {
        await call("bookings.roomAdd", { booking: booking.id, room });
        toast.success("Oda eklendi.");
        onSaved();
      }}
      onClose={onClose}
    />
  );
};

/** Oda ata: the number of a room that waits for one; the best free room stands first. */
const AssignDialog = ({
  room,
  onClose,
  onSaved,
}: {
  readonly room: BookingRoom;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const save = useFormSave(["room"]);
  const free = useLoad(
    () =>
      call<readonly { id: string; title: string }[]>("rooms.free", {
        roomType: room.room_type,
        arrivalOn: room.arrival_on,
        departureOn: room.departure_on,
        except: room.id,
      }),
    [room.id]
  );
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = picked ?? free.data?.[0]?.id ?? null;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Oda ata · ${room.contact_name}`}
      description={`${room.type_name}, ${formatDay(room.arrival_on)} – ${formatDay(room.departure_on)}`}
      submitLabel="Oda ata"
      isSubmitting={save.isSaving}
      isDirty={picked !== null}
      isSubmitDisabled={chosen === null}
      submitDisabledReason="Bu tarihlerde bu tipten boş oda yok."
      error={save.error ?? free.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("bookings.assignRoom", { bookingRoom: room.id, room: chosen })
        );
        if (!isDone) return;
        toast.success("Oda atandı.");
        onSaved();
      }}
      size="compact"
      testId="assign-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <ChoiceField<string>
            label="Oda"
            isRequired
            options={(free.data ?? []).map(({ id, title }) => ({
              value: id,
              label: title,
            }))}
            value={chosen}
            error={save.fieldError("room")}
            hint={
              free.data?.length === 0
                ? "Boş oda yok. Başka tipten oda vermek için “Tarih, kişi ya da oda değiştir”i kullanın."
                : "Girişe en yakın boşalan oda önerilir."
            }
            onChange={setPicked}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Oda değiştir: a guest in the house goes to another room; the price stays. */
const MoveDialog = ({
  room,
  onClose,
  onSaved,
}: {
  readonly room: BookingRoom;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const save = useFormSave(["room", "reason", "overbookReason"]);
  const [to, setTo] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [overbookReason, setOverbook] = useState("");
  const rooms = useLoad(
    () =>
      call<Page<{ id: string; title: string; type_name: string }>>(
        "rooms.room:list",
        {
          filters: { sellable: true },
          limit: LIST_LIMIT,
        }
      ),
    []
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Oda değiştir · ${room.contact_name}`}
      description={`${room.room_title ?? ""} odasından bugün çıkar, yeni odaya bugün girer. Tutar değişmez; kimlik bildirimi yeniden bekler.`}
      submitLabel="Odayı değiştir"
      isSubmitting={save.isSaving}
      isDirty={to !== null || reason !== ""}
      error={save.error ?? rooms.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("stays.moveRoom", {
              stay: room.stay,
              room: to,
              reason,
              overbookReason,
            }),
          [
            ...(to === null
              ? [{ field: "room", message: "Yeni odayı seçin." }]
              : []),
            ...(reason.trim().length < 3
              ? [{ field: "reason", message: "Nedenini yazın." }]
              : []),
          ]
        );
        if (!isDone) return;
        toast.success("Oda değişti.");
        onSaved();
      }}
      size="compact"
      testId="move-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <ChoiceField<string>
            label="Yeni oda"
            isRequired
            options={(rooms.data?.rows ?? [])
              .filter(({ id }) => id !== room.room)
              .map(({ id, title, type_name: type }) => ({
                value: id,
                label: `${title} · ${type}`,
              }))}
            value={to}
            error={save.fieldError("room")}
            onChange={setTo}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <TextField
            label="Neden"
            isRequired
            value={reason}
            placeholder="Klima arızası"
            error={save.fieldError("reason")}
            onChange={setReason}
          />
        </FormGridItem>
        {(overbookReason !== "" ||
          save.fieldError("overbookReason") !== undefined) && (
          <FormGridItem span={12}>
            <TextField
              label="Neden yine de veriliyor?"
              isRequired
              value={overbookReason}
              error={save.fieldError("overbookReason")}
              onChange={setOverbook}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

type Found = {
  readonly bookingRoom: string;
  readonly name: string;
  readonly type: string;
  readonly arrivalOn: string;
  readonly departureOn: string;
  readonly room: string | null;
  readonly roomTitle: string | null;
};

/** Odaları ata: a room for everyone who comes by a day, seen first and then written. */
const AutoAssignDialog = ({
  day,
  onClose,
  onSaved,
}: {
  readonly day: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const save = useFormSave();
  const found = useLoad(
    () => call<readonly Found[]>("bookings.autoAssign.preview", { day }),
    [day]
  );
  const rows = found.data ?? [];
  const given = rows.filter(({ room }) => room !== null);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Odaları ata"
      description="Odası atanmamış gelenlere boş odalar önerilir; uzun kalan önce yerleşir."
      submitLabel={`${String(given.length)} odayı ata`}
      isSubmitting={save.isSaving}
      isSubmitDisabled={given.length === 0}
      submitDisabledReason="Atanacak oda yok."
      error={save.error ?? found.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("bookings.autoAssign", {
            rooms: given.map(({ bookingRoom, room }) => ({
              bookingRoom,
              room,
            })),
          })
        );
        if (!isDone) return;
        toast.success(`${String(given.length)} oda atandı.`);
        onSaved();
      }}
      size="standard"
      testId="auto-assign-dialog"
    >
      {given.length < rows.length && (
        <Alert tone="warning">
          {`${String(rows.length - given.length)} misafir için bütün gecelerinde boş oda yok; rezervasyonundan başka tipten oda verin.`}
        </Alert>
      )}
      <DataTable<Found>
        label="Önerilen odalar"
        rows={rows}
        getRowKey={(row) => row.bookingRoom}
        isLoading={found.data === null && found.error === null}
        emptyMessage="Odası atanmamış gelen yok."
        columns={[
          {
            key: "name",
            label: "Ad soyad",
            isAlwaysVisible: true,
            render: (row) => row.name,
          },
          { key: "type", label: "Oda tipi", render: (row) => row.type },
          {
            key: "days",
            label: "Tarih",
            render: (row) =>
              `${formatDay(row.arrivalOn)} – ${formatDay(row.departureOn)}`,
          },
          {
            key: "room",
            label: "Oda",
            isAlwaysVisible: true,
            render: (row) => row.roomTitle ?? "Boş oda yok",
          },
        ]}
      />
    </WriteFormDialog>
  );
};

/** Çıkış yap: one of the rooms that are in, or all that leave together. */
const CheckOutDialog = ({
  rooms,
  onClose,
  onSaved,
}: {
  readonly rooms: readonly Pick<
    BookingRoom,
    "contact_name" | "departure_on" | "id" | "room_title" | "stay"
  >[];
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const save = useFormSave();
  const [picked, setPicked] = useState<readonly string[]>(
    rooms.map(({ id }) => id)
  );
  const options = rooms.map(({ id, room_title: title }) => ({
    value: id,
    label: title ?? "",
  }));
  const early = rooms.filter(
    ({ departure_on: day, id }) => picked.includes(id) && day > todayIso()
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Çıkış yap · ${rooms[0]?.contact_name ?? ""}`}
      description={
        rooms.length === 1
          ? `Oda ${labelIn(options, rooms[0]?.id) ?? ""} boşalır; çıkış için kimlik bildirimi beklemeye başlar.`
          : "Çıkan odaları işaretleyin; her biri boşalır ve çıkış için kimlik bildirimi beklemeye başlar."
      }
      submitLabel="Çıkış yap"
      isSubmitting={save.isSaving}
      isSubmitDisabled={picked.length === 0}
      submitDisabledReason="En az bir oda işaretleyin."
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("stays.checkOut", {
            stays: rooms
              .filter(({ id }) => picked.includes(id))
              .map(({ stay }) => stay),
          })
        );
        if (!isDone) return;
        toast.success("Çıkış yapıldı.");
        onSaved();
      }}
      size="compact"
      testId="check-out-dialog"
    >
      <FormGrid>
        {rooms.length > 1 &&
          options.map(({ value, label }) => (
            <FormGridItem key={value} span={6}>
              <Checkbox
                label={`Oda ${label}`}
                checked={picked.includes(value)}
                onChange={(event) =>
                  setPicked(
                    event.target.checked
                      ? [...picked, value]
                      : picked.filter((id) => id !== value)
                  )
                }
              />
            </FormGridItem>
          ))}
        {early.length > 0 && (
          <FormGridItem span={12}>
            <Alert tone="warning">
              Çıkış günü gelmedi. Erken çıkışta tutarı değiştirmek için önce
              çıkış tarihini değiştirin.
            </Alert>
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export {
  AddRoomDialog,
  AssignDialog,
  AutoAssignDialog,
  ChangeRoomDialog,
  CheckOutDialog,
  MoveDialog,
};
