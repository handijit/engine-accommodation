import { WholeNumberInput, WriteButton } from "@handijitcom/app-kit/react";
import {
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { Fragment } from "react";

/** A percentage up to an age or a day, as it is typed. */
type RateRow = {
  readonly key: string;
  readonly to: string;
  readonly percent: string;
};
type RateField = "percent" | "to";

/** What is not written yet of the rows, by row and field (`0.to`). */
const rateIssues = (
  rows: readonly RateRow[],
  empty: Readonly<Record<RateField, string>>
): Readonly<Record<string, string>> =>
  Object.fromEntries(
    rows.flatMap((row, index) =>
      (["to", "percent"] as const).flatMap((field) =>
        row[field] === "" ? [[`${String(index)}.${field}`, empty[field]]] : []
      )
    )
  );

/** Percentages by age or by day: a row each, added and taken out. */
const RateRows = ({
  about,
  rows,
  of,
  toLabel,
  percentLabel,
  addLabel,
  errorOf,
  onChange,
}: {
  /** What the rows mean, over them. */
  readonly about: string;
  readonly rows: readonly RateRow[];
  /** What a row goes up to. */
  readonly of: "age" | "day";
  readonly toLabel: string;
  readonly percentLabel: string;
  readonly addLabel: string;
  readonly errorOf: (index: number, field: RateField) => string | undefined;
  readonly onChange: (rows: readonly RateRow[]) => void;
}): ReactElement => {
  const set = (index: number, patch: Partial<RateRow>): void =>
    onChange(
      rows.map((row, at) => (at === index ? { ...row, ...patch } : row))
    );
  return (
    <FormGrid>
      <FormGridItem span={12}>
        <p>{about}</p>
      </FormGridItem>
      {rows.map((row, index) => (
        <Fragment key={row.key}>
          <FormGridItem span={4}>
            <Field label={toLabel} error={errorOf(index, "to")}>
              {(props) =>
                of === "day" ? (
                  <DateField
                    {...props}
                    value={row.to}
                    onChange={(event) => set(index, { to: event.target.value })}
                  />
                ) : (
                  <WholeNumberInput
                    {...props}
                    unit="yaş"
                    value={row.to}
                    onChange={(to) => set(index, { to })}
                  />
                )
              }
            </Field>
          </FormGridItem>
          <FormGridItem span={4}>
            <Field label={percentLabel} error={errorOf(index, "percent")}>
              {(props) => (
                <WholeNumberInput
                  {...props}
                  unit="%"
                  value={row.percent}
                  onChange={(percent) => set(index, { percent })}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={4}>
            <div className="accommodation-season-end">
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.XSMALL}
                aria-label={`${toLabel} ${row.to}: satırı kaldır`}
                onClick={() => onChange(rows.filter((_, at) => at !== index))}
              >
                Kaldır
              </WriteButton>
            </div>
          </FormGridItem>
        </Fragment>
      ))}
      <FormGridItem span={12}>
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          onClick={() =>
            onChange([
              ...rows,
              { key: crypto.randomUUID(), to: "", percent: "" },
            ])
          }
        >
          {addLabel}
        </WriteButton>
      </FormGridItem>
    </FormGrid>
  );
};

export type { RateRow };
export { rateIssues, RateRows };
