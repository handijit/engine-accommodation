/** The discount of a whole booking: an amount in kuruş, or a rate in hundredths of a percent. */
type Discount = { readonly amount: number } | { readonly rate: number };

/** What is charged together and takes its part of a discount: an account's nights, or one extra. */
type DiscountedGroup = {
  /** What it comes to before the booking's discount, its lodging tax with it. */
  readonly gross: number;
  /** What of the discount is on the account already. */
  readonly posted: number;
  /** `fixed`: its account is closed; `none`: the agency pays it, whose price is the contract's. */
  readonly takes: "fixed" | "none" | "part";
};

/** What the lines of a whole booking's discount say they are of; no other line has it. */
const DISCOUNT_SOURCE = "accommodation.discount";
const WHOLE = 10_000;

/** What a rate takes off an amount. */
const percentOf = (amount: number, rate: number): number =>
  Math.round((amount * rate) / WHOLE);

/** A booking's discount from its two columns. */
const discountOf = ({
  discount_amount: amount,
  discount_rate: rate,
}: {
  readonly discount_amount: number | null;
  readonly discount_rate: number | null;
}): Discount | null =>
  rate !== null ? { rate } : amount !== null ? { amount } : null;

/** "İskonto (%10)", or "İskonto" when an amount was given. */
const discountLabel = (discount: Discount | null): string =>
  discount !== null && "rate" in discount
    ? `İskonto (%${(discount.rate / 100).toLocaleString("tr-TR")})`
    : "İskonto";

/** What a discount takes off a total: never more than there is. */
const discountOn = (discount: Discount | null, total: number): number =>
  discount === null
    ? 0
    : "rate" in discount
      ? percentOf(total, discount.rate)
      : Math.min(discount.amount, total);

/**
 * What each group is to have of the discount. A rate is counted of each by itself. An amount goes to
 * the first with room for it, and stays where it is already: what comes later never moves it.
 */
const shareDiscount = (
  discount: Discount | null,
  groups: readonly DiscountedGroup[]
): readonly number[] => {
  if (discount === null || "rate" in discount)
    return groups.map(({ gross, posted, takes }) =>
      takes === "fixed"
        ? posted
        : takes === "none"
          ? 0
          : discountOn(discount, Math.max(0, gross))
    );
  const kept = groups.map(({ gross, posted, takes }) =>
    takes === "fixed"
      ? posted
      : takes === "none"
        ? 0
        : Math.min(posted, Math.max(0, gross))
  );
  let left = discount.amount - kept.reduce((sum, each) => sum + each, 0);
  // Less than is written: it comes off the last ones first.
  for (let at = groups.length - 1; at >= 0 && left < 0; at -= 1) {
    if (groups[at]?.takes !== "part") continue;
    const back = Math.min(-left, kept[at] as number);
    kept[at] = (kept[at] as number) - back;
    left += back;
  }
  return groups.map(({ gross, takes }, at) => {
    const has = kept[at] as number;
    const more =
      takes === "part" ? Math.max(0, Math.min(left, gross - has)) : 0;
    left -= more;
    return has + more;
  });
};

export type { Discount, DiscountedGroup };
export {
  DISCOUNT_SOURCE,
  discountLabel,
  discountOf,
  discountOn,
  shareDiscount,
};
