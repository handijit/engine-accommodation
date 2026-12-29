import { newId } from "@handijitcom/data";
import type { Kurus } from "@handijitcom/decimal";
import type { AccountId } from "@handijitcom/domain-party";
import {
  ACCOMMODATION_RECORD_TYPES,
  accommodationError,
} from "@handijitcom/engine-accommodation";

import { money } from "./money";
import type { AccommodationWorld } from "./world";

/** The answer that lets a debt fall below what was collected of it. */
const COLLECTED = "collected";

/** What is written of a debt: how much, of which day, what for. */
type Charge = {
  readonly amount: number;
  readonly date: string;
  readonly description: string;
};
type Charges = {
  /** The debt as it stands; null: it was taken back. */
  readonly get: (id: string) => Charge | null;
  /** Writes a debt on a card's account; answers the id it is changed by. */
  readonly write: (account: string, charge: Charge) => string;
  /**
   * Puts a written debt right; an amount of 0 takes it back. Answers what it was, which "Geri al"
   * writes again: a movement of the ledger is put right by another, never unwritten. One taken back
   * stands again with an amount, under its own id.
   */
  readonly change: (
    id: string,
    charge: Partial<Charge> & Pick<Charge, "amount">,
    yes: readonly string[]
  ) => Charge & { readonly guest: string };
};

/**
 * The debts written by hand on a card's account ("Borç yaz"): the ledger's alone, no sale and no
 * money. A change is written today, so what was owed on the days before stays as it was.
 */
const createCharges = ({
  clock,
  data,
  services,
}: AccommodationWorld): Charges => {
  const { ledger } = services.party;
  const sourceType = ACCOMMODATION_RECORD_TYPES.charge;
  const ownerOf = data.db.prepare(
    `SELECT account_id AS account FROM party_movement
     WHERE source_type = ? AND source_id = ? LIMIT 1`
  );
  return {
    get: (sourceId) => {
      const [debt] = ledger.sourceDebts({ sourceType, sourceId });
      if (debt === undefined) return null;
      const { amount, countsFrom, date, description } = debt.movement;
      return { amount, date: countsFrom ?? date, description };
    },
    write: (account, { amount, ...charge }) => {
      const sourceId = newId();
      ledger.setSourceDebt({
        accountId: account as AccountId,
        sourceType,
        sourceId,
        amount: amount as Kurus,
        ...charge,
      });
      // Money they had with us closes it now.
      ledger.settle(account as AccountId);
      return sourceId;
    },
    change: (sourceId, { amount, ...charge }, yes) => {
      const [debt] = ledger.sourceDebts({ sourceType, sourceId });
      if (debt === undefined) {
        const owner = ownerOf.get(sourceType, sourceId) as
          { account: string } | undefined;
        if (owner === undefined || amount === 0)
          throw accommodationError(
            "NOT_FOUND",
            "Borç bulunamadı; silinmiş olabilir."
          );
        const right = { date: clock.today(), description: "", ...charge };
        ledger.setSourceDebt({
          accountId: owner.account as AccountId,
          sourceType,
          sourceId,
          amount: amount as Kurus,
          ...right,
        });
        ledger.settle(owner.account as AccountId);
        return { guest: owner.account, amount: 0, ...right };
      }
      const { accountId, description, ...was } = debt.movement;
      // One changed since counts from its own day, not from the day of the change.
      const date = was.countsFrom ?? was.date;
      const collected = was.amount - was.openAmount;
      if (amount < collected && !yes.includes(COLLECTED))
        throw accommodationError(
          "INVALID",
          `Bu borcun ${money(collected)} kadarı tahsil edilmiş; ${money(collected - amount)} misafirin alacağı olur. ${amount === 0 ? "Yine de silinsin mi?" : "Yine de değişsin mi?"}`,
          "amount",
          { accept: COLLECTED, collected, over: collected - amount }
        );
      ledger.setSourceDebt({
        accountId,
        sourceType,
        sourceId,
        amount: amount as Kurus,
        date,
        description,
        ...charge,
        reversedOn: clock.today(),
      });
      ledger.settle(accountId);
      return { guest: accountId, amount: was.amount, date, description };
    },
  };
};

export { createCharges };
