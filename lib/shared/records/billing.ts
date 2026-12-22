import { documentFields } from "@handijitcom/domain-commercial-document";
import { defineRecord } from "@handijitcom/engine-kit";

import { omit } from "../omit";

/** What a movement of the till is, as the user reads it. */
const MOVEMENT_KINDS = Object.freeze([
  { value: "collection", label: "Tahsilat" },
  { value: "down_payment", label: "Kapora" },
  { value: "refund", label: "Tahsilat iadesi" },
  { value: "payment", label: "Ödeme" },
  { value: "expense", label: "Gider" },
  { value: "income", label: "Gelir" },
  { value: "adjustment", label: "Düzeltme" },
] as const);

const PAYMENT_WAYS = Object.freeze([
  { value: "cash", label: "Nakit" },
  { value: "card", label: "Kart" },
  { value: "wire_transfer", label: "Havale" },
] as const);

/** The kinds of income and expense a house starts its book with. */
const BOOK_CATEGORIES = Object.freeze({
  expense: [
    "Mutfak ve kahvaltı",
    "Temizlik ve çamaşır",
    "Elektrik, su, doğal gaz",
    "Bakım ve onarım",
    "Personel",
    "Kira",
    "Diğer gider",
  ],
  income: ["Diğer gelir"],
} as const);

const GUEST_REF = {
  kind: "ref",
  label: "Kim",
  record: "guest",
  display: "name",
  table: "party_account",
  readOnly: true,
} as const;

/** Tahsilat ve ödeme (`billing.payment`): the money's own rows; one is taken back, never changed. */
const PAYMENT = defineRecord({
  id: "payment",
  module: "billing",
  class: "main",
  channel: "billing.payment",
  terms: { one: "payment", many: "payment.plural" },
  fields: {
    number: { kind: "text", label: "Makbuz no", readOnly: true, search: true },
    date: { kind: "date", label: "Tarih", readOnly: true },
    guest: GUEST_REF,
    party_name: { kind: "text", label: "Kim", readOnly: true },
    movement_kind: {
      kind: "choice",
      label: "Tür",
      readOnly: true,
      options: MOVEMENT_KINDS,
    },
    method: {
      kind: "choice",
      label: "Ödeme türü",
      readOnly: true,
      options: PAYMENT_WAYS,
    },
    account_name: { kind: "text", label: "Nereye", readOnly: true },
    description: { kind: "text", label: "Açıklama", readOnly: true },
    amount: { kind: "number", label: "Tutar", scale: "kurus", readOnly: true },
    is_taken_back: { kind: "boolean", label: "Geri alındı", readOnly: true },
  },
  title: "number",
  list: {
    columns: [
      { field: "number", sortable: false },
      { field: "date" },
      { field: "party_name", sortable: false },
      { field: "movement_kind", sortable: false, priority: 2 },
      { field: "method", sortable: false, priority: 1 },
      { field: "description", sortable: false, priority: 3 },
      { field: "amount", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "kind", label: "Tür", field: "movement_kind", kind: "choice" },
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "guest", label: "Kim", field: "guest", kind: "ref" },
    ],
  },
  import: false,
  export: {
    columns: [
      "number",
      "date",
      "party_name",
      "movement_kind",
      "method",
      "account_name",
      "description",
      "amount",
    ],
  },
  print: false,
});

/** Fatura (`billing.invoice`): an account's, or the return of one. */
const INVOICE = defineRecord({
  id: "invoice",
  module: "billing",
  class: "main",
  channel: "billing.invoice",
  terms: { one: "invoice", many: "invoice.plural" },
  fields: {
    // It is due when its account is; what it is for is its reference.
    ...omit(documentFields(), "account", "due_date", "note"),
    guest: GUEST_REF,
    reference: { kind: "text", label: "Hesap", readOnly: true },
  },
  title: "number",
  list: {
    columns: [
      { field: "number" },
      { field: "date" },
      { field: "party_name" },
      { field: "status", sortable: false, priority: 1 },
      { field: "payable" },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      {
        id: "type",
        label: "Fatura türü",
        field: "document_type",
        kind: "choice",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "number",
      "date",
      "party_name",
      "status",
      "subtotal",
      "vat_total",
      "other_tax_text",
      "payable",
    ],
  },
  print: false,
});

export { BOOK_CATEGORIES, INVOICE, MOVEMENT_KINDS, PAYMENT, PAYMENT_WAYS };
