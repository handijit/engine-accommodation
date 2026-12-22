import { todayIso } from "@handijitcom/app-kit";
import { nightCount } from "@handijitcom/engine-accommodation";
import { FormGridItem } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { DayField, plusDays, TextField, WholeField } from "../kit";
import type { BookingStart } from "../routes";

/** The days of a stay and who comes, as they are typed. */
type StayDraft = {
  readonly arrivalOn: string;
  readonly departureOn: string;
  readonly adults: number | null;
  /** The children's ages: "4, 9". */
  readonly ages: string;
};
type Asked = {
  readonly arrivalOn: string;
  readonly departureOn: string;
  readonly adults: number;
  readonly childAges: readonly number[];
};
type Errors = Readonly<Record<string, string>>;

const firstStay = ({
  arrivalOn = todayIso(),
  departureOn,
  adults = 2,
  childAges = [],
}: BookingStart = {}): StayDraft => ({
  arrivalOn,
  departureOn: departureOn ?? plusDays(arrivalOn, 1),
  adults,
  ages: childAges.join(", "),
});

/** "4, 9" or "4 9" as ages; null when it is anything else. */
const agesOf = (text: string): number[] | null => {
  const parts = text.split(/[\s,;]+/).filter((part) => part !== "");
  return parts.every((part) => /^\d{1,2}$/.test(part) && Number(part) <= 17)
    ? parts.map(Number)
    : null;
};

/** What is plainly wrong of a stay as it is typed, on its field. */
const stayIssues = (stay: StayDraft): Errors => ({
  ...(stay.arrivalOn === "" ? { arrivalOn: "Giriş gününü yazın." } : {}),
  ...(stay.departureOn === ""
    ? { departureOn: "Çıkış gününü yazın." }
    : stay.departureOn <= stay.arrivalOn
      ? { departureOn: "Çıkış girişten sonra olmalı." }
      : {}),
  ...((stay.adults ?? 0) < 1 ? { adults: "En az bir yetişkin yazın." } : {}),
  ...(agesOf(stay.ages) === null
    ? { childAges: "Yaşları 4, 9 gibi yazın; 17 yaşına kadar çocuktur." }
    : {}),
});

/** The stay as the data process is asked; null while it is not whole. */
const askedOf = (stay: StayDraft): Asked | null =>
  Object.keys(stayIssues(stay)).length > 0
    ? null
    : {
        arrivalOn: stay.arrivalOn,
        departureOn: stay.departureOn,
        adults: stay.adults as number,
        childAges: agesOf(stay.ages) as number[],
      };

/** Giriş, çıkış, yetişkin ve çocuklar: the four questions of every booking. */
const StayFields = ({
  stay,
  errors,
  onChange,
}: {
  readonly stay: StayDraft;
  readonly errors: Errors;
  readonly onChange: (patch: Partial<StayDraft>) => void;
}): ReactElement => {
  const nights = nightCount(stay);
  return (
    <>
      <FormGridItem span={6}>
        <DayField
          label="Giriş"
          value={stay.arrivalOn}
          error={errors["arrivalOn"]}
          onChange={(day) => {
            const arrivalOn = day ?? "";
            // The stay keeps its length when only its beginning moves.
            onChange(
              arrivalOn !== "" && nights > 0
                ? { arrivalOn, departureOn: plusDays(arrivalOn, nights) }
                : { arrivalOn }
            );
          }}
        />
      </FormGridItem>
      <FormGridItem span={6}>
        <DayField
          label={nights > 0 ? `Çıkış (${String(nights)} gece)` : "Çıkış"}
          value={stay.departureOn}
          error={errors["departureOn"]}
          onChange={(day) => onChange({ departureOn: day ?? "" })}
        />
      </FormGridItem>
      <FormGridItem span={6}>
        <WholeField
          label="Yetişkin"
          isRequired
          value={stay.adults}
          error={errors["adults"]}
          onChange={(adults) => onChange({ adults })}
        />
      </FormGridItem>
      <FormGridItem span={6}>
        <TextField
          label="Çocuk yaşları"
          value={stay.ages}
          placeholder="4, 9"
          hint="Çocuk yoksa boş bırakın."
          error={errors["childAges"]}
          onChange={(ages) => onChange({ ages })}
        />
      </FormGridItem>
    </>
  );
};

/** "2 yetişkin, 1 çocuk". */
const partyText = (adults: number, children: number): string =>
  `${String(adults)} yetişkin${children > 0 ? `, ${String(children)} çocuk` : ""}`;

export type { Asked, Errors, StayDraft };
export { agesOf, askedOf, firstStay, partyText, StayFields, stayIssues };
