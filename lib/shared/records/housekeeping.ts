import { defineRecord } from "@handijitcom/engine-kit";

import type { Tone } from "../types";

const LOST_ITEM_STATES = Object.freeze([
  { value: "stored", label: "Saklanıyor" },
  { value: "returned", label: "Teslim edildi" },
  { value: "disposed", label: "Elden çıkarıldı" },
] as const);
const LOST_ITEM_STATE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  stored: "warning",
  returned: "success",
  disposed: "neutral",
});

/** Kayıp eşya (`housekeeping.lost-item`): what a guest left behind, and where it went. */
const LOST_ITEM = defineRecord({
  id: "lost_item",
  module: "housekeeping",
  class: "main",
  channel: "housekeeping.lost-item",
  terms: { one: "lostItem", many: "lostItem.plural" },
  fields: {
    code: { kind: "text", label: "No", readOnly: true },
    description: {
      kind: "text",
      label: "Eşya",
      required: true,
      maxLength: 200,
      help: "Rengi, markası ve ayırt eden yanı.",
    },
    found_on: { kind: "date", label: "Bulunduğu gün", required: true },
    room: {
      kind: "ref",
      label: { term: "room" },
      record: "room",
      display: "title",
    },
    place: {
      kind: "text",
      label: "Yer",
      maxLength: 80,
      help: "Odada değilse: lobi, kahvaltı salonu gibi.",
    },
    found_by: { kind: "text", label: "Bulan", maxLength: 80 },
    where: { kind: "text", label: "Nerede", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: LOST_ITEM_STATES,
    },
    returned_to: { kind: "text", label: "Teslim alan", readOnly: true },
    closed_on: { kind: "date", label: "Kapandığı gün", readOnly: true },
  },
  title: "description",
  list: {
    columns: [
      { field: "code", sortable: false },
      { field: "description", sortable: false },
      { field: "where", sortable: false },
      { field: "found_on" },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "found_on", direction: "desc" },
    filters: [{ id: "state", label: "Durum", field: "state", kind: "choice" }],
  },
  import: false,
  export: {
    columns: [
      "code",
      "description",
      "found_on",
      "where",
      "found_by",
      "state",
      "returned_to",
      "closed_on",
    ],
  },
  print: false,
});

export { LOST_ITEM, LOST_ITEM_STATE_TONES, LOST_ITEM_STATES };
