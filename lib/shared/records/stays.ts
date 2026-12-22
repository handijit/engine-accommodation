import { defineRecord } from "@handijitcom/engine-kit";

import { ID_KINDS, NATIONALITIES } from "../rules/identity";
import type { Tone } from "../types";

const NOTICE_KINDS = Object.freeze([
  { value: "check_in", label: "Giriş" },
  { value: "check_out", label: "Çıkış" },
  { value: "room_change", label: "Oda değişikliği" },
] as const);

/** `overdue` is one still waiting on a later day than its own, read from the clock. */
const NOTICE_STATES = Object.freeze([
  { value: "pending", label: "Bekliyor" },
  { value: "overdue", label: "Süresi geçti" },
  { value: "manual_done", label: "Bildirildi (elle)" },
] as const);

const NOTICE_STATE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  pending: "warning",
  overdue: "danger",
  manual_done: "success",
});

const text = (label: string) =>
  ({ kind: "text", label, readOnly: true }) as const;

/** Who a guest is, as the register says it (1774 md. 2). */
const IDENTITY = {
  name: text("Ad soyad"),
  room_title: { kind: "text", label: { term: "room" }, readOnly: true },
  nationality: {
    kind: "choice",
    label: "Uyruk",
    readOnly: true,
    options: NATIONALITIES,
  },
  id_kind: {
    kind: "choice",
    label: "Belge türü",
    readOnly: true,
    options: ID_KINDS,
  },
  id_no: text("Belge no"),
  birth_on: { kind: "date", label: "Doğum tarihi", readOnly: true },
  father_name: text("Baba adı"),
  mother_name: text("Ana adı"),
} as const;

/** Konaklayan (`stays.guest`): every guest who slept in the house. Written by the check-in. */
const OCCUPANT = defineRecord({
  id: "stay_guest",
  module: "stays",
  class: "main",
  channel: "stays.guest",
  terms: { one: "occupant", many: "occupant.plural" },
  fields: {
    ...IDENTITY,
    booking: {
      kind: "ref",
      label: { term: "booking" },
      record: "booking",
      display: "title",
      readOnly: true,
    },
    entered_on: { kind: "date", label: "Giriş", readOnly: true },
    left_on: { kind: "date", label: "Çıkış", readOnly: true },
    is_in: { kind: "boolean", label: "İçeride", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name", sortable: false },
      { field: "room_title", sortable: false },
      { field: "nationality", sortable: false, priority: 2 },
      { field: "id_no", sortable: false, priority: 1 },
      { field: "entered_on" },
      { field: "left_on", sortable: false },
    ],
    defaultSort: { field: "entered_on", direction: "desc" },
    filters: [
      { id: "in-house", label: "İçeride", field: "is_in", kind: "boolean" },
      {
        id: "entered",
        label: "Giriş",
        field: "entered_on",
        kind: "date-range",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "name",
      "nationality",
      "id_kind",
      "id_no",
      "birth_on",
      "father_name",
      "mother_name",
      "room_title",
      "entered_on",
      "left_on",
    ],
  },
  print: false,
});

/**
 * Kimlik bildirimi (`stays.notice`): what the user enters on the police's own screen, and marks
 * by hand when it is done (engine document section 7.4); the program sends nothing.
 */
const NOTICE = defineRecord({
  id: "guest_notice",
  module: "stays",
  class: "main",
  channel: "stays.notice",
  terms: { one: "notice", many: "notice.plural" },
  fields: {
    ...IDENTITY,
    notice_kind: {
      kind: "choice",
      label: "Bildirim",
      readOnly: true,
      options: NOTICE_KINDS,
    },
    due_on: { kind: "date", label: "Gün", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: NOTICE_STATES,
    },
    is_open: { kind: "boolean", label: "Bekleyen", readOnly: true },
    done_on: { kind: "date", label: "Bildirildi", readOnly: true },
    reference: text("Not"),
  },
  title: "name",
  list: {
    columns: [
      { field: "name", sortable: false },
      { field: "room_title", sortable: false },
      { field: "notice_kind", sortable: false },
      { field: "id_no", sortable: false },
      { field: "nationality", sortable: false, priority: 2 },
      { field: "birth_on", sortable: false, priority: 3 },
      { field: "due_on" },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "due_on", direction: "asc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      { id: "open", label: "Bekleyen", field: "is_open", kind: "boolean" },
      {
        id: "kind",
        label: "Bildirim",
        field: "notice_kind",
        kind: "choice",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "notice_kind",
      "due_on",
      "state",
      "name",
      "nationality",
      "id_kind",
      "id_no",
      "birth_on",
      "father_name",
      "mother_name",
      "room_title",
    ],
  },
  print: false,
});

export { NOTICE, NOTICE_KINDS, NOTICE_STATE_TONES, NOTICE_STATES, OCCUPANT };
