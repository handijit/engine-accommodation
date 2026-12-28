import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import {
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { MoneyField, moneyText, TextField } from "../kit";

/** İptal et, or Gelmedi: why, and what the house keeps of what was agreed. */
const EndDialog = ({
  booking,
  name,
  isNoShow,
  onClose,
  onEnded,
}: {
  readonly booking: string;
  readonly name: string;
  readonly isNoShow: boolean;
  readonly onClose: () => void;
  /** Whether money is left on its account to give back or to ask for. */
  readonly onEnded: (hasMoney: boolean) => void;
}): ReactElement => {
  const { call } = useEngine();
  const preview = useLoad(
    () =>
      call<{ fee: number; paid: number }>("bookings.cancel.preview", {
        booking,
      }),
    [booking]
  );
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState<number | null | undefined>(undefined);
  const save = useFormSave(["reason", "fee", "fate"]);
  const accept = useAccept();
  const paid = preview.data?.paid ?? 0;
  const ruled = preview.data?.fee ?? 0;
  const fee = typed === undefined ? ruled || null : typed;
  const back = paid - (fee ?? 0);
  const [fate, setFate] = useState<"back" | "kept" | null>(null);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={isNoShow ? `Gelmedi · ${name}` : `Rezervasyonu iptal et · ${name}`}
      description={
        isNoShow
          ? "Girişi yapılmamış odaları boşa çıkar; rezervasyon “Gelmedi” olarak kayıtta durur."
          : "Odaları boşa çıkar; rezervasyon nedeniyle birlikte kayıtta durur."
      }
      submitLabel={isNoShow ? "Gelmedi yaz" : "İptal et"}
      cancelLabel="Kapat"
      isSubmitting={save.isSaving}
      isDirty={reason !== "" || typed !== undefined || fate !== null}
      error={save.error}
      onSubmit={async () => {
        const isGivenBack = back > 0 && fate === "back";
        const ended = {
          booking,
          reason,
          isNoShow,
          fee: fee ?? 0,
          isGivenBack,
        };
        const isDone = await save.run(
          () =>
            (fee === null || fee === 0) && !isGivenBack
              ? isNoShow
                ? call("bookings.noShow", { booking })
                : call("bookings.cancel", { booking, reason })
              : accept(ended, (yes) =>
                  call("bookings.cancelWithFee", { ...ended, ...yes })
                ),
          back > 0 && fate === null
            ? [{ field: "fate", message: "Parayı ne yaptığınızı seçin." }]
            : []
        );
        if (!isDone) return;
        toast.success(
          isNoShow ? "Gelmedi olarak yazıldı." : "Rezervasyon iptal edildi."
        );
        onEnded(back !== 0 && !isGivenBack);
      }}
      size="compact"
      testId="end-dialog"
      reads={[preview]}
    >
      <FormGrid>
        {!isNoShow && (
          <FormGridItem span={12}>
            <TextField
              label="Neden"
              hint="İsterseniz yazın."
              value={reason}
              onChange={setReason}
              error={save.fieldError("reason")}
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <MoneyField
            label="Kesinti"
            hint={
              ruled > 0
                ? "İptal kuralınıza göre hesaplandı; değiştirebilirsiniz."
                : "Kesinti yapılmayacaksa boş bırakın."
            }
            value={fee}
            onChange={setTyped}
            error={save.fieldError("fee")}
          />
        </FormGridItem>
        {back > 0 ? (
          <FormGridItem span={12}>
            <Field
              label={
                fee === null || fee === 0
                  ? `${moneyText(paid) ?? ""} alındı`
                  : `${moneyText(paid) ?? ""} alındı, ${moneyText(back) ?? ""} artıyor`
              }
              isRequired
              error={save.fieldError("fate")}
            >
              {({ id }) => (
                <ChipGroup<"back" | "kept">
                  id={id}
                  label="Alınan para"
                  options={[
                    { value: "back", label: "Geri verdim" },
                    { value: "kept", label: "Hesabında kalsın" },
                  ]}
                  value={fate}
                  onChange={setFate}
                />
              )}
            </Field>
          </FormGridItem>
        ) : paid > 0 || back < 0 ? (
          <FormGridItem span={12}>
            <p>
              {`Ödenen ${moneyText(paid) ?? ""}. `}
              {back < 0
                ? `Misafirden ${moneyText(-back) ?? ""} istenecek.`
                : "Geri verilecek bir şey kalmıyor."}
            </p>
          </FormGridItem>
        ) : null}
      </FormGrid>
    </WriteFormDialog>
  );
};

export { EndDialog };
