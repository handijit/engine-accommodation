import type { DocumentChoiceRules } from "@handijitcom/doc-template";

/** What two people sign, or what the law words: it names whom to call, and nothing is added to it. */
const BINDING: DocumentChoiceRules = {
  phone: "always",
  signs: "always",
  note: "never",
};
/** A paper of the house: a note to the customer has no place on it. */
const INSIDE: DocumentChoiceRules = { signs: "on", note: "never" };

/**
 * What the company may switch on each document (ORTAK section 15). A document that is not here, and a
 * choice it leaves out, follow doc-template: the logo, the phone and the note are the company's to
 * choose; the signature boxes and the VAT always print.
 */
const DOCUMENT_RULES: Readonly<Record<string, DocumentChoiceRules>> = {
  "registration-card": BINDING,
  "privacy-notice": BINDING,
  "lost-item": { signs: "always" },
  // The guest calls the house by it.
  confirmation: { phone: "always" },
  payment: { signs: "on" },
  "down-payment": { signs: "on" },
  "cash-close": INSIDE,
  "audit-report": INSIDE,
  "breakfast-list": INSIDE,
  "guest-list": INSIDE,
  "hk-list": INSIDE,
};

export { DOCUMENT_RULES };
