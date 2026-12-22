import { PRODUCT_FIELDS } from "@handijitcom/domain-product";
import { defineRecord } from "@handijitcom/engine-kit";

import { BOARDS } from "../rules/tariff";

/** What an extra is charged by. */
const EXTRA_PER = Object.freeze([
  { value: "piece", label: "Adet" },
  { value: "night", label: "Gece" },
  { value: "person", label: "Kişi" },
  { value: "person_night", label: "Kişi ve gece" },
] as const);

/** Ek hizmet (`pricing.extra`): domain-product's service card with what it is charged by. */
const EXTRA = defineRecord({
  id: "extra_service",
  module: "pricing",
  class: "main",
  channel: "pricing.extra",
  terms: { one: "extra", many: "extra.plural" },
  fields: {
    name: PRODUCT_FIELDS.name,
    sale_price: {
      ...PRODUCT_FIELDS.sale_price,
      label: "Fiyat (KDV dahil)",
      required: true,
    },
    per: {
      kind: "choice",
      label: "Birim",
      required: true,
      default: "piece",
      options: EXTRA_PER,
    },
    vat_rate: PRODUCT_FIELDS.vat_rate,
    active: { kind: "boolean", label: "Kullanımda", default: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "per", sortable: false },
      { field: "sale_price" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: {
    headers: {
      name: ["hizmet", "ek hizmet", "ad"],
      sale_price: ["fiyat", "tutar"],
      per: ["birim"],
      vat_rate: ["kdv"],
    },
  },
  export: { columns: ["name", "per", "sale_price", "vat_rate"] },
  print: false,
});

const nightPrice = (label: string) =>
  ({ kind: "number", label, scale: "kurus", min: 0 }) as const;

/**
 * Fiyat satırı (`pricing.price`): one type with its board in one season of the price list. The
 * screen edits the whole list (`pricing.tariff.save`); this record is its Excel file, read from
 * the list in force or the draft and written into the draft.
 */
const PRICE = defineRecord({
  id: "season_price",
  module: "pricing",
  class: "main",
  channel: "pricing.price",
  terms: { one: "price", many: "price.plural" },
  fields: {
    label: { kind: "text", label: "Satır", readOnly: true, search: true },
    room_type: {
      kind: "ref",
      label: { term: "roomType" },
      record: "room_type",
      display: "name",
      table: "accommodation_room_type",
      required: true,
    },
    board: {
      kind: "choice",
      label: "Pansiyon tipi",
      required: true,
      default: "BB",
      options: BOARDS,
    },
    season: {
      kind: "text",
      label: "Sezon",
      maxLength: 60,
      help: "Boş satır, sezon dışındaki gecelerin fiyatıdır.",
    },
    price: { ...nightPrice("Gece fiyatı"), required: true },
    weekend: nightPrice("Hafta sonu"),
    single: nightPrice("Tek kişi"),
    extra: nightPrice("Ek kişi"),
    min_nights: {
      kind: "integer",
      label: "En az gece",
      required: true,
      default: 1,
      min: 1,
      max: 60,
    },
  },
  title: "label",
  list: {
    columns: [
      { field: "room_type", sortable: false },
      { field: "board", sortable: false },
      { field: "season", sortable: false },
      { field: "price", sortable: false },
      { field: "weekend", sortable: false },
      { field: "single", sortable: false },
      { field: "extra", sortable: false },
      { field: "min_nights", sortable: false },
    ],
    defaultSort: { field: "label", direction: "asc" },
  },
  import: {
    headers: {
      room_type: ["tip", "oda tipi", "oda"],
      board: ["pansiyon", "konsept"],
      season: ["dönem"],
      price: ["fiyat", "gece", "oda fiyatı"],
      weekend: ["hafta sonu fiyatı"],
      single: ["tek kişilik"],
      extra: ["ilave kişi", "ek yetişkin"],
      min_nights: ["en az", "minimum gece"],
    },
  },
  export: {
    columns: [
      "room_type",
      "board",
      "season",
      "price",
      "weekend",
      "single",
      "extra",
      "min_nights",
    ],
  },
  print: false,
});

export { EXTRA, EXTRA_PER, PRICE };
