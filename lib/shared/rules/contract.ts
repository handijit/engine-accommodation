/** Whether a kind of house sells through agencies: only a hotel does (engine document section 1.1). */
const hasAgencies = (businessType: string): boolean => businessType === "hotel";

/** A discount for who books early: up to a sale day (included), a percentage of the night. */
type EarlyBooking = { readonly until: string; readonly percent: number };

/** What a booking made on a day has off each night: the best of the discounts still on. */
const earlyPercent = (
  early: readonly EarlyBooking[],
  bookedOn: string
): number =>
  Math.max(
    0,
    ...early
      .filter(({ until }) => bookedOn <= until)
      .map(({ percent }) => percent)
  );

/** An amount without its share in hundredths of a percent (`1500` is 15%), rounded once. */
const lessShare = (amount: number, share: number): number =>
  amount - Math.round((amount * share) / 10_000);

/** An agency's rooms of a type on a night that it has not sold yet, kept from everybody else. */
type Hold = {
  readonly contractId: string;
  readonly typeId: string;
  readonly on: string;
  readonly rooms: number;
};

export type { EarlyBooking, Hold };
export { earlyPercent, hasAgencies, lessShare };
