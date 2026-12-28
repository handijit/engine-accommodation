import { normalizePhone } from "@handijitcom/tr";
import {
  BOARDS,
  PAYMENT_WAYS,
  MAX_NIGHTS,
  nightCount,
} from "@handijitcom/engine-accommodation";
import type { BoardCode } from "@handijitcom/engine-accommodation";
import { z } from "zod";

import type { PayMethod } from "./payments";

/** The operations' inputs: a record's id, a day, a reason, a version. */
const id = z.string().min(1, "Seçin.");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih yazın.");
const version = z.number().int();
/** Why: written when somebody wants to, never asked for. */
const reason = z.string().trim().max(300).default("");
const kurus = z.number().int().min(0).max(100_000_000_000);
/** Money that moves: never nothing. */
const amount = kurus.min(1, "Tutarı yazın.");
/** An operation that asks for nothing. */
const nothing = z.object({}).optional();
const phone = z
  .string()
  .trim()
  .transform((text, context) => {
    if (text === "") return "";
    const parsed = normalizePhone(text);
    if (parsed === undefined) {
      context.addIssue({
        code: "custom",
        message: "Telefon numarasını kontrol edin.",
      });
      return z.NEVER;
    }
    return parsed;
  });

const board = z.enum(
  BOARDS.map(({ value }) => value) as [BoardCode, ...BoardCode[]],
  { error: "Pansiyon tipini seçin." }
);

/** A stay's two days, the right way round and not longer than a year. */
const isStay = (
  { arrivalOn, departureOn }: { arrivalOn: string; departureOn: string },
  context: z.RefinementCtx
): void => {
  const nights = nightCount({ arrivalOn, departureOn });
  if (nights < 1 || nights > MAX_NIGHTS)
    context.addIssue({
      code: "custom",
      path: ["departureOn"],
      message:
        nights < 1
          ? "Çıkış girişten sonra olmalı."
          : `Bir rezervasyon en çok ${String(MAX_NIGHTS)} gece olabilir.`,
    });
};

const party = {
  adults: z.number().int().min(1, "En az bir yetişkin yazın.").max(20),
  childAges: z.array(z.number().int().min(0).max(17)).max(10).default([]),
};
const stayDays = { arrivalOn: day, departureOn: day };

/** How money is taken. */
const method = z.enum(
  PAYMENT_WAYS.map(({ value }) => value) as [PayMethod, ...PayMethod[]],
  { error: "Ödeme türünü seçin." }
);

/** The discount of a whole record: an amount, or a rate in hundredths of a percent; null: none. */
const discount = z
  .union([
    z.strictObject({ amount }),
    z.strictObject({ rate: z.number().int().min(1).max(10_000) }),
  ])
  .nullable();

/** The questions already answered with yes (`details.accept` of a refusal). */
const accept = z.array(z.string().max(40)).max(10).default([]);

export {
  accept,
  amount,
  board,
  day,
  discount,
  id,
  isStay,
  kurus,
  method,
  nothing,
  party,
  phone,
  reason,
  stayDays,
  version,
};
