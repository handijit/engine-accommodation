import { todayIso } from "@handijitcom/app-kit";
import { WholeNumberInput, WriteButton } from "@handijitcom/app-kit/react";
import {
  RecordListSettings,
  useEngine,
  useLoad,
  useNumberSettings,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
import {
  BOARDS,
  EXTRA_PER,
  FORM_FIELDS,
} from "@handijitcom/engine-accommodation";
import type { ChildRate, Season } from "@handijitcom/engine-accommodation";
import {
  Alert,
  Checkbox,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { Fragment, useState } from "react";

import { act, labelIn, moneyText } from "../kit";
import type { Page } from "../kit";

type ExtraRow = {
  readonly id: string;
  readonly name: string;
  readonly per: string;
  readonly sale_price: number | null;
  readonly active: boolean;
};

/** Ek hizmetler: what is sold beside the room; the ready list is one press while there is none. */
const ExtraSettings = (): ReactElement => {
  const { call, term, lower } = useEngine();
  const [round, setRound] = useState(0);
  const count = useLoad(
    () => call<Page<ExtraRow>>("pricing.extra:list", { limit: 1 }),
    [round]
  );
  return (
    <>
      {count.data?.total === 0 && (
        <Alert
          tone="info"
          action={
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.XSMALL}
              onClick={() =>
                void act(async () => {
                  await call("pricing.setup");
                  toast.success("Hazır ek hizmetler eklendi.");
                  setRound((value) => value + 1);
                })
              }
            >
              Hazır listeyi ekle
            </WriteButton>
          }
        >
          Minibar, kahvaltı, transfer, ek yatak ve çamaşırla başlayabilirsiniz;
          fiyatını yazdığınızı kullanıma alın.
        </Alert>
      )}
      <RecordListSettings<ExtraRow>
        key={round}
        record="extra_service"
        fields={FORM_FIELDS.extra}
        label={term("extra.plural")}
        addLabel={`Yeni ${lower("extra")}`}
        emptyMessage={`Henüz ${lower("extra")} yok.`}
        onChanged={count.reload}
        columns={[
          {
            key: "name",
            label: "Ad",
            isAlwaysVisible: true,
            render: (row) => row.name,
          },
          {
            key: "per",
            label: "Birim",
            render: (row) => labelIn(EXTRA_PER, row.per) ?? "–",
          },
          {
            key: "price",
            label: "Fiyat",
            isMoney: true,
            render: (row) =>
              row.sale_price === null || row.sale_price === 0
                ? "–"
                : moneyText(Math.round(row.sale_price / 100)),
          },
          {
            key: "active",
            label: "Kullanımda",
            render: (row) => (row.active ? "Evet" : "Hayır"),
          },
        ]}
      />
    </>
  );
};

const KEY = "pricing.seasons";
type SeasonForm = readonly Season[];

const isYearly = ({ from }: Season): boolean => from.length === 5;
/** A season's day as a date field takes it: a yearly one is shown in this year. */
const dateOf = (day: string): string =>
  day.length === 5 ? `${todayIso().slice(0, 4)}-${day}` : day;
const dayOf = (date: string, yearly: boolean): string =>
  yearly ? date.slice(5) : date;

/** Sezonlar: the days the price list has lines of their own for. */
const useSeasonSettings = (): SettingsSectionState => {
  const settings = useSettingsForm<SeasonForm>({
    keys: [KEY],
    read: (values) => (values[KEY] ?? []) as SeasonForm,
    write: (seasons) => ({ [KEY]: seasons }),
  });
  const seasons = settings.form ?? [];
  const change = (index: number, patch: Partial<Season>): void =>
    settings.setForm(
      seasons.map((season, at) =>
        at === index ? { ...season, ...patch } : season
      )
    );
  const errorOf = (index: number, field: string): string | undefined =>
    settings.errors[`${KEY}.${String(index)}.${field}`];
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
        {seasons.length === 0 && (
          <FormGridItem span={12}>
            <p>
              Sezon yok; fiyatlar bütün yıl aynıdır. Sezon eklerseniz fiyat
              listesinde o günler için ayrı satır açılır.
            </p>
          </FormGridItem>
        )}
        {seasons.map((season, index) => (
          <Fragment key={season.code}>
            <FormGridItem span={3}>
              <Field label="Sezon" error={errorOf(index, "name")}>
                {(props) => (
                  <Input
                    {...props}
                    value={season.name}
                    onChange={(event) =>
                      change(index, { name: event.target.value })
                    }
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={3}>
              <Field label="İlk gün" error={errorOf(index, "from")}>
                {(props) => (
                  <DateField
                    {...props}
                    value={season.from === "" ? "" : dateOf(season.from)}
                    onChange={(event) =>
                      change(index, {
                        from: dayOf(event.target.value, isYearly(season)),
                      })
                    }
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={3}>
              <Field label="Son gün" error={errorOf(index, "to")}>
                {(props) => (
                  <DateField
                    {...props}
                    value={season.to === "" ? "" : dateOf(season.to)}
                    onChange={(event) =>
                      change(index, {
                        to: dayOf(event.target.value, isYearly(season)),
                      })
                    }
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={3}>
              <div className="accommodation-season-end">
                <Checkbox
                  label="Her yıl"
                  checked={isYearly(season)}
                  onChange={(event) => {
                    const yearly = event.target.checked;
                    change(index, {
                      from: dayOf(dateOf(season.from), yearly),
                      to: dayOf(dateOf(season.to), yearly),
                    });
                  }}
                />
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.XSMALL}
                  aria-label={`${season.name} sezonunu kaldır`}
                  onClick={() =>
                    settings.setForm(seasons.filter((_, at) => at !== index))
                  }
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
              settings.setForm([
                ...seasons,
                {
                  code: crypto.randomUUID().slice(0, 8),
                  name: "",
                  from: "06-15",
                  to: "09-15",
                },
              ])
            }
          >
            Sezon ekle
          </WriteButton>
        </FormGridItem>
      </FormGrid>
    ),
  };
};

/** Satılan pansiyon tipleri: the lists offer these alone. */
const useBoardSettings = (): SettingsSectionState => {
  const key = "pricing.boards";
  const settings = useSettingsForm<readonly string[]>({
    keys: [key],
    read: (values) => (values[key] ?? []) as readonly string[],
    write: (boards) => ({ [key]: [...boards] }),
  });
  const chosen = settings.form ?? [];
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
        {BOARDS.map(({ value, label }) => (
          <FormGridItem key={value} span={4}>
            <Checkbox
              label={label}
              checked={chosen.includes(value)}
              onChange={(event) =>
                settings.setForm(
                  BOARDS.map((board) => board.value).filter((board) =>
                    board === value
                      ? event.target.checked
                      : chosen.includes(board)
                  )
                )
              }
            />
          </FormGridItem>
        ))}
        {settings.errors[key] !== undefined && (
          <FormGridItem span={12}>
            <Alert tone="danger">{settings.errors[key]}</Alert>
          </FormGridItem>
        )}
      </FormGrid>
    ),
  };
};

/** The nights of the week by the day they begin on, Monday first. */
const NIGHTS = [
  { day: 1, label: "Pazartesi" },
  { day: 2, label: "Salı" },
  { day: 3, label: "Çarşamba" },
  { day: 4, label: "Perşembe" },
  { day: 5, label: "Cuma" },
  { day: 6, label: "Cumartesi" },
  { day: 0, label: "Pazar" },
] as const;

/** Hafta sonu geceleri: the nights the list's weekend price is for. */
const useWeekendSettings = (): SettingsSectionState => {
  const key = "pricing.weekendNights";
  const settings = useSettingsForm<readonly number[]>({
    keys: [key],
    read: (values) => (values[key] ?? []) as readonly number[],
    write: (nights) => ({ [key]: [...nights] }),
  });
  const chosen = settings.form ?? [];
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
        <FormGridItem span={12}>
          <p>
            İşaretli günlerin akşamı başlayan geceler hafta sonu fiyatıyla
            satılır.
          </p>
        </FormGridItem>
        {NIGHTS.map(({ day, label }) => (
          <FormGridItem key={day} span={3}>
            <Checkbox
              label={label}
              checked={chosen.includes(day)}
              onChange={(event) =>
                settings.setForm(
                  NIGHTS.map((night) => night.day).filter((night) =>
                    night === day
                      ? event.target.checked
                      : chosen.includes(night)
                  )
                )
              }
            />
          </FormGridItem>
        ))}
      </FormGrid>
    ),
  };
};

/** A child's row as it is typed. */
type RateRow = {
  readonly key: string;
  readonly to: string;
  readonly percent: string;
};

/** Çocuk fiyatı: what a child of an age pays of an extra person's price. */
const useChildSettings = (): SettingsSectionState => {
  const key = "pricing.childRates";
  const settings = useSettingsForm<readonly RateRow[]>({
    keys: [key],
    read: (values) =>
      ((values[key] ?? []) as readonly ChildRate[]).map(({ to, percent }) => ({
        key: `${String(to)}~${String(percent)}`,
        to: String(to),
        percent: String(percent),
      })),
    write: (rows) => ({
      [key]: rows.map(({ to, percent }) => ({
        to: Number(to),
        percent: Number(percent),
      })),
    }),
    check: (rows) =>
      Object.fromEntries(
        rows.flatMap((row, index) =>
          (["to", "percent"] as const).flatMap((field) =>
            row[field] === ""
              ? [[`${key}.${String(index)}.${field}`, "Bir sayı yazın."]]
              : []
          )
        )
      ),
  });
  const rows = settings.form ?? [];
  const change = (index: number, patch: Partial<RateRow>): void =>
    settings.setForm(
      rows.map((row, at) => (at === index ? { ...row, ...patch } : row))
    );
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
        <FormGridItem span={12}>
          <p>
            Çocuk, ek kişi fiyatının yazdığınız yüzdesini öder; 0 ücretsizdir.
            Yazdığınız yaşlardan büyük çocuk yetişkin gibi hesaplanır.
          </p>
        </FormGridItem>
        {rows.map((row, index) => (
          <Fragment key={row.key}>
            {(
              [
                ["to", "Şu yaşa kadar (dahil)", "yaş"],
                ["percent", "Ek kişi fiyatının", "%"],
              ] as const
            ).map(([field, label, unit]) => (
              <FormGridItem key={field} span={4}>
                <Field
                  label={label}
                  error={settings.errors[`${key}.${String(index)}.${field}`]}
                >
                  {(props) => (
                    <WholeNumberInput
                      {...props}
                      unit={unit}
                      value={row[field]}
                      onChange={(value) => change(index, { [field]: value })}
                    />
                  )}
                </Field>
              </FormGridItem>
            ))}
            <FormGridItem span={4}>
              <div className="accommodation-season-end">
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.XSMALL}
                  aria-label={`${row.to} yaş satırını kaldır`}
                  onClick={() =>
                    settings.setForm(rows.filter((_, at) => at !== index))
                  }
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
              settings.setForm([
                ...rows,
                { key: crypto.randomUUID(), to: "", percent: "" },
              ])
            }
          >
            Yaş aralığı ekle
          </WriteButton>
        </FormGridItem>
      </FormGrid>
    ),
  };
};

/** Opsiyon: how long a room is kept without a word. */
const useOptionSettings = (): SettingsSectionState =>
  useNumberSettings([
    {
      key: "bookings.optionHours",
      label: "Opsiyon kaç saat sürsün",
      hint: "Opsiyonlu rezervasyonda bitiş zamanı bu kadar sonrası olarak gelir; değiştirebilirsiniz.",
      min: 1,
      max: 720,
      refusal: "1 ile 720 saat arasında yazın.",
    },
  ]);

/** Giriş ve çıkış saati: what the papers and the calendar say. */
const useTimeSettings = (): SettingsSectionState => {
  const fields = [
    { key: "core.checkInTime", label: "Giriş saati" },
    { key: "core.checkOutTime", label: "Çıkış saati" },
  ] as const;
  const settings = useSettingsForm<Readonly<Record<string, string>>>({
    keys: fields.map(({ key }) => key),
    read: (values) =>
      Object.fromEntries(
        fields.map(({ key }) => [key, String(values[key] ?? "")])
      ),
    write: (form) => form,
  });
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
        {fields.map(({ key, label }) => (
          <FormGridItem key={key} span={4}>
            <Field label={label} error={settings.errors[key]}>
              {(props) => (
                <Input
                  {...props}
                  type="time"
                  value={settings.form?.[key] ?? ""}
                  onChange={(event) =>
                    settings.setForm({
                      ...settings.form,
                      [key]: event.target.value,
                    })
                  }
                />
              )}
            </Field>
          </FormGridItem>
        ))}
      </FormGrid>
    ),
  };
};

export {
  ExtraSettings,
  useBoardSettings,
  useChildSettings,
  useOptionSettings,
  useSeasonSettings,
  useTimeSettings,
  useWeekendSettings,
};
