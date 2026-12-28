import { contactFields, contactFilters } from "@handijitcom/domain-party";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { omit } from "../omit";
import { NATIONALITIES } from "../rules/identity";

/** What a card is to the house; the first is a new one's. */
const GUEST_KINDS = Object.freeze([
  { value: "guest", label: "Misafir" },
  { value: "company", label: "Firma" },
  { value: "agency", label: "Acenta" },
  { value: "supplier", label: "Tedarikçi" },
] as const);

/** What a guest likes, by its column (`accommodation_guest`). */
const PREFERENCE_FIELDS = Object.freeze({
  pillow: "Yastık ve yatak",
  allergy: "Alerji",
  diet: "Beslenme",
  celebration: "Kutlama",
} as const);

const FIELDS: FieldMap = {
  ...omit(
    contactFields({ kinds: GUEST_KINDS, person: true }),
    // The house's invoice is on paper: no e-document is made from it.
    "e_invoice",
    "source",
    "person_no",
    "card_no",
    "qr_code",
    "preferred_channel"
  ),
  nationality: { kind: "choice", label: "Uyruk", options: NATIONALITIES },
  ...Object.fromEntries(
    Object.entries(PREFERENCE_FIELDS).map(([field, label]) => [
      field,
      { kind: "text", label, maxLength: 200 } as const,
    ])
  ),
  blacklisted: {
    kind: "boolean",
    label: "Kara listede",
    default: false,
    help: "Seçildiği yerde kırmızı uyarı görünür; işi durdurmaz.",
  },
  deposit_required: {
    kind: "boolean",
    label: "Kapora zorunlu",
    default: false,
  },
  last_stay: { kind: "date", label: "Son konaklama", readOnly: true },
  last_room: { kind: "text", label: "Son oda", readOnly: true },
  stays: { kind: "integer", label: "Konaklama sayısı", readOnly: true },
};

/**
 * Misafir ya da firma (`party.account`): domain-party's contact with its TRY account, and
 * `accommodation_guest` beside it. The record's id is the account's.
 */
const GUEST = defineRecord({
  id: "guest",
  module: "party",
  class: "main",
  channel: "party.account",
  terms: { one: "guest", many: "guest.plural" },
  fields: FIELDS,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "balance" },
      { field: "phone" },
      { field: "last_stay", sortable: false },
      { field: "last_room", sortable: false },
      { field: "stays", sortable: false },
      { field: "kind" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      ...contactFilters(["kind", "debtor", "overdue"]),
      {
        id: "blacklisted",
        label: "Kara listede",
        field: "blacklisted",
        kind: "boolean",
      },
    ],
  },
  import: {
    duplicates: ["phone", "tax_number"],
    headers: {
      name: ["misafir", "misafir adı", "ad soyad", "ünvan", "isim"],
      phone: ["telefon", "cep", "cep telefonu", "gsm"],
      tax_number: ["tckn", "vkn", "tc kimlik no", "vergi no"],
      opening_balance: ["borç", "bakiye", "önceki borcu"],
      nationality: ["uyruk", "uyruğu", "ülke"],
    },
  },
  export: {
    columns: [
      "name",
      "kind",
      "phone",
      "email",
      "nationality",
      "tax_number",
      "tax_office",
      "address",
      "district",
      "city",
      "birth_date",
      ...Object.keys(PREFERENCE_FIELDS),
      "blacklisted",
      "deposit_required",
      "last_stay",
      "last_room",
      "stays",
      "balance",
    ],
  },
  print: false,
});

export { GUEST, GUEST_KINDS, PREFERENCE_FIELDS };
