import { RulesPanel } from "@handijitcom/app-kit/react";
import { sayError, useEngine } from "@handijitcom/app-kit/program-react";
import type {
  ChildRate,
  EarlyBooking,
} from "@handijitcom/engine-accommodation";
import { toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { refusedFields } from "../kit";
import { rateIssues, RateRows } from "../parts/rate-rows";
import type { RateRow } from "../parts/rate-rows";
import type { Contract } from "./contracts";

type Terms = {
  readonly childRates: readonly RateRow[];
  readonly earlyBooking: readonly RateRow[];
};
const rowOf = (to: number | string, percent: number): RateRow => ({
  key: `${String(to)}~${String(percent)}`,
  to: String(to),
  percent: String(percent),
});

/** Kurallar: what a child pays by this contract, and what booking early takes off. */
const ContractRules = ({
  contract,
  childRates,
  earlyBooking,
  onSaved,
}: {
  readonly contract: Contract;
  readonly childRates: readonly ChildRate[];
  readonly earlyBooking: readonly EarlyBooking[];
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [initial] = useState<Terms>(() => ({
    childRates: childRates.map(({ percent, to }) => rowOf(to, percent)),
    earlyBooking: earlyBooking.map(({ percent, until }) =>
      rowOf(until, percent)
    ),
  }));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [isSaving, setSaving] = useState(false);
  const change = (patch: Partial<Terms>): void => {
    setForm((kept) => ({ ...kept, ...patch }));
    setErrors({});
  };
  const errorOf =
    (list: keyof Terms) =>
    (index: number, field: string): string | undefined =>
      errors[`${list}.${String(index)}.${field}`];
  const save = async (): Promise<void> => {
    const missing = Object.fromEntries(
      (
        [
          ["childRates", "Yaşı yazın."],
          ["earlyBooking", "Günü seçin."],
        ] as const
      ).flatMap(([list, to]) =>
        Object.entries(
          rateIssues(form[list], { to, percent: "Oranı yazın." })
        ).map(([field, message]) => [`${list}.${field}`, message])
      )
    );
    setErrors(missing);
    if (Object.keys(missing).length > 0) return;
    setSaving(true);
    try {
      await call("agency.contract.terms", {
        contract: contract.id,
        version: contract.version,
        childRates: form.childRates.map(({ percent, to }) => ({
          to: Number(to),
          percent: Number(percent),
        })),
        earlyBooking: form.earlyBooking.map(({ percent, to }) => ({
          until: to,
          percent: Number(percent),
        })),
      });
      toast.success("Kontrat kuralları kaydedildi.");
      onSaved();
    } catch (cause) {
      const refused = refusedFields(cause);
      if (refused === null) toast.error(sayError(cause));
      else setErrors(refused);
    } finally {
      setSaving(false);
    }
  };
  const state = { isDirty: form !== initial, isSaving, onSave: save };
  return (
    <RulesPanel
      sections={[
        {
          id: "terms",
          label: "Çocuk fiyatı ve erken rezervasyon",
          ...state,
          content: (
            <>
              <RateRows
                about="Satır yazmazsanız otelin kendi çocuk fiyatı geçerlidir. Yazarsanız bu kontratla gelen çocuk, ek kişi fiyatının o yüzdesini öder."
                rows={form.childRates}
                of="age"
                toLabel="Şu yaşa kadar (dahil)"
                percentLabel="Ek kişi fiyatının"
                addLabel="Yaş aralığı ekle"
                errorOf={errorOf("childRates")}
                onChange={(rows) => change({ childRates: rows })}
              />
              <RateRows
                about="Erken rezervasyon: yazdığınız güne kadar yapılan rezervasyonun her gecesinden bu oran düşülür. Birden çok satır uyarsa en yükseği uygulanır."
                rows={form.earlyBooking}
                of="day"
                toLabel="Rezervasyonun son günü"
                percentLabel="İndirim"
                addLabel="Erken rezervasyon ekle"
                errorOf={errorOf("earlyBooking")}
                onChange={(rows) => change({ earlyBooking: rows })}
              />
            </>
          ),
        },
      ]}
    />
  );
};

export { ContractRules };
