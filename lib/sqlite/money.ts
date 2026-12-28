import { formatMoney } from "@handijitcom/app-kit";
import type { Kurus } from "@handijitcom/decimal";
import type { TreasuryService } from "@handijitcom/domain-treasury/sqlite";

/** One of anything, in the four decimals quantities are kept in. */
const ONE = 10_000;
/** A kuruş in the four decimals unit prices are kept in. */
const PRICE_OF_KURUS = 100;

/** Kuruş as every screen and paper writes them: `1.250,50 TL`, `7.104,00 TL`. */
const money = (amount: number): string => formatMoney(amount as Kurus);

/** A day as it is written: `22.12.2026`. */
const shownDay = (day: string): string => day.split("-").reverse().join(".");

/** What stands in the tills and in the banks. */
const cashAndBank = (
  treasury: Pick<TreasuryService, "balances">
): { readonly cash: number; readonly bank: number } => {
  const all = treasury.balances().rows;
  const of = (kind: string): number =>
    all
      .filter(({ account }) => account.kind === kind)
      .reduce((sum, { balance }) => sum + balance, 0);
  return { cash: of("cash"), bank: of("bank") };
};

export { cashAndBank, money, ONE, PRICE_OF_KURUS, shownDay };
