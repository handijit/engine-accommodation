import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { useEngine, useFormSave } from "@handijitcom/app-kit/program-react";
import { toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { BookingRoomRow } from "../booking/types";
import { guestInput, newPerson, PersonFields } from "./person";
import type { Person } from "./person";

/** Konaklayan ekle: someone who came after the others; their notice waits like the others'. */
const AddSleeperDialog = ({
  room,
  onClose,
  onSaved,
}: {
  readonly room: Pick<BookingRoomRow, "room_title" | "stay">;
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

export { AddSleeperDialog };
