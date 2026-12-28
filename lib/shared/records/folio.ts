import { defineRecord } from "@handijitcom/engine-kit";

import type { Tone } from "../types";

/** Where an account stands; the last two are read from what is still owed and its day. */
const FOLIO_STATES = Object.freeze([
  { value: "open", label: "Açık" },
  { value: "waiting", label: "Kapalı, ödeme bekliyor" },
  { value: "overdue", label: "Ödeme tarihi geçti" },
  { value: "paid", label: "Kapalı ve ödenmiş" },
] as const);

const FOLIO_STATE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  open: "info",
  waiting: "warning",
  overdue: "danger",
  paid: "success",
});

const FOLIO_KINDS = Object.freeze([
  { value: "guest", label: "Misafir" },
  { value: "company", label: "Firma" },
  { value: "agency", label: "Acenta" },
] as const);

/** What a line of an account is, as its page says it. */
const FOLIO_LINE_KINDS: Readonly<Record<string, string>> = Object.freeze({
  room: "Oda ücreti",
  extra: "Ek hizmet",
  lodging_tax: "Konaklama vergisi",
  discount: "İndirim",
  fee: "İptal kesintisi",
  payment: "Tahsilat",
  refund: "İade",
  transfer_in: "Taşındı",
  transfer_out: "Taşındı",
  correction: "Düzeltme",
});

/** Hesap (`folio.folio`): what a booking's payer owes, line by line; written by its operations. */
const FOLIO_RECORD = defineRecord({
  id: "folio",
  module: "folio",
  class: "main",
  channel: "folio.folio",
  terms: { one: "folio", many: "folio.plural" },
  fields: {
    code: { kind: "text", label: "No", readOnly: true, search: true },
    title: { kind: "text", label: "Ad", readOnly: true, search: true },
    guest: {
      kind: "ref",
      label: "Kimin",
      record: "guest",
      display: "name",
      table: "party_account",
      readOnly: true,
    },
    party_name: { kind: "text", label: "Kimin", readOnly: true },
    folio_kind: {
      kind: "choice",
      label: "Tür",
      readOnly: true,
      options: FOLIO_KINDS,
    },
    booking: {
      kind: "ref",
      label: { term: "booking" },
      record: "booking",
      display: "title",
      readOnly: true,
    },
    booking_code: { kind: "text", label: "Rezervasyon no", readOnly: true },
    rooms: { kind: "text", label: { term: "room" }, readOnly: true },
    opened_on: { kind: "date", label: "Açılış", readOnly: true },
    due_on: { kind: "date", label: "Ödeme tarihi", readOnly: true },
    charged: {
      kind: "number",
      label: "Borç",
      scale: "kurus",
      readOnly: true,
    },
    paid: { kind: "number", label: "Ödenen", scale: "kurus", readOnly: true },
    left: { kind: "number", label: "Kalan", scale: "kurus", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: FOLIO_STATES,
    },
    is_closed: { kind: "boolean", label: "Kapalı", readOnly: true },
    is_owing: { kind: "boolean", label: "Kalanı olan", readOnly: true },
  },
  title: "title",
  list: {
    columns: [
      { field: "code", priority: 3 },
      { field: "title", sortable: false },
      { field: "rooms", sortable: false, priority: 1 },
      { field: "folio_kind", sortable: false, priority: 5 },
      { field: "opened_on", priority: 4 },
      { field: "charged", sortable: false, priority: 2 },
      { field: "paid", sortable: false, priority: 2 },
      { field: "left", sortable: false },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "opened_on", direction: "desc" },
    totals: ["charged", "paid", "left"],
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      { id: "kind", label: "Tür", field: "folio_kind", kind: "choice" },
      {
        id: "opened",
        label: "Açılış",
        field: "opened_on",
        kind: "date-range",
      },
      {
        id: "owing",
        label: "Kalanı olan",
        field: "is_owing",
        kind: "boolean",
      },
      { id: "guest", label: "Kimin", field: "guest", kind: "ref" },
    ],
  },
  import: false,
  export: {
    columns: [
      "code",
      "title",
      "party_name",
      "folio_kind",
      "booking_code",
      "opened_on",
      "due_on",
      "charged",
      "paid",
      "left",
      "state",
    ],
  },
  print: false,
});

export {
  FOLIO_KINDS,
  FOLIO_LINE_KINDS,
  FOLIO_RECORD,
  FOLIO_STATE_TONES,
  FOLIO_STATES,
};
