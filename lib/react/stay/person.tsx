import { WriteButton } from "@handijitcom/app-kit/react";
import {
  GENDERS,
  ID_KINDS,
  NATIONALITIES,
  omit,
  TURKEY,
} from "@handijitcom/engine-accommodation";
import type { GuestIdentity } from "@handijitcom/engine-accommodation";
import {
  Checkbox,
  Combobox,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";

import { ChoiceField, TextField } from "../kit";

/** A guest of the room as the check-in writes them down. */
type Person = GuestIdentity & { readonly key: string };

const newPerson = (known: Partial<GuestIdentity> = {}): Person => ({
  firstName: "",
  lastName: "",
  nationality: TURKEY,
  idKind: "tckn",
  idNo: "",
  birthOn: null,
  gender: "",
  fatherName: "",
  motherName: "",
  isWithParent: false,
  ...known,
  key: crypto.randomUUID(),
});
/** "Ayşe Nur Yılmaz" as a first and a last name. */
const namesOf = (
  name: string
): Pick<GuestIdentity, "firstName" | "lastName"> => {
  const words = name.trim().split(/\s+/);
  return {
    firstName: words.slice(0, -1).join(" ") || (words[0] as string),
    lastName: words.length > 1 ? (words.at(-1) as string) : "",
  };
};

/** One guest's identity: what the register asks (1774 md. 2) and the notice is entered from. */
const PersonFields = ({
  person,
  title,
  errors,
  canBeWithParent,
  onChange,
  onRemove,
}: {
  readonly person: Person;
  readonly title: string;
  /** By the field's own name. */
  readonly errors: Readonly<Record<string, string>>;
  /** The first guest is no one's child. */
  readonly canBeWithParent: boolean;
  readonly onChange: (patch: Partial<Person>) => void;
  readonly onRemove?: () => void;
}): ReactElement => (
  <fieldset className="accommodation-person">
    <legend>{title}</legend>
    <FormGrid>
      <FormGridItem span={4}>
        <TextField
          label="Ad"
          isRequired
          value={person.firstName}
          error={errors["firstName"]}
          onChange={(firstName) => onChange({ firstName })}
        />
      </FormGridItem>
      <FormGridItem span={4}>
        <TextField
          label="Soyad"
          isRequired
          value={person.lastName}
          error={errors["lastName"]}
          onChange={(lastName) => onChange({ lastName })}
        />
      </FormGridItem>
      <FormGridItem span={4}>
        <Field label="Uyruk" isRequired error={errors["nationality"]}>
          {({ id, ...aria }) => (
            <Combobox<string>
              {...aria}
              id={id}
              label="Uyruk"
              options={[...NATIONALITIES]}
              value={person.nationality}
              onChange={(picked) => {
                const nationality = picked ?? TURKEY;
                onChange({
                  nationality,
                  // Another country's guest shows a passport, unless it is said otherwise.
                  idKind:
                    nationality === TURKEY
                      ? "tckn"
                      : person.idKind === "tckn"
                        ? "passport"
                        : person.idKind,
                });
              }}
              labels={{
                placeholder: "Seçin",
                searchPlaceholder: "Ülke ara",
                emptyMessage: "Bulunamadı.",
                clearLabel: "Türkiye yap",
              }}
            />
          )}
        </Field>
      </FormGridItem>
      {!person.isWithParent && (
        <>
          <FormGridItem span={4}>
            <ChoiceField<Person["idKind"]>
              label="Belge türü"
              isRequired
              options={ID_KINDS}
              value={person.idKind}
              error={errors["idKind"]}
              onChange={(idKind) => onChange({ idKind })}
            />
          </FormGridItem>
          <FormGridItem span={4}>
            <TextField
              label={person.idKind === "tckn" ? "T.C. kimlik no" : "Belge no"}
              isRequired
              value={person.idNo}
              error={errors["idNo"]}
              onChange={(idNo) => onChange({ idNo })}
            />
          </FormGridItem>
        </>
      )}
      <FormGridItem span={4}>
        <Field label="Doğum tarihi" error={errors["birthOn"]}>
          {(props) => (
            <DateField
              {...props}
              value={person.birthOn ?? ""}
              onChange={(event) =>
                onChange({ birthOn: event.target.value || null })
              }
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={4}>
        <TextField
          label="Baba adı"
          value={person.fatherName}
          error={errors["fatherName"]}
          onChange={(fatherName) => onChange({ fatherName })}
        />
      </FormGridItem>
      <FormGridItem span={4}>
        <TextField
          label="Ana adı"
          value={person.motherName}
          error={errors["motherName"]}
          onChange={(motherName) => onChange({ motherName })}
        />
      </FormGridItem>
      <FormGridItem span={4}>
        <ChoiceField<Person["gender"]>
          label="Cinsiyet"
          options={[{ value: "", label: "Yazılmadı" }, ...GENDERS]}
          value={person.gender}
          error={errors["gender"]}
          onChange={(gender) => onChange({ gender })}
        />
      </FormGridItem>
      {(canBeWithParent || onRemove !== undefined) && (
        <FormGridItem span={12}>
          <span className="accommodation-row-actions">
            {canBeWithParent && (
              <Checkbox
                label="Belgesi olmayan çocuk, velisiyle kalıyor"
                checked={person.isWithParent}
                onChange={(event) =>
                  onChange({ isWithParent: event.target.checked })
                }
              />
            )}
            {onRemove !== undefined && (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.XSMALL}
                aria-label={`${title}: çıkar`}
                onClick={onRemove}
              >
                Çıkar
              </WriteButton>
            )}
          </span>
        </FormGridItem>
      )}
    </FormGrid>
  </fieldset>
);

/** A person as the data process takes them. */
const guestInput = (person: Person): GuestIdentity => omit(person, "key");

export type { Person };
export { guestInput, namesOf, newPerson, PersonFields };
