import type { Kurus } from "@handijitcom/decimal";
import type { AccountId } from "@handijitcom/domain-party";
import type { MovementId } from "@handijitcom/domain-treasury";
import type { PAYMENT_WAYS } from "@handijitcom/engine-accommodation";
import { accommodationError, GUEST } from "@handijitcom/engine-accommodation";

import { balanceOf, FOLIO } from "./folios";
import type { FolioLineRow, FolioRow, Folios } from "./folios";
import { money } from "./money";
import type { AccommodationWorld } from "./world";

type PayMethod = (typeof PAYMENT_WAYS)[number]["value"];
/** A receipt to be printed: the movement, its number and which paper it is. */
type Paper = {
  readonly id: string;
  readonly number: string | null;
  readonly output: "payment" | "down-payment";
};

/** The questions already answered with yes: more than is owed, less in the till than goes out. */
type Yes = readonly string[];
const OVER_DEBT = "over_debt";

type Payments = {
  /**
   * Takes money for an account of a booking; before there is a debt it is a down payment. More
   * than what is left is asked about on an open account; it is the guest's credit then.
   */
  readonly collect: (
    folio: string,
    amount: number,
    how: PayMethod,
    yes?: Yes
  ) => Paper;
  /** Takes money from a card's page: the oldest debts close first, open accounts among them. */
  readonly collectFrom: (
    guest: string,
    amount: number,
    how: PayMethod,
    yes?: Yes
  ) => Paper;
  /** Gives back what an account was paid too much. */
  readonly refund: (
    folio: string,
    amount: number,
    how: "cash" | "wire_transfer",
    reason: string,
    yes?: Yes
  ) => Paper;
  /**
   * Gives a booking's money back today from the till or the bank it came into, the newest first.
   * Answers the receipts.
   */
  readonly giveBack: (
    booking: string,
    reason: string,
    yes?: Yes
  ) => readonly Paper[];
  /** Pays a card what we owe it. */
  readonly pay: (
    guest: string,
    amount: number,
    how: "cash" | "wire_transfer",
    note: string,
    yes?: Yes
  ) => Paper;
  /** Takes a receipt or a payment back, its line on the account with it. */
  readonly reverse: (movement: string, reason: string) => readonly string[];
  /** The closed account a movement is on: it is opened again before its money goes back. */
  readonly closedOf: (movement: string) => string | null;
  /** What is left to pay of an account; a closed company's is what its ledger still has open. */
  readonly leftOf: (folio: FolioRow) => number;
};

/** The columns a line of the money names its movement by. */
const MOVEMENT = "treasury.movement";
/** How the money came or went, as an account's line says it: "Kapora, kartla". */
const PAID_WITH: Readonly<Record<PayMethod, string>> = {
  cash: "nakit",
  card: "kartla",
  wire_transfer: "havaleyle",
};

/** The money of the accounts (engine document section 3.5): treasury writes it, the account shows it. */
const createPayments = (
  { clock, data, outputs, record, services }: AccommodationWorld,
  folios: Folios
): Payments => {
  const { party, treasury } = services;
  const { ledger } = party;

  const paperOf = (movement: string): Paper => {
    const { kind, number } = treasury.getMovement(movement as MovementId);
    const output = kind === "down_payment" ? "down-payment" : "payment";
    outputs.render({ output, record: movement });
    return { id: movement, number, output };
  };
  /** The lines a movement stands on the accounts with. */
  const shownOf = (movement: string): FolioLineRow[] =>
    data.db
      .prepare(
        `SELECT l.* FROM accommodation_folio_line l WHERE l.source_id = ? AND l.about = 'money'
           AND l.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM accommodation_folio_line r
             WHERE r.reverses_id = l.id)`
      )
      .all(movement) as FolioLineRow[];
  const ownDebts = (folio: string) =>
    ledger
      .sourceDebts({ sourceType: FOLIO, sourceId: folio })
      .map(({ movement }) => movement)
      .filter(({ openAmount }) => openAmount > 0);
  const leftOf: Payments["leftOf"] = (folio) =>
    folio.kind === "guest" || folio.charged === 0
      ? balanceOf(folio)
      : ownDebts(folio.id).reduce((sum, debt) => sum + debt.openAmount, 0);
  const paymentLine = (
    movement: string,
    amount: number,
    description: string
  ) => ({
    kind: "payment",
    about: "money" as const,
    description,
    amount: -amount,
    source_type: MOVEMENT,
    source_id: movement,
  });
  /** Money out of an account of a booking, by the till or the bank named. */
  const giveFrom = (
    folio: FolioRow,
    amount: number,
    how: "cash" | "wire_transfer",
    {
      cashAccount,
      why,
      yes,
    }: {
      readonly cashAccount: string;
      readonly why: string;
      readonly yes: Yes;
    }
  ): Paper => {
    const { cash } = ledger.pay({
      accountId: folio.account_id as AccountId,
      date: clock.today(),
      amount: amount as Kurus,
      cashAccountId: cashAccount as never,
      method: how,
      description: [`${folio.code} iadesi`, why].filter(Boolean).join(": "),
      allocate: "oldest",
      accept: yes,
    });
    folios.write(folio.id, [
      {
        kind: "refund",
        about: "money",
        description: `İade, ${PAID_WITH[how]}`,
        amount,
        source_type: MOVEMENT,
        source_id: cash.sourceId,
        reason: why,
      },
    ]);
    return paperOf(cash.sourceId);
  };
  const needGuest = (guest: string): void => {
    if (record(GUEST.id).get(guest) === null)
      throw accommodationError("NOT_FOUND", "Misafir bulunamadı.", "guest");
  };

  /** Asks before more than what is owed is taken; what is over is theirs. */
  const askOver = (amount: number, most: number, yes: Yes): void => {
    if (amount <= most || yes.includes(OVER_DEBT)) return;
    const over = money(amount - most);
    throw accommodationError(
      "INVALID",
      most === 0
        ? `Alınacak borç yok; ${over} misafirin alacağı olur. Yine de alınsın mı?`
        : `Kalan ${money(most)}; ${over} fazlası misafirin alacağı olur. Yine de alınsın mı?`,
      "amount",
      { accept: OVER_DEBT, debt: most, over: amount - most }
    );
  };

  return {
    leftOf,
    collect: (id, amount, how, yes = []) => {
      const folio = folios.need(id);
      const isOpen = folio.status === "open";
      const most = Math.max(
        0,
        leftOf(folio) + (isOpen ? folios.coming(folio) : 0)
      );
      if (isOpen) askOver(amount, most, yes);
      else if (amount > most)
        throw accommodationError(
          "INVALID",
          most === 0
            ? "Kapanmış hesapta alınacak tutar yok; parayı misafirin kartından alın."
            : `Kapanmış hesaptan en çok ${money(most)} alınır; fazlasını misafirin kartından alın.`,
          "amount"
        );
      const [debt] = ownDebts(id);
      const base = {
        date: clock.today(),
        amount: amount as Kurus,
        method: how,
        description: `${folio.code} ${folio.title}`,
      };
      const cashAccountId = treasury.accountFor({ method: how }).id;
      const accountId = folio.account_id as AccountId;
      let movement: string;
      if (debt === undefined)
        movement = treasury.recordMovement({
          ...base,
          kind: "down_payment",
          accountId: cashAccountId,
          partyAccountId: accountId,
          documentRef: folio.code,
          sourceType: FOLIO,
          sourceId: id,
        }).id;
      else {
        // Taken for this account, its own debt closes first; what is left, the oldest.
        movement = ledger.collect({
          ...base,
          accountId,
          cashAccountId,
          allocate: [
            {
              movementId: debt.id,
              amount: Math.min(amount, debt.openAmount) as Kurus,
            },
          ],
          accept: yes,
        }).cash.sourceId;
        ledger.settle(accountId);
      }
      if (isOpen || folio.kind === "guest")
        folios.writeMoney(
          id,
          paymentLine(
            movement,
            amount,
            `${debt === undefined ? "Kapora" : "Tahsilat"}, ${PAID_WITH[how]}`
          )
        );
      return paperOf(movement);
    },
    collectFrom: (guest, amount, how, yes = []) => {
      needGuest(guest);
      const debts = ledger.openDebts({
        accountId: guest as AccountId,
        today: clock.today(),
      });
      askOver(
        amount,
        debts.reduce((sum, { movement }) => sum + movement.openAmount, 0),
        yes
      );
      let left = amount;
      const parts = debts.flatMap(({ movement }) => {
        const part = Math.min(left, movement.openAmount);
        left -= part;
        return part === 0 ? [] : [{ movement, part }];
      });
      const { cash } = ledger.collect({
        accountId: guest as AccountId,
        date: clock.today(),
        amount: amount as Kurus,
        cashAccountId: treasury.accountFor({ method: how }).id,
        method: how,
        allocate: parts.map(({ movement, part }) => ({
          movementId: movement.id,
          amount: part as Kurus,
        })),
        accept: yes,
      });
      // An account still open shows what was paid of it; a guest's closed one with a debt does too.
      for (const { movement, part } of parts) {
        if (movement.sourceType !== FOLIO) continue;
        const folio = folios.need(movement.sourceId as string);
        if (folio.status === "open" || folio.kind === "guest")
          folios.writeMoney(
            folio.id,
            paymentLine(cash.sourceId, part, `Tahsilat, ${PAID_WITH[how]}`)
          );
      }
      return paperOf(cash.sourceId);
    },
    refund: (id, amount, how, reason, yes = []) => {
      const folio = folios.need(id);
      const over = -balanceOf(folio);
      if (amount > over)
        throw accommodationError(
          "INVALID",
          over > 0
            ? `En çok ${money(over)} iade edilir.`
            : "Bu hesapta fazla ödeme yok.",
          "amount"
        );
      return giveFrom(folio, amount, how, {
        cashAccount: treasury.accountFor({ method: how }).id,
        why: reason,
        yes,
      });
    },
    giveBack: (booking, why, yes = []) =>
      folios.ofBooking(booking).flatMap((folio) => {
        let left = folio.status === "open" ? -balanceOf(folio) : 0;
        return folios
          .standing(folio.id)
          .filter(({ about, amount }) => about === "money" && amount < 0)
          .reverse()
          .flatMap((line) => {
            const part = Math.min(left, -line.amount);
            if (part <= 0) return [];
            left -= part;
            const { accountId, method } = treasury.getMovement(
              line.source_id as MovementId
            );
            // What a card paid goes back from the bank: no till holds it.
            const how = method === "cash" ? "cash" : "wire_transfer";
            return [
              giveFrom(folio, part, how, {
                cashAccount:
                  method === "card"
                    ? treasury.accountFor({ method: how }).id
                    : accountId,
                why,
                yes,
              }),
            ];
          });
      }),
    pay: (guest, amount, how, note, yes = []) => {
      needGuest(guest);
      const owed = -ledger.accountSummary(guest as AccountId).balance;
      if (amount > owed && !yes.includes(OVER_DEBT))
        throw accommodationError(
          "INVALID",
          owed > 0
            ? `Bu kişiye borcunuz ${money(owed)}; ${money(amount - owed)} fazlası size borcu olur. Yine de ödensin mi?`
            : `Bu kişiye borcunuz yok; ${money(amount)} size borcu olur. Yine de ödensin mi?`,
          "amount",
          {
            accept: OVER_DEBT,
            debt: Math.max(0, owed),
            over: amount - Math.max(0, owed),
          }
        );
      return paperOf(
        ledger.pay({
          accountId: guest as AccountId,
          date: clock.today(),
          amount: amount as Kurus,
          cashAccountId: treasury.accountFor({ method: how }).id,
          method: how,
          ...(note === "" ? {} : { description: note }),
          allocate: "oldest",
          accept: yes,
        }).cash.sourceId
      );
    },
    closedOf: (movement) => {
      const closed = shownOf(movement)
        .map(({ amount, folio_id: folio }) => ({
          ...folios.need(folio),
          isRefund: amount > 0,
        }))
        // What a guest paid becomes their debt again; a refund would leave them paid too much.
        .find(
          ({ isRefund, kind, status }) =>
            status === "closed" && (kind !== "guest" || isRefund)
        );
      return closed?.code ?? null;
    },
    reverse: (movement, reason) => {
      const shown = shownOf(movement);
      const back = treasury.takeBack(movement as MovementId, {
        // The package asks for one; nobody has to write it.
        reason: reason === "" ? "Geri alındı" : reason,
      });
      for (const line of shown)
        folios.writeMoney(line.folio_id, {
          kind: line.kind,
          about: "money",
          description: `${line.description} (geri alındı)`,
          amount: -line.amount,
          source_type: MOVEMENT,
          source_id: movement,
          reverses_id: line.id,
          reason,
        });
      // Money of a closed day goes back with a receipt of its own.
      for (const row of back)
        if (row.number !== null)
          outputs.render({ output: "payment", record: row.id });
      return back.map(({ id }) => id);
    },
  };
};

export type { Paper, PayMethod, Payments };
export { createPayments };
