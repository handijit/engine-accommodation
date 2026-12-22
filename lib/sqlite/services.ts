import type { DataContext } from "@handijitcom/data/sqlite";
import { createPartyStore } from "@handijitcom/domain-party/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import { createPricingService } from "@handijitcom/domain-pricing/sqlite";
import type { PricingService } from "@handijitcom/domain-pricing/sqlite";
import { createProductService } from "@handijitcom/domain-product/sqlite";
import type { ProductService } from "@handijitcom/domain-product/sqlite";
import {
  PER_NIGHT,
  PER_PERSON,
  PRICE_DIMENSIONS,
} from "@handijitcom/engine-accommodation";
import type {
  CompanyClock,
  EngineContext,
} from "@handijitcom/engine-kit/sqlite";

import {
  createCardMove,
  foldGuest,
  moveReferences,
  referencesTo,
} from "./merge";
import { ACCOMMODATION_TABLES } from "./schema";

/** The engine's own columns that name a contact, and those that name an account. */
const CONTACT_REFERENCES = referencesTo(ACCOMMODATION_TABLES, "party_contact");
const ACCOUNT_REFERENCES = referencesTo(ACCOMMODATION_TABLES, "party_account");

/** The domain packages' services of one open file. */
type AccommodationServices = {
  readonly party: PartyStore;
  readonly products: ProductService;
  readonly pricing: PricingService;
};

/** Makes the domain packages' services over the file, each told what the others need. */
const createServices = (
  { data, events }: EngineContext,
  clock: CompanyClock
): AccommodationServices => {
  const onEvent = events.emit;
  /** Every package in the chain that names a card: a new one is added here with its tables. */
  const moveCard = createCardMove(() => ({
    subjects: [pricing, products],
    accounts: [],
  }));
  const party = createPartyStore(data, {
    onEvent,
    onContactMerge: (from, to) => {
      moveCard("party.contact", from, to);
      moveReferences(data, CONTACT_REFERENCES, from, to);
    },
    onAccountMerge: (from, to) => {
      moveCard("party.account", from, to);
      foldGuest(data, from, to);
      moveReferences(data, ACCOUNT_REFERENCES, from, to);
    },
  });
  const products = createProductService(data, {
    flags: [PER_NIGHT, PER_PERSON],
    onEvent,
  });
  // Its day is the company's: a sample writes its price list in the past.
  const facts: DataContext = { ...data, now: clock.now };
  const pricing = createPricingService(facts, {
    dimensions: PRICE_DIMENSIONS,
    onEvent,
  });
  return { party, products, pricing };
};

export type { AccommodationServices };
export { createServices };
