import type { Pct2 } from "@handijitcom/decimal";
import { readCompany } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import { createAttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import {
  createCommercialDocumentService,
  createSalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import type {
  CommercialDocumentService,
  SalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import type { Contact } from "@handijitcom/domain-party";
import { createEmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { EmployeeService } from "@handijitcom/domain-employee/sqlite";
import { createPartyStore } from "@handijitcom/domain-party/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import { createPricingService } from "@handijitcom/domain-pricing/sqlite";
import type { PricingService } from "@handijitcom/domain-pricing/sqlite";
import { createProductService } from "@handijitcom/domain-product/sqlite";
import type { ProductService } from "@handijitcom/domain-product/sqlite";
import { createTaskService } from "@handijitcom/domain-reminder";
import type { TaskService } from "@handijitcom/domain-reminder";
import {
  createFollowupService,
  createSqliteReminderStore,
} from "@handijitcom/domain-reminder/sqlite";
import type { Kurus } from "@handijitcom/decimal";
import { createTreasuryService } from "@handijitcom/domain-treasury/sqlite";
import type { TreasuryService } from "@handijitcom/domain-treasury/sqlite";
import {
  PER_NIGHT,
  PER_PERSON,
  PRICE_DIMENSIONS,
} from "@handijitcom/engine-accommodation";
import type {
  CompanyClock,
  EngineContext,
} from "@handijitcom/engine-kit/sqlite";

import { buyerOf, cardOf, followLiving } from "./card";
import {
  createCardMove,
  foldGuest,
  moveReferences,
  referencesTo,
} from "./merge";
import { COPIES } from "./names";
import { ACCOMMODATION_TABLES } from "./schema";

/** The engine's own columns that name a contact, and those that name an account. */
const CONTACT_REFERENCES = referencesTo(ACCOMMODATION_TABLES, "party_contact");
const ACCOUNT_REFERENCES = referencesTo(ACCOMMODATION_TABLES, "party_account");

/** The domain packages' services of one open file. */
type AccommodationServices = {
  readonly party: PartyStore;
  readonly products: ProductService;
  readonly pricing: PricingService;
  readonly treasury: TreasuryService;
  readonly documents: CommercialDocumentService;
  /** The accounts' invoices: numbered, issued and returned. */
  readonly invoices: SalesInvoices;
  /** The records of the files kept beside a guest, a booking or a contract. */
  readonly attachments: ReturnType<typeof createAttachmentStore>;
  /** What the desk is to do about a booking or a guest. */
  readonly tasks: TaskService;
  /** Who works in the house. */
  readonly employee: EmployeeService;
};

/** A till this far from what it should hold (1.000 TL) is asked about before it is closed. */
const LARGE_DIFFERENCE = 100_000;

/** Makes the domain packages' services over the file, each told what the others need. */
const createServices = (
  { data, events }: EngineContext,
  clock: CompanyClock,
  /** The company's VAT rate now. */
  vatRate: () => number
): AccommodationServices => {
  const onEvent = events.emit;
  // Whose days are business facts (a till's day, a price list's start): they read the company's
  // moment, which a sample moves to its past; every other row keeps the file's own stamp.
  const facts: DataContext = { ...data, now: clock.now };
  /** Every package in the chain that names a card: a new one is added here with its tables. */
  const moveCard = createCardMove(() => ({
    subjects: [attachments, employee, pricing, products, reminders],
    accounts: [treasury, documents],
  }));
  const treasury = createTreasuryService(facts, {
    ledger: () => party.ledger,
    onEvent,
    requireReversalReason: true,
    // A slip of the hand: 42.500 counted for 4.250.
    ask: { largeDifference: LARGE_DIFFERENCE as Kurus },
  });
  const party = createPartyStore(data, {
    cash: treasury.cashBridge,
    onEvent,
    onContactMerge: (from, to) => {
      // While each account is still on its own card.
      const [going, kept] = [from, to].map((card) =>
        party.contacts.get(card)
      ) as [Contact, Contact];
      for (const { id: account } of party.accounts.forContact(from))
        followLiving(data, documents, account, going, kept);
      moveCard("party.contact", from, to);
      moveReferences(data, CONTACT_REFERENCES, from, to);
    },
    // What a merge writes a name on: taken back, each row is found again by what it says.
    tables: Object.values(COPIES).map(({ table }) => table),
    onAccountMerge: (from, to) => {
      moveCard("party.account", from, to);
      foldGuest(data, from, to);
      moveReferences(data, ACCOUNT_REFERENCES, from, to);
    },
  });
  const products = createProductService(data, {
    flags: [PER_NIGHT, PER_PERSON],
    companyRate: () => vatRate() as Pct2,
    onEvent,
  });
  const attachments = createAttachmentStore(data);
  const tasks = createTaskService({
    store: createSqliteReminderStore({ context: facts }),
    now: clock.now,
  });
  // Moves the reminders of a merged card; the engine follows nobody up by itself.
  const reminders = createFollowupService({ context: data, triggers: [] });
  const pricing = createPricingService(facts, {
    dimensions: PRICE_DIMENSIONS,
    onEvent,
  });
  const employee = createEmployeeService(data, {
    contacts: party.contacts,
    onEvent,
  });
  const payer = (accountId: string) => buyerOf(cardOf(party, accountId));
  const documents = createCommercialDocumentService(data, {
    ledger: () => party.ledger,
    partyOf: payer,
    // The account it is of has written the debt (engine document section 3.5).
    unpostedTypes: [...SALES_INVOICE_TYPES],
    onEvent,
  });
  const invoices = createSalesInvoices(documents, {
    contactOf: payer,
    company: readCompany.bind(null, data),
    eInvoice: false,
  });
  return {
    party,
    products,
    pricing,
    treasury,
    documents,
    invoices,
    attachments,
    tasks,
    employee,
  };
};

export type { AccommodationServices };
export { createServices };
