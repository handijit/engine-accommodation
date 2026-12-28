import { formatMoney } from "@handijitcom/app-kit";
import type { Kurus } from "@handijitcom/decimal";

/** One of anything, in the four decimals quantities are kept in. */
const ONE = 10_000;
/** A kuruş in the four decimals unit prices are kept in. */
const PRICE_OF_KURUS = 100;

/** Kuruş as every screen and paper writes them: `1.250,50 TL`, `7.104,00 TL`. */
const money = (amount: number): string => formatMoney(amount as Kurus);

/** A day as it is written: `22.12.2026`. */
const shownDay = (day: string): string => day.split("-").reverse().join(".");

export { money, ONE, PRICE_OF_KURUS, shownDay };
