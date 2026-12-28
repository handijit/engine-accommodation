import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { PartyInput } from "@handijitcom/domain-commercial-document";
import type { CommercialDocumentService } from "@handijitcom/domain-commercial-document/sqlite";
import type { AccountId, Contact } from "@handijitcom/domain-party";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";

import { COPIES } from "./names";

/** The card an account is of. */
const cardOf = (
  { accounts, contacts }: Pick<PartyStore, "accounts" | "contacts">,
  account: string
): Contact => {
  const { contactId } = accounts.get(account as AccountId) as {
    contactId: Contact["id"];
  };
  return contacts.get(contactId) as Contact;
};

/** A card as an invoice names its buyer. */
const buyerOf = (contact: Contact): PartyInput => ({
  ...contact,
  phone: contact.phoneE164,
});

/** What a booking and an account copy from the card, by their column. */
const COPIED = [
  { ...COPIES.booking, column: "contact_name", of: "name" },
  { ...COPIES.booking, column: "phone_e164", of: "phoneE164" },
  { ...COPIES.booking, column: "email", of: "email" },
  { ...COPIES.folio, column: "title", of: "name" },
] as const;

const said = (value: unknown): string => String(value ?? "").trim();

/**
 * What still lives with an account takes its card's change in the same step (the card was saved,
 * or is another one after a merge): the bookings to come or in the house and the open accounts its
 * name, phone and e-mail, an invoice's draft its buyer. Only what was the card's own word for
 * word: what was typed otherwise stays, and so does what is over or was issued.
 */
const followLiving = (
  data: DataContext,
  documents: CommercialDocumentService,
  account: string,
  before: Contact,
  after: Contact
): void => {
  for (const { table, column, living, of } of COPIED) {
    // A card without a phone takes none away: the guest is still reached by the one written.
    if (before[of] === "" || after[of] === "" || before[of] === after[of])
      continue;
    const store = createStore(data, table);
    for (const { id, version } of data.db
      .prepare(
        `SELECT t.id AS id, t.version AS version FROM ${table.name} t
         WHERE t.account_id = ? AND t.${column} = ? AND ${living} AND t.deleted_at IS NULL`
      )
      .all(account, before[of]) as { id: string; version: number }[])
      store.update(id, version, { [column]: after[of] });
  }
  const [old, now] = [buyerOf(before), buyerOf(after)];
  for (const { id } of data.db
    .prepare(
      `SELECT t.id AS id FROM commercialdocument_document t
       WHERE t.account_id = ? AND ${COPIES.draft.living} AND t.deleted_at IS NULL`
    )
    .all(account) as { id: string }[]) {
    const { party, version } = documents.get(id) as {
      party: PartyInput;
      version: number;
    };
    const changed = (Object.keys(party) as (keyof PartyInput)[]).filter(
      (field) =>
        said(party[field]) === said(old[field]) &&
        said(old[field]) !== said(now[field])
    );
    if (changed.length > 0)
      documents.updateDraft(id, version, {
        party: {
          ...party,
          ...Object.fromEntries(changed.map((field) => [field, now[field]])),
        },
      });
  }
};

export { buyerOf, cardOf, followLiving };
