import { discountText, parseDiscount } from "@handijitcom/app-kit";
import type { Discount } from "@handijitcom/app-kit";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { discountCell, DiscountField } from "@handijitcom/app-kit/react";
import { Field, formatMoney, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef, useState } from "react";

import { act, saveCell } from "../kit";
import type { CellsOf } from "../parts/record-table";
import { isBookingClosed } from "./columns";
import type { Booking, BookingDetail } from "./types";

/** A booking's discount as its row says it: a rate stays a rate. */
const givenIn = ({
  discount,
  discount_rate: rate,
}: Booking): Discount | null =>
  rate !== null
    ? ({ rate } as Discount)
    : discount === null
      ? null
      : ({ amount: discount } as Discount);

/** Writes the discount of a whole booking; what a refusal says, null when it is written. */
const useDiscount = (
  onChanged: () => void
): ((booking: string, discount: Discount | null) => Promise<string | null>) => {
  const { call } = useEngine();
  const write = (booking: string, discount: unknown) =>
    call<{ before: Discount | null }>("bookings.discount", {
      booking,
      discount,
    });
  return (booking, discount) =>
    saveCell(async () => {
      const { before } = await write(booking, discount);
      toast.success(
        discount === null ? "İskonto kaldırıldı." : "İskonto kaydedildi.",
        {
          action: {
            label: "Geri al",
            onClick: () =>
              void act(async () => {
                await write(booking, before);
                onChanged();
              }),
          },
        }
      );
      onChanged();
    });
};

/** The cell the discount is typed in, in every list of bookings. */
const useBookingCells: CellsOf<Booking> = (onChanged) => {
  const save = useDiscount(onChanged);
  return {
    discount: discountCell<Booking>({
      value: givenIn,
      canEdit: (row) => !isBookingClosed(row, "discount"),
      onSave: ({ id }, discount) => save(id, discount),
    }),
  };
};

/**
 * "İskonto" on the booking's own page, written when the field is left or Enter is pressed. Where
 * the guest pays nothing the field is closed and says why.
 */
const BookingDiscount = ({
  detail: { booking, discount, discountable },
  onChanged,
}: {
  readonly detail: BookingDetail;
  readonly onChanged: () => void;
}): ReactElement => {
  const save = useDiscount(onChanged);
  const [typed, setTyped] = useState<Discount | null>(
    discount as Discount | null
  );
  const [problem, setProblem] = useState<string>();
  /** What was sent last: leaving the field after Enter does not write it again. */
  const sent = useRef(discountText(typed));
  const isClosed =
    discountable.refusal !== null && (discountable.closed || discount === null);
  const settle = async (text: string): Promise<void> => {
    const read = parseDiscount(text);
    // The field says itself why it cannot be read; nothing is written.
    if ("error" in read || discountText(read.value) === sent.current) return;
    const before = sent.current;
    sent.current = discountText(read.value);
    const refusal = await save(booking.id, read.value);
    setProblem(refusal ?? undefined);
    if (refusal !== null) sent.current = before;
  };
  return (
    <Field
      label="İskonto"
      error={problem}
      hint={
        isClosed
          ? discountable.refusal
          : `Tutar ya da oran: 250 ya da %10. En çok ${formatMoney(discountable.most as never)}.`
      }
    >
      {(control) => (
        <div
          onBlur={({ target }) =>
            void settle((target as unknown as HTMLInputElement).value)
          }
          onKeyDown={({ key, target }) => {
            if (key === "Enter")
              void settle((target as HTMLInputElement).value);
          }}
        >
          <DiscountField
            {...control}
            isReadOnly={isClosed}
            value={typed}
            onChange={(next) => {
              setProblem(undefined);
              setTyped(next);
            }}
            testId="booking-discount"
          />
        </div>
      )}
    </Field>
  );
};

export { BookingDiscount, useBookingCells };
