import type { ProgramRecordDialogProps } from "@handijitcom/app-kit/program-react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { SuggestField } from "@handijitcom/app-kit/react";
import { GUEST_KINDS } from "@handijitcom/engine-accommodation";
import { formatPhone } from "@handijitcom/ui";
import type { FieldChildProps } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { labelIn } from "../kit";
import type { Page } from "../kit";

type Known = {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly phone: string | null;
};
type Slot = Parameters<
  NonNullable<ProgramRecordDialogProps["renderField"]>[string]
>[0];

/** How many are offered under the field. */
const MOST = 8;

/** A name or a phone, typed or taken from the cards there are. */
const KnownField = ({
  control,
  onPick,
  ...field
}: {
  readonly control: FieldChildProps;
  readonly label: string;
  readonly type: "tel" | "text";
  readonly value: string;
  readonly onChange: (text: string) => void;
  readonly onPick: (guest: { id: string; name: string }) => void;
}): ReactElement => {
  const { call } = useEngine();
  return (
    <SuggestField
      {...control}
      {...field}
      search={async (search) =>
        (
          await call<Page<Known>>("party.account:list", {
            ...(search.trim() === "" ? {} : { search: search.trim() }),
            limit: MOST,
          })
        ).rows.map(({ id, kind, name, phone }) => ({
          value: id,
          label: name,
          description: [
            phone === null ? null : formatPhone(phone),
            labelIn(GUEST_KINDS, kind),
          ]
            .filter(Boolean)
            .join(" · "),
        }))
      }
      onPick={({ label: name, value: id }) => onPick({ id, name })}
    />
  );
};

/**
 * The name and the phone of a new card find the ones there are already, as they are typed: the one
 * picked is opened, not written a second time.
 */
const knownGuest = (
  onPick: (id: string) => void
): NonNullable<ProgramRecordDialogProps["renderField"]> => {
  const draw = ({ control, field, label, onChange, value }: Slot) => (
    <KnownField
      control={control}
      label={label}
      type={field.kind === "phone" ? "tel" : "text"}
      value={typeof value === "string" ? value : ""}
      onChange={onChange}
      onPick={({ id }) => onPick(id)}
    />
  );
  return { name: draw, phone: draw };
};

export { KnownField, knownGuest };
