import { formatDay } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import {
  readAll,
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ROOM_KEEPER,
  ROOM_STATES,
  ROOM_TASKS,
} from "@handijitcom/engine-accommodation";
import type { RoomState } from "@handijitcom/engine-accommodation";
import {
  Checkbox,
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ChoiceField, labelIn, TextField } from "../kit";
import type { BoardRoom, Keeper, LostItem } from "./types";

type DialogProps = {
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** The staff who keep the rooms (null while they are read), and the read a form waits for. */
const useKeepers = (): {
  readonly keepers: readonly Keeper[] | null;
  readonly read: FormRead;
} => {
  const { call } = useEngine();
  const load = useLoad(
    () =>
      readAll<Keeper & { readonly title: string | null }>(
        call,
        "staff.employee:list",
        { filters: { active: true } }
      ),
    []
  );
  return {
    keepers: load.data?.filter(({ title }) => title === ROOM_KEEPER) ?? null,
    read: load,
  };
};

/** What comes after a state when all goes well; a clean room stays so until somebody says else. */
const NEXT: Readonly<Record<RoomState, RoomState>> = {
  dirty: "clean",
  inspect: "clean",
  clean: "clean",
  out_of_order: "dirty",
};

/** What stands in a room today, in a sentence. */
const aboutRoom = (room: BoardRoom): string =>
  [
    labelIn(ROOM_STATES, room.state),
    room.task === null ? null : labelIn(ROOM_TASKS, room.task),
    room.note,
    room.guest === null
      ? null
      : `${room.guest}, ${room.departure_on === null ? "içeride" : `${formatDay(room.departure_on)} gününe kadar`}`,
    room.arrival === null ? null : `bugün gelecek: ${room.arrival}`,
  ]
    .filter(Boolean)
    .join(" · ");

/** A room's state, who is given it, and what is broken in it. */
const RoomDialog = ({
  room,
  to,
  onClose,
  onSaved,
}: DialogProps & {
  readonly room: BoardRoom;
  /** The state it was dropped on. */
  readonly to?: RoomState | undefined;
}): ReactElement => {
  const { call } = useEngine();
  const { keepers, read } = useKeepers();
  const [first] = useState({
    state: to ?? NEXT[room.state],
    staff: room.staff ?? "",
    note: "",
    until: "",
  });
  const [draft, setDraft] = useState(first);
  const save = useFormSave(["room", "note", "until", "staff"]);
  const change = (patch: Partial<typeof first>): void =>
    setDraft((kept) => ({ ...kept, ...patch }));
  const { note, staff, state, until } = draft;
  const isBroken = state === "out_of_order";
  const isKept = state === room.state;
  // Only a room that is still to be done has somebody on it.
  const isGiven = !isBroken && state !== "clean";
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Oda ${room.title}`}
      description={aboutRoom(room)}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={draft !== first}
      error={save.error ?? save.fieldError("room") ?? null}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          if (isBroken && !isKept)
            await call("housekeeping.fault", {
              room: room.id,
              note,
              until: until || null,
            });
          else if (!isBroken && !isKept)
            await call("housekeeping.setStatus", {
              rooms: [room.id],
              status: state,
            });
          if (isGiven && (staff !== (room.staff ?? "") || !isKept))
            await call("housekeeping.assign", {
              room: room.id,
              staff: staff || null,
            });
        });
        if (!isDone) return;
        toast.success(
          `Oda ${room.title}: ${String(labelIn(ROOM_STATES, state)).toLocaleLowerCase("tr-TR")}.`
        );
        onSaved();
      }}
      size="compact"
      testId="room-state"
      reads={[read]}
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Durum">
            {({ id }) => (
              <ChipGroup<RoomState>
                id={id}
                label="Durum"
                options={[...ROOM_STATES]}
                value={state}
                onChange={(next) => {
                  if (next !== null) change({ state: next });
                }}
              />
            )}
          </Field>
        </FormGridItem>
        {isBroken && !isKept && (
          <>
            <FormGridItem span={12}>
              <TextField
                label="Ne arızalı"
                isRequired
                value={note}
                placeholder="Klima çalışmıyor"
                error={save.fieldError("note")}
                onChange={(next) => change({ note: next })}
              />
            </FormGridItem>
            <FormGridItem span={12}>
              <Field
                label="Yeniden satılacağı gün"
                error={save.fieldError("until")}
                hint="O güne kadar satılmaz. Boş bırakırsanız oda satışta kalır."
              >
                {(props) => (
                  <DateField
                    {...props}
                    value={until}
                    onChange={(event) => change({ until: event.target.value })}
                  />
                )}
              </Field>
            </FormGridItem>
          </>
        )}
        {isGiven && keepers !== null && keepers.length > 0 && (
          <FormGridItem span={12}>
            <ChoiceField<string>
              label="Görevli"
              options={[
                { value: "", label: "Dağıtılmadı" },
                ...keepers.map(({ id, name }) => ({ value: id, label: name })),
              ]}
              value={staff}
              error={save.fieldError("staff")}
              onChange={(next) => change({ staff: next })}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Bugünü dağıt: the day's rooms shared among who works today. */
const ShareForm = ({
  keepers,
  rooms,
  onClose,
  onSaved,
}: DialogProps & {
  readonly keepers: readonly Keeper[];
  readonly rooms: readonly BoardRoom[];
}): ReactElement => {
  const { call } = useEngine();
  const [first] = useState({
    staff: keepers.map(({ id }) => id) as readonly string[],
    again: false,
  });
  const [draft, setDraft] = useState(first);
  const save = useFormSave(["staff"]);
  const { again, staff } = draft;
  const waiting = rooms.filter(
    ({ staff: given, task }) =>
      task !== null && task !== "fault" && (again || given === null)
  ).length;
  const given = rooms.some(
    ({ staff: one, task }) => one !== null && task !== "fault"
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Bugünü dağıt"
      description={
        waiting === 0
          ? "Dağıtılmayan görev kalmadı."
          : `${String(waiting)} oda, seçtiğiniz görevlilere eşit dağıtılır; yan yana odalar aynı kişiye gider.`
      }
      submitLabel="Dağıt"
      isSubmitting={save.isSaving}
      isDirty={draft !== first}
      error={save.error ?? save.fieldError("staff") ?? null}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("housekeeping.distribute", { staff, again })
        );
        if (!isDone) return;
        toast.success(`${String(waiting)} oda dağıtıldı.`);
        onSaved();
      }}
      size="compact"
      testId="share-rooms"
    >
      <FormGrid>
        {keepers.map(({ id, name }) => (
          <FormGridItem span={12} key={id}>
            <Checkbox
              label={name}
              checked={staff.includes(id)}
              onChange={(event) =>
                setDraft((kept) => ({
                  ...kept,
                  staff: event.target.checked
                    ? [...kept.staff, id]
                    : kept.staff.filter((one) => one !== id),
                }))
              }
            />
          </FormGridItem>
        ))}
        {given && (
          <FormGridItem span={12}>
            <Checkbox
              label="Dağıtılmış odaları da yeniden dağıt"
              checked={again}
              onChange={(event) =>
                setDraft((kept) => ({ ...kept, again: event.target.checked }))
              }
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Teslim et / Elden çıkar: where an item that was found goes. */
const CloseItemDialog = ({
  item,
  outcome,
  onClose,
  onSaved,
}: DialogProps & {
  readonly item: LostItem;
  readonly outcome: "disposed" | "returned";
}): ReactElement => {
  const { call, print } = useEngine();
  const [to, setTo] = useState("");
  const save = useFormSave(["to"]);
  const isReturned = outcome === "returned";
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${isReturned ? "Teslim et" : "Elden çıkar"} · ${item.description}`}
      description={
        isReturned
          ? "Alan kişinin kimliğini görün; tutanağı kayıttan sonra yazdırıp imzalatın."
          : "Sahibi çıkmayan eşyanın kaydı kapanır; kayıt silinmez."
      }
      submitLabel={isReturned ? "Teslim et" : "Elden çıkar"}
      isSubmitting={save.isSaving}
      isDirty={to !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("housekeeping.lostItem.close", { item: item.id, outcome, to })
        );
        if (!isDone) return;
        toast.success(
          `${item.code} ${isReturned ? "teslim edildi" : "elden çıkarıldı"}.`,
          isReturned
            ? {
                action: {
                  label: "Tutanağı yazdır",
                  onClick: () =>
                    void print({ output: "lost-item", record: item.id }),
                },
              }
            : {}
        );
        onSaved();
      }}
      size="compact"
      testId="close-item"
    >
      {isReturned && (
        <FormGrid>
          <FormGridItem span={12}>
            <TextField
              label="Teslim alan"
              isRequired
              value={to}
              error={save.fieldError("to")}
              onChange={setTo}
            />
          </FormGridItem>
        </FormGrid>
      )}
    </WriteFormDialog>
  );
};

export { CloseItemDialog, RoomDialog, ShareForm, useKeepers };
