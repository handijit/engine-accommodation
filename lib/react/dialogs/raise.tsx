import { formatPct } from "@handijitcom/app-kit";
import { TableCard, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useLoad,
  useFormSave,
} from "@handijitcom/app-kit/program-react";
import { NO_SEASON } from "@handijitcom/engine-accommodation";
import type { Season } from "@handijitcom/engine-accommodation";
import {
  ChipGroup,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  PercentInput,
  Select,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { MoneyField, moneyText } from "../kit";
import { readOnlyAs } from "../parts/record-table";

type Kind = "percent" | "amount";
type RaisedRow = {
  readonly seq: number;
  readonly label: string;
  readonly before: number;
  readonly after: number;
};

const STEPS = [
  { value: "100", label: "1,00 TL" },
  { value: "500", label: "5,00 TL" },
  { value: "1000", label: "10,00 TL" },
  { value: "5000", label: "50,00 TL" },
];

/** Toplu değiştir: every price, or some types' and seasons', by a rate or an amount. */
const RaiseDialog = ({
  types,
  seasons,
  from,
  contract,
  onClose,
  onRaised,
}: {
  readonly types: readonly { readonly id: string; readonly name: string }[];
  readonly seasons: readonly Season[];
  readonly from: string;
  /** The contract whose list it is; null: the house's own. */
  readonly contract: string | null;
  readonly onClose: () => void;
  readonly onRaised: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [form, setForm] = useState<{
    kind: Kind;
    isLess: boolean;
    percent: number | null;
    amount: number | null;
    step: string;
    types: string[];
    seasons: string[];
    effectiveFrom: string;
  }>({
    kind: "percent",
    isLess: false,
    percent: null,
    amount: null,
    step: "1000",
    types: [],
    seasons: [],
    effectiveFrom: from,
  });
  const change = (patch: Partial<typeof form>): void =>
    setForm({ ...form, ...patch });
  const size = form.kind === "percent" ? form.percent : form.amount;
  const signed = (size ?? 0) * (form.isLess ? -1 : 1);
  const input = {
    contract,
    change:
      form.kind === "percent"
        ? { kind: "percent", percent: signed }
        : { kind: "amount", amount: signed },
    step: Number(form.step),
    roomTypes: form.types,
    seasons: form.seasons,
    effectiveFrom: form.effectiveFrom,
  };
  const isReady = signed !== 0 && form.effectiveFrom !== "";
  const preview = useLoad(
    async () =>
      isReady
        ? call<{ raised: readonly RaisedRow[] }>(
            "pricing.tariff.raisePreview",
            input
          )
        : null,
    [JSON.stringify(input)]
  );
  const raised = isReady ? (preview.data?.raised ?? []) : [];
  const save = useFormSave(["effectiveFrom"]);
  // Said on the field once "Taslağa yaz" was pressed without it.
  const [isAsked, setAsked] = useState(false);
  const missing = (isEmpty: boolean, text: string): string | undefined =>
    isAsked && isEmpty ? text : undefined;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Fiyatları toplu değiştir"
      description="Yeni fiyatlar taslağa yazılır; siz yürürlüğe koyana kadar kullanılmaz."
      submitLabel="Taslağa yaz"
      isSubmitting={save.isSaving}
      isSubmitDisabled={isReady && raised.length === 0}
      submitDisabledReason="Bu seçimle değişen fiyat yok."
      isDirty={size !== null}
      error={save.error ?? (isReady ? preview.error : null)}
      onSubmit={async () => {
        setAsked(true);
        if (!isReady) return;
        const isDone = await save.run(() =>
          call("pricing.tariff.bulkRaise", input)
        );
        if (!isDone) return;
        toast.success(`${String(raised.length)} fiyat taslağa yazıldı.`);
        onRaised();
      }}
      size="standard"
      testId="raise-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <Field label="Nasıl?">
            {({ id }) => (
              <ChipGroup<Kind>
                id={id}
                label="Nasıl?"
                options={[
                  { value: "percent", label: "Oranla" },
                  { value: "amount", label: "Tutarla" },
                ]}
                value={form.kind}
                onChange={(kind) => {
                  if (kind !== null) change({ kind });
                }}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Yönü">
            {({ id }) => (
              <ChipGroup<"up" | "down">
                id={id}
                label="Yönü"
                options={[
                  { value: "up", label: "Artır" },
                  { value: "down", label: "İndir" },
                ]}
                value={form.isLess ? "down" : "up"}
                onChange={(way) => {
                  if (way !== null) change({ isLess: way === "down" });
                }}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          {form.kind === "percent" ? (
            <Field
              label="Oran"
              isRequired
              error={missing(signed === 0, "Oranı yazın.")}
            >
              {(props) => (
                <PercentInput
                  {...props}
                  value={form.percent}
                  onChange={(percent) => change({ percent })}
                />
              )}
            </Field>
          ) : (
            <MoneyField
              label="Tutar"
              isRequired
              error={missing(signed === 0, "Tutarı yazın.")}
              value={form.amount}
              onChange={(amount) => change({ amount })}
            />
          )}
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Yuvarlama" hint="Yeni fiyat bunun katı olur.">
            {(props) => (
              <Select<string>
                {...props}
                label="Yuvarlama"
                options={STEPS}
                value={form.step}
                onChange={(step) => change({ step })}
              />
            )}
          </Field>
        </FormGridItem>
        {types.length > 1 && (
          <FormGridItem span={12}>
            <Field label="Oda tipleri" hint="Hiçbiri seçilmezse hepsi değişir.">
              {({ id }) => (
                <ChipGroup<string>
                  id={id}
                  label="Oda tipleri"
                  isMultiple
                  options={types.map((one) => ({
                    value: one.id,
                    label: one.name,
                  }))}
                  value={form.types}
                  onChange={(chosen) => change({ types: chosen })}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        {seasons.length > 0 && (
          <FormGridItem span={12}>
            <Field label="Sezonlar" hint="Hiçbiri seçilmezse hepsi değişir.">
              {({ id }) => (
                <ChipGroup<string>
                  id={id}
                  label="Sezonlar"
                  isMultiple
                  options={[
                    { value: NO_SEASON, label: "Sezon dışı" },
                    ...seasons.map(({ code, name }) => ({
                      value: code,
                      label: name,
                    })),
                  ]}
                  value={form.seasons}
                  onChange={(chosen) => change({ seasons: chosen })}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <Field
            label="Geçerli olduğu ilk gün"
            isRequired
            error={
              missing(form.effectiveFrom === "", "Günü seçin.") ??
              save.fieldError("effectiveFrom")
            }
          >
            {(props) => (
              <DateField
                {...props}
                value={form.effectiveFrom}
                onChange={(event) =>
                  change({ effectiveFrom: event.target.value })
                }
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
      {raised.length > 0 && (
        <TableCard title={`Yeni fiyatlar (${String(raised.length)})`}>
          <DataTable<RaisedRow>
            label="Yeni fiyatlar"
            rows={raised}
            getRowKey={(row) => String(row.seq)}
            hasViewportCap
            columns={readOnlyAs("computed", [
              {
                key: "label",
                label: "Fiyat",
                isAlwaysVisible: true,
                render: (row) => row.label,
              },
              {
                key: "before",
                label: "Şimdiki",
                isMoney: true,
                render: (row) => moneyText(row.before),
              },
              {
                key: "after",
                label: "Yeni",
                isMoney: true,
                render: (row) => moneyText(row.after),
              },
              {
                key: "change",
                label: "Fark",
                isNumeric: true,
                render: (row) =>
                  row.before === 0
                    ? "–"
                    : formatPct(
                        Math.round(
                          ((row.after - row.before) * 10_000) / row.before
                        ) as never
                      ),
              },
            ])}
          />
        </TableCard>
      )}
    </WriteFormDialog>
  );
};

export { RaiseDialog };
