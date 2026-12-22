import { WholeNumberInput, WriteButton } from "@handijitcom/app-kit/react";
import {
  useNumberSettings,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
import type {
  CancelRule,
  LodgingTaxRate,
} from "@handijitcom/engine-accommodation";
import {
  Checkbox,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { Fragment } from "react";

const CANCEL = "bookings.cancelRule";
type CancelForm = {
  readonly isKept: boolean;
  readonly freeDays: string;
  readonly nights: string;
};

/** İptal kesintisi: the house's own rule; without one nothing is kept and the papers say none. */
const useCancelSettings = (): SettingsSectionState => {
  const settings = useSettingsForm<CancelForm>({
    keys: [CANCEL],
    read: (values) => {
      const rule = (values[CANCEL] ?? null) as CancelRule | null;
      return {
        isKept: rule !== null,
        freeDays: rule === null ? "" : String(rule.freeDays),
        nights: rule === null ? "" : String(rule.nights),
      };
    },
    write: ({ isKept, freeDays, nights }) => ({
      [CANCEL]: isKept
        ? { freeDays: Number(freeDays), nights: Number(nights) }
        : null,
    }),
    check: (form) =>
      Object.fromEntries(
        (["freeDays", "nights"] as const).flatMap((field) =>
          form.isKept && form[field] === ""
            ? [[`${CANCEL}.${field}`, "Bir sayı yazın."]]
            : []
        )
      ),
  });
  const form = settings.form ?? { isKept: false, freeDays: "", nights: "" };
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
        <FormGridItem span={12}>
          <Checkbox
            label="Geç iptalde ve gelmeyende kesinti yap"
            checked={form.isKept}
            onChange={(event) =>
              settings.setForm({ ...form, isKept: event.target.checked })
            }
          />
        </FormGridItem>
        {form.isKept &&
          (
            [
              [
                "freeDays",
                "Kesintisiz iptal, girişten önce en az",
                "gün",
                "Bu kadar gün ya da daha önce iptal edene kesinti yapılmaz.",
              ],
              [
                "nights",
                "Geç iptalde kesilecek",
                "gece",
                "İlk gecelerin bedeli kesilir; iptal ederken değiştirebilirsiniz.",
              ],
            ] as const
          ).map(([field, label, unit, hint]) => (
            <FormGridItem key={field} span={6}>
              <Field
                label={label}
                hint={hint}
                error={settings.errors[`${CANCEL}.${field}`]}
              >
                {(props) => (
                  <WholeNumberInput
                    {...props}
                    unit={unit}
                    value={form[field]}
                    onChange={(value) =>
                      settings.setForm({ ...form, [field]: value })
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

const TAX = "folio.lodgingTax";
type TaxRow = {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly percent: string;
};

/** Konaklama vergisi: its rate by the night's own day, as the law changes it. */
const useTaxSettings = (): SettingsSectionState => {
  const settings = useSettingsForm<readonly TaxRow[]>({
    keys: [TAX],
    read: (values) =>
      ((values[TAX] ?? []) as readonly LodgingTaxRate[]).map(
        ({ from, to, rate }) => ({
          key: from,
          from,
          to: to ?? "",
          percent: String(rate / 100),
        })
      ),
    write: (rows) => ({
      [TAX]: rows.map(({ from, to, percent }) => ({
        from,
        to: to === "" ? null : to,
        rate: Number(percent) * 100,
      })),
    }),
    check: (rows) =>
      Object.fromEntries(
        rows.flatMap(({ from, percent }, index) => [
          ...(from === ""
            ? [[`${TAX}.${String(index)}.from`, "Başladığı günü yazın."]]
            : []),
          ...(percent === ""
            ? [[`${TAX}.${String(index)}.rate`, "Oranı yazın."]]
            : []),
        ])
      ),
  });
  const rows = settings.form ?? [];
  const change = (index: number, patch: Partial<TaxRow>): void =>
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
            Vergi, gecenin KDV hariç bedelinden hesaplanır ve hesaba ayrı satır
            olarak eklenir. Oran kanunla değişince yeni satır ekleyin.
          </p>
        </FormGridItem>
        {rows.map((row, index) => (
          <Fragment key={row.key}>
            {(
              [
                ["from", "İlk gece"],
                ["to", "Son gece"],
              ] as const
            ).map(([field, label]) => (
              <FormGridItem key={field} span={4}>
                <Field
                  label={label}
                  {...(field === "to"
                    ? { hint: "Sürüyorsa boş bırakın." }
                    : {})}
                  error={settings.errors[`${TAX}.${String(index)}.${field}`]}
                >
                  {(props) => (
                    <DateField
                      {...props}
                      value={row[field]}
                      onChange={(event) =>
                        change(index, { [field]: event.target.value })
                      }
                    />
                  )}
                </Field>
              </FormGridItem>
            ))}
            <FormGridItem span={4}>
              <Field
                label="Oran"
                error={settings.errors[`${TAX}.${String(index)}.rate`]}
              >
                {(props) => (
                  <WholeNumberInput
                    {...props}
                    unit="%"
                    value={row.percent}
                    onChange={(percent) => change(index, { percent })}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={12}>
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.XSMALL}
                aria-label={`${row.percent === "" ? "Yeni" : `%${row.percent}`} oranını kaldır`}
                onClick={() =>
                  settings.setForm(rows.filter((_, at) => at !== index))
                }
              >
                Kaldır
              </WriteButton>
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
                { key: crypto.randomUUID(), from: "", to: "", percent: "" },
              ])
            }
          >
            Oran ekle
          </WriteButton>
        </FormGridItem>
      </FormGrid>
    ),
  };
};

/** Firma ve acenta: the days a closed account is paid in. */
const useDueSettings = (): SettingsSectionState =>
  useNumberSettings([
    {
      key: "folio.companyDueDays",
      label: "Kapanan hesap kaç günde ödensin",
      hint: "Firma ve acenta hesabını kapatırken ödeme tarihi bu kadar sonrası olarak gelir.",
      min: 0,
      max: 365,
      refusal: "0 ile 365 gün arasında yazın.",
    },
  ]);

export { useCancelSettings, useDueSettings, useTaxSettings };
