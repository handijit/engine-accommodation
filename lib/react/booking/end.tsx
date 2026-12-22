import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { FormGrid, FormGridItem, toast } from "@handijitcom/ui";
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
  const save = useFormSave(["reason", "fee"]);
  const paid = preview.data?.paid ?? 0;
  const ruled = preview.data?.fee ?? 0;
  const fee = typed === undefined ? ruled || null : typed;
  const back = paid - (fee ?? 0);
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
      isSubmitDisabled={preview.data === null}
      submitDisabledReason="Kesinti hesaplanıyor."
      isDirty={reason !== "" || typed !== undefined}
      error={save.error ?? preview.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          fee === null || fee === 0
            ? isNoShow
              ? call("bookings.noShow", { booking })
              : call("bookings.cancel", { booking, reason })
            : call("bookings.cancelWithFee", {
                booking,
                reason,
                isNoShow,
                fee,
              })
        );
        if (!isDone) return;
        toast.success(
          isNoShow ? "Gelmedi olarak yazıldı." : "Rezervasyon iptal edildi."
        );
        onEnded(back !== 0);
      }}
      size="compact"
      testId="end-dialog"
    >
      <FormGrid>
        {!isNoShow && (
          <FormGridItem span={12}>
            <TextField
              label="Neden"
              isRequired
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
        {(paid > 0 || back < 0) && (
          <FormGridItem span={12}>
            <p>
              {`Ödenen ${moneyText(paid) ?? ""}. `}
              {back > 0
                ? `Misafire ${moneyText(back) ?? ""} iade edilecek; hesabından iade edin.`
                : back < 0
                  ? `Misafirden ${moneyText(-back) ?? ""} istenecek.`
                  : "İade edilecek bir şey kalmıyor."}
            </p>
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export { EndDialog };
