import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { GuestIdentity } from "@handijitcom/engine-accommodation";
import { toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { guestInput, newPerson, PersonFields } from "./person";
import type { Person } from "./person";

/** Kimliği düzelt: what was written wrong of someone in the register. */
const CorrectForm = ({
  guest,
  name,
  known,
  onClose,
  onSaved,
}: {
  readonly guest: string;
  readonly name: string;
  readonly known: GuestIdentity;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [initial] = useState(() => newPerson(known));
  const [person, setPerson] = useState<Person>(initial);
  const names = Object.keys(known);
  const save = useFormSave(names);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Kimliği düzelt · ${name}`}
      description="Kolluğa bildirdiyseniz kendi bildirim ekranınızda da düzeltin."
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={person !== initial}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("stays.guest.change", { guest, ...guestInput(person) })
        );
        if (!isDone) return;
        toast.success("Kimlik düzeltildi.");
        onSaved();
      }}
      size="standard"
      testId="correct-identity-dialog"
    >
      <PersonFields
        person={person}
        title="Kimlik"
        canBeWithParent
        errors={Object.fromEntries(
          names.flatMap((field) => {
            const said = save.fieldError(field);
            return said === undefined ? [] : [[field, said]];
          })
        )}
        onChange={(patch) => setPerson((kept) => ({ ...kept, ...patch }))}
      />
    </WriteFormDialog>
  );
};

const CorrectIdentityDialog = (props: {
  /** The guest of the stay (`stays.guest`). */
  readonly guest: string;
  readonly name: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const known = useLoad(
    () => call<GuestIdentity>("stays.guest.identity", { guest: props.guest }),
    [props.guest]
  );
  return known.data === null ? null : (
    <CorrectForm {...props} known={known.data} />
  );
};

export { CorrectIdentityDialog };
