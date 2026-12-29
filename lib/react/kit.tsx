import {
  formatDay,
  formatMoney,
  ProgramRefusalError,
  todayIso,
  totalText,
} from "@handijitcom/app-kit";
import {
  useOpen as useOpenRoute,
  useLanding as useLandingRoute,
} from "@handijitcom/app-kit/react";
import type { PaymentMethod } from "@handijitcom/app-kit/react";
import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { AttachmentApi } from "@handijitcom/domain-attachment";
import {
  DateField,
  Combobox,
  Field,
  Input,
  MoneyInput,
  ScaledInput,
  Select,
  Textarea,
  toast,
} from "@handijitcom/ui";
import type { FieldChildProps } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { createContext, useContext, useState } from "react";

import type { Route } from "./routes";

/** A record list's page as `<record>:list` answers it. */
type Page<Row> = {
  readonly rows: readonly Row[];
  readonly total: number;
  /** The count of a search stopped at its limit: there are more than `total`. */
  readonly isTotalCapped?: boolean;
};
type Named = { readonly id: string; readonly name: string };
type Option = { readonly value: string; readonly label: string };

/** The files kept beside a record; null in a program without them. */
const AttachmentsContext = createContext<AttachmentApi | null>(null);
const useAttachments = (): AttachmentApi | null =>
  useContext(AttachmentsContext);

/** The most rows a list draws; past it the search narrows. */
const LIST_LIMIT = 200;

/** Where a screen goes once a save is answered: whoever opened another page meanwhile stays there. */
const useLanding = (): ReturnType<typeof useLandingRoute<Route>> =>
  useLandingRoute<Route>();

/** What opens a record's page, for a `Reference`; nothing without an id. */
const useOpen = (): ReturnType<typeof useOpenRoute<Route>> =>
  useOpenRoute<Route>();

/** Days from a day: `2026-12-30` moved by 3. */
const plusDays = (day: string, count: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000)
    .toISOString()
    .slice(0, 10);

/** The ways to pay as the dialogs name them, and as the till keeps them. */
const METHOD_OF: Readonly<
  Record<PaymentMethod, "card" | "cash" | "wire_transfer">
> = { cash: "cash", card: "card", transfer: "wire_transfer" };

/** The label of a choice's value. */
const labelIn = (
  options: readonly Option[],
  value: string | null | undefined
): string | null =>
  options.find((option) => option.value === value)?.label ?? null;

/** A wall time (`2026-12-22T14:30`) as people write it. */
const wallText = (time: string): string =>
  `${formatDay(time.slice(0, 10))} ${time.slice(11, 16)}`;
/** The wall time some hours from now, to the full hour. */
const nowWallTime = (hours: number): string => {
  const at = new Date(Date.now() + hours * 3_600_000);
  const time = at.toLocaleTimeString("tr", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
  });
  return `${todayIso(at)}T${time.padStart(2, "0")}:00`;
};
const dayText = (day: string | null | undefined): string | null =>
  day === null || day === undefined ? null : formatDay(day);
const moneyText = (kurus: number | null | undefined): string | null =>
  kurus === null || kurus === undefined ? null : formatMoney(kurus as never);

/** An amount of a list's cell; nothing is written where there is none. */
const amountText = (kurus: number | null | undefined): string =>
  kurus === 0 ? "–" : (moneyText(kurus) ?? "–");
/** What is still to be paid, which stands out of its row. */
const LeftText = ({ kurus }: { readonly kurus: number }): ReactElement =>
  kurus > 0 ? <strong>{moneyText(kurus)}</strong> : <>{amountText(kurus)}</>;

/** The money of a record under its name: what it comes to, what is paid of it, what is left. */
const MoneyLine = ({
  amount,
  paid,
  left,
}: {
  readonly amount: number;
  readonly paid: number;
  readonly left: number;
}): ReactElement => (
  <>
    {"Tutar "}
    <strong>{amountText(amount)}</strong>
    {" · Ödenen "}
    <strong>{amountText(paid)}</strong>
    {" · Kalan "}
    <strong>{amountText(left)}</strong>
  </>
);

/** An act outside a form: what it is refused for is said in a message. */
const act = async (work: () => Promise<unknown>): Promise<void> => {
  try {
    await work();
  } catch (cause) {
    toast.error(sayError(cause));
  }
};

/** One cell's save: nothing when it is kept, else the sentence that says why not, a field's first. */
const saveCell = async (
  save: () => Promise<unknown>
): Promise<string | null> => {
  try {
    await save();
    return null;
  } catch (cause) {
    return Object.values(refusedFields(cause) ?? {})[0] ?? sayError(cause);
  }
};

type GuestChoice = Named & { readonly phone: string | null };

/** The box a guest is searched in by name or phone. */
const GuestSelect = ({
  control: { id, ...aria },
  label,
  value,
  onChange,
  exclude,
  kind,
}: {
  readonly control: FieldChildProps;
  readonly label: string;
  readonly value: Named | null;
  readonly onChange: (guest: Named | null) => void;
  /** A guest that is not offered (the one already kept). */
  readonly exclude?: string | undefined;
  /** Only cards of this kind (`agency`). */
  readonly kind?: string;
}): ReactElement => {
  const { call } = useEngine();
  const [search, setSearch] = useState("");
  const page = useLoad(
    () =>
      call<Page<GuestChoice>>("party.account:list", {
        ...(search === "" ? {} : { search }),
        ...(kind === undefined ? {} : { filters: { kind: [kind] } }),
        limit: 20,
      }),
    [search, kind]
  );
  const rows = (page.data?.rows ?? []).filter((row) => row.id !== exclude);
  const options = rows.map((row) => ({
    value: row.id,
    label:
      row.phone === null ? row.name : `${row.name} · ${row.phone.slice(-4)}`,
  }));
  const chosen =
    value === null || options.some((option) => option.value === value.id)
      ? options
      : [{ value: value.id, label: value.name }, ...options];
  return (
    <Combobox<string>
      {...aria}
      id={id}
      label={label}
      options={chosen}
      value={value?.id ?? null}
      onChange={(picked) => {
        const row = rows.find((each) => each.id === picked);
        onChange(row === undefined ? null : { id: row.id, name: row.name });
      }}
      onSearch={setSearch}
      isLoading={page.isLoading}
      labels={{
        placeholder: "Seçin",
        searchPlaceholder: "Ad ya da telefon",
        emptyMessage: "Bulunamadı.",
        clearLabel: "Seçimi kaldır",
      }}
    />
  );
};

/** A guest picked by searching name or phone. */
const GuestField = ({
  label,
  error,
  hint,
  isRequired = false,
  ...select
}: {
  readonly label: string;
  readonly value: Named | null;
  readonly onChange: (guest: Named | null) => void;
  readonly error?: string | undefined;
  readonly hint?: string;
  readonly exclude?: string;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    isRequired={isRequired}
    error={error}
    {...(hint === undefined ? {} : { hint })}
  >
    {(control) => <GuestSelect {...select} label={label} control={control} />}
  </Field>
);

/** An amount in lira, kept in kuruş. */
const MoneyField = ({
  label,
  value,
  onChange,
  error,
  hint,
  isRequired = false,
  onLeave,
}: {
  readonly label: string;
  readonly value: number | null;
  readonly onChange: (kurus: number | null) => void;
  readonly error?: string | undefined;
  readonly hint?: string;
  readonly isRequired?: boolean;
  /** The box is left, with nothing typed in it or with something. */
  readonly onLeave?: (isEmpty: boolean) => void;
}): ReactElement => (
  <Field
    label={label}
    error={error}
    isRequired={isRequired}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <MoneyInput
        {...props}
        minorDigits={2}
        currency="TL"
        value={value}
        onChange={onChange}
        {...(onLeave === undefined
          ? {}
          : {
              onBlur: (event) => {
                onLeave(event.target.value.trim() === "");
              },
            })}
      />
    )}
  </Field>
);

/** One of a few choices, from a list. */
const ChoiceField = <Value extends string>({
  label,
  options,
  value,
  onChange,
  error,
  hint,
  isRequired = false,
}: {
  readonly label: string;
  readonly options: readonly {
    readonly value: Value;
    readonly label: string;
  }[];
  readonly value: Value | null;
  readonly onChange: (value: Value) => void;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    error={error}
    isRequired={isRequired}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <Select<Value>
        {...props}
        label={label}
        options={[...options]}
        value={value}
        onChange={onChange}
        placeholder="Seçin"
      />
    )}
  </Field>
);

/** A day of a dialog; given unless it says otherwise. */
const DayField = ({
  label,
  value,
  onChange,
  error,
  hint,
  isRequired = true,
}: {
  readonly label: string;
  readonly value: string | null;
  readonly onChange: (day: string | null) => void;
  readonly error?: string | undefined;
  readonly hint?: string;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    isRequired={isRequired}
    error={error}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <DateField
        {...props}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value || null)}
      />
    )}
  </Field>
);

/** A whole number (nights, people), with its unit beside it. */
const WholeField = ({
  label,
  value,
  onChange,
  suffix,
  error,
  hint,
  isRequired = false,
}: {
  readonly label: string;
  readonly value: number | null;
  readonly onChange: (value: number | null) => void;
  readonly suffix?: string;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    error={error}
    isRequired={isRequired}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <ScaledInput
        {...props}
        scaleDigits={0}
        min={0}
        value={value}
        onChange={onChange}
        {...(suffix === undefined ? {} : { suffix })}
      />
    )}
  </Field>
);

/** A line or a few lines of text. */
const TextField = ({
  label,
  value,
  onChange,
  rows = 1,
  placeholder,
  error,
  hint,
  isRequired = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly rows?: number;
  readonly placeholder?: string;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    error={error}
    isRequired={isRequired}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) =>
      rows === 1 ? (
        <Input
          {...props}
          value={value}
          {...(placeholder === undefined ? {} : { placeholder })}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Textarea
          {...props}
          rows={rows}
          value={value}
          {...(placeholder === undefined ? {} : { placeholder })}
          onChange={(event) => onChange(event.target.value)}
        />
      )
    }
  </Field>
);

/** The fields a refusal names, by the first of each; null when it names none. */
const refusedFields = (
  cause: unknown
): Readonly<Record<string, string>> | null =>
  cause instanceof ProgramRefusalError && cause.fields.length > 0
    ? Object.fromEntries(
        cause.fields.map(({ field, message }) => [field, message])
      )
    : null;

/** The facts of a card, as many beside each other as fit. */
const Facts = ({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement => <dl className="accommodation-facts">{children}</dl>;

/** A fact: its name over its value, "–" when there is none; a wide one has its own line. */
const Fact = ({
  children,
  isWide = false,
  label,
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly isWide?: boolean;
}): ReactElement => (
  <div
    className={
      isWide
        ? "accommodation-facts__fact accommodation-facts__fact--wide"
        : "accommodation-facts__fact"
    }
  >
    <dt>{label}</dt>
    <dd>
      {children === null || children === undefined || children === ""
        ? "–"
        : children}
    </dd>
  </div>
);

/** "12 oda", or how many of them are drawn when the list is longer; "10.000+" where a count stopped. */
const countText = (page: Page<unknown> | null, noun: string): string => {
  if (page === null) return "";
  const { rows, total } = page;
  const all = `${totalText(page)} ${noun}`;
  return total > rows.length
    ? `${all}; ilk ${String(rows.length)} gösteriliyor, aramayla daraltın`
    : all;
};

export type { Named, Option, Page };
export {
  amountText,
  LeftText,
  MoneyLine,
  DayField,
  act,
  AttachmentsContext,
  ChoiceField,
  countText,
  GuestField,
  GuestSelect,
  dayText,
  Fact,
  Facts,
  labelIn,
  LIST_LIMIT,
  METHOD_OF,
  MoneyField,
  moneyText,
  nowWallTime,
  plusDays,
  refusedFields,
  saveCell,
  TextField,
  useAttachments,
  useLanding,
  useOpen,
  wallText,
  WholeField,
};
