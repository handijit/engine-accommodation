import { defineRecord } from "@handijitcom/engine-kit";

import type { Tone } from "../types";

/** Where a contract stands; `expired` is one whose last night is behind, read from the clock. */
const CONTRACT_STATES = Object.freeze([
  { value: "draft", label: "Taslak" },
  { value: "active", label: "Yürürlükte" },
  { value: "expired", label: "Süresi doldu" },
  { value: "ended", label: "Sonlandırıldı" },
] as const);

const CONTRACT_STATE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  draft: "warning",
  active: "success",
  expired: "neutral",
  ended: "neutral",
});

/** Whether the contract's prices are what the agency pays, or what its share comes off. */
const RATE_MODES = Object.freeze([
  { value: "net", label: "Net" },
  { value: "commission", label: "Komisyonlu" },
] as const);

/**
 * Acenta kontratı (`agency.contract`): the days, the kind of price and the release of an agency's
 * rooms. Its price list, its children and early booking rules and its allotment have their own
 * operations.
 */
const CONTRACT = defineRecord({
  id: "agency_contract",
  module: "agency",
  class: "main",
  channel: "agency.contract",
  terms: { one: "contract", many: "contract.plural" },
  fields: {
    code: { kind: "text", label: "No", readOnly: true, search: true },
    account: {
      kind: "ref",
      label: "Acenta",
      record: "guest",
      display: "name",
      table: "party_account",
      required: true,
      help: "Acenta kaydı yoksa önce Misafirler › Acentalar'dan ekleyin.",
    },
    name: {
      kind: "text",
      label: "Kontratın adı",
      required: true,
      maxLength: 80,
      search: true,
      help: "Ör. 2027 yaz.",
    },
    starts_on: { kind: "date", label: "İlk gece", required: true },
    ends_on: { kind: "date", label: "Son gece", required: true },
    rate_mode: {
      kind: "choice",
      label: "Fiyat türü",
      required: true,
      default: "net",
      options: RATE_MODES,
      help: "Net: acenta kontrat fiyatını öder. Komisyonlu: komisyonu düşülmüş tutarı öder.",
    },
    commission_pct: {
      kind: "number",
      label: "Komisyon oranı",
      scale: "pct2",
      min: 0,
      max: 10_000,
      visibleWhen: { field: "rate_mode", is: ["commission"] },
    },
    release_days: {
      kind: "integer",
      label: "Kontenjan kaç gün önce bırakılsın",
      required: true,
      default: 7,
      min: 0,
      max: 120,
      help: "Satılmayan odalar geceden bu kadar gün önce genel satışa döner.",
    },
    agency: { kind: "text", label: "Acenta adı", readOnly: true },
    title: { kind: "text", label: "Kontrat", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: CONTRACT_STATES,
    },
  },
  title: "title",
  rules: ({
    commission_pct: share,
    ends_on: to,
    rate_mode: mode,
    starts_on: from,
  }) => [
    ...(typeof from === "string" && typeof to === "string" && to <= from
      ? [{ field: "ends_on", message: "Son gece ilk geceden sonra olmalı." }]
      : []),
    ...(mode === "commission" && !(typeof share === "number" && share > 0)
      ? [{ field: "commission_pct", message: "Komisyon oranını yazın." }]
      : []),
  ],
  list: {
    columns: [
      { field: "agency", sortable: false },
      { field: "name", sortable: false },
      { field: "starts_on" },
      { field: "ends_on", sortable: false },
      { field: "rate_mode", sortable: false },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "starts_on", direction: "desc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      { id: "account", label: "Acenta", field: "account", kind: "ref" },
    ],
  },
  import: false,
  export: {
    columns: [
      "code",
      "agency",
      "name",
      "starts_on",
      "ends_on",
      "rate_mode",
      "commission_pct",
      "release_days",
      "state",
    ],
  },
  print: false,
});

export { CONTRACT, CONTRACT_STATE_TONES, CONTRACT_STATES, RATE_MODES };
