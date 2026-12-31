import { formatDay } from "@handijitcom/app-kit";
import {
  PatternState,
  Reference,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { ReverseMovementDialog } from "@handijitcom/domain-treasury/react";
import type { ReverseMovementDialogProps } from "@handijitcom/domain-treasury/react";
import {
  MOVEMENT_KINDS,
  PAYMENT_WAYS,
} from "@handijitcom/engine-accommodation";
import { formatMoney, toast, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { Fact, Facts, labelIn, useOpen } from "../kit";

/** A movement of the till as `billing.payment.detail` answers it. */
type Payment = Omit<ReverseMovementDialogProps["movement"], "undo"> & {
  readonly number: string | null;
  readonly method: string | null;
  readonly partyName: string | null;
  /** The card of who paid; null: it is of nobody's. */
  readonly guest: string | null;
  readonly description: string | null;
  /** Null: nothing of it is left to take back. */
  readonly undo: ReverseMovementDialogProps["movement"]["undo"] | null;
  /** The closed account it is on: opened again first, its money goes back then. */
  readonly closedAccount: string | null;
  readonly isTakenBack: boolean;
};

/**
 * Money that moved: its facts, its receipt to print and, while it can be, "Geri al" (the money
 * goes back out of the same till and the debt opens again).
 */
const PaymentDialog = ({
  movement,
  onClose,
  onChanged,
}: {
  readonly movement: string;
  readonly onClose: () => void;
  /** It was taken back. */
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const open = useOpen();
  const [isReversing, setReversing] = useState(false);
  const load = useLoad(
    () => call<Payment>("billing.payment.detail", { movement }),
    [movement]
  );
  const payment = load.data;
  const openGuest = open("guest", payment?.guest);
  if (isReversing && payment !== null && payment.undo !== null)
    return (
      <ReverseMovementDialog
        movement={{ ...payment, undo: payment.undo }}
        isReasonRequired={false}
        port={{
          takeBack: async (id, { reason }) => {
            await call("billing.collect.reverse", {
              movement: id,
              reason: reason ?? "",
            });
          },
        }}
        onClose={onClose}
        onDone={() => {
          toast.success("Geri alındı.");
          onChanged();
        }}
      />
    );
  const kind = payment === null ? null : labelIn(MOVEMENT_KINDS, payment.kind);
  return (
    <WriteFormDialog
      isOpen
      isWrite={false}
      onClose={onClose}
      title={
        payment === null
          ? "Tahsilat"
          : `${kind ?? "Kasa hareketi"} ${payment.number ?? formatDay(payment.date)}`
      }
      cancelLabel="Kapat"
      submitLabel="Makbuzu yazdır"
      onSubmit={async () => {
        onClose();
        await print({
          output: payment?.kind === "down_payment" ? "down-payment" : "payment",
          record: movement,
        });
      }}
      {...(payment === null || payment.undo === null
        ? {}
        : {
            footerNote: (
              <WriteButton
                type="button"
                variant={UIVariant.DANGER}
                onClick={() => setReversing(true)}
              >
                Geri al
              </WriteButton>
            ),
          })}
      size="compact"
      testId="payment-dialog"
      reads={[load]}
    >
      <PatternState
        // A read that failed is said by the dialog, with the way to try again.
        isLoading={payment === null && load.error === null}
        error={null}
      >
        {payment !== null && (
          <Facts isOptional>
            <Fact label="Tutar">{formatMoney(payment.amount)}</Fact>
            <Fact label="Tarih">{formatDay(payment.date)}</Fact>
            <Fact label="Kim">
              {payment.partyName === null ? null : (
                <Reference
                  text={payment.partyName}
                  onOpen={
                    openGuest &&
                    (() => {
                      // The list under it stays in its tab: come back to, it has no window over it.
                      onClose();
                      openGuest();
                    })
                  }
                />
              )}
            </Fact>
            <Fact label="Ödeme türü">
              {labelIn(PAYMENT_WAYS, payment.method)}
            </Fact>
            <Fact label="Hesap">{payment.accountName}</Fact>
            <Fact label="Açıklama">{payment.description}</Fact>
            {payment.closedAccount !== null && (
              <Fact label="Geri almak için" isWide>
                {`Önce ${payment.closedAccount} hesabını yeniden açın.`}
              </Fact>
            )}
            {payment.isTakenBack && (
              <Fact label="Durum" isWide>
                Geri alındı
              </Fact>
            )}
          </Facts>
        )}
      </PatternState>
    </WriteFormDialog>
  );
};

export { PaymentDialog };
