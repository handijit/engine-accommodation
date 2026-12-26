/** One of anything, in the four decimals quantities are kept in. */
const ONE = 10_000;
/** A kuruş in the four decimals unit prices are kept in. */
const PRICE_OF_KURUS = 100;

/** Kuruş as printed text: `1.250,50 TL`, whole liras without their kuruş. */
const money = (amount: number): string =>
  `${(amount / 100).toLocaleString("tr-TR", {
    minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })} TL`;

/** A day as it is written: `22.12.2026`. */
const shownDay = (day: string): string => day.split("-").reverse().join(".");

export { money, ONE, PRICE_OF_KURUS, shownDay };
