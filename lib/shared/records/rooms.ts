import { defineRecord } from "@handijitcom/engine-kit";

const BLOCK_KINDS = Object.freeze([
  { value: "out_of_order", label: "Arızalı" },
  { value: "maintenance", label: "Bakım" },
  { value: "house_use", label: "İşletme kullanımı" },
] as const);

/** How many a room holds; a room sold by its name has them of its own. */
const CAPACITY = {
  base_adults: {
    kind: "integer",
    label: "Olağan yetişkin",
    min: 1,
    max: 20,
    help: "Gece fiyatının kaç yetişkin için olduğu.",
  },
  max_adults: { kind: "integer", label: "En çok yetişkin", min: 1, max: 20 },
  max_children: { kind: "integer", label: "En çok çocuk", min: 0, max: 10 },
} as const;

const capacityRule = (row: {
  readonly base_adults?: unknown;
  readonly max_adults?: unknown;
}) =>
  typeof row.base_adults === "number" &&
  typeof row.max_adults === "number" &&
  row.max_adults < row.base_adults
    ? [
        {
          field: "max_adults",
          message: "En çok yetişkin, olağan yetişkinden az olamaz.",
        },
      ]
    : [];

/** Oda tipi (`rooms.room-type`): what is booked and priced. */
const ROOM_TYPE = defineRecord({
  id: "room_type",
  module: "rooms",
  class: "main",
  channel: "rooms.room-type",
  terms: { one: "roomType", many: "roomType.plural" },
  fields: {
    code: { kind: "text", label: "Kod", required: true, maxLength: 20 },
    name: { kind: "text", label: "Ad", required: true, maxLength: 60 },
    base_adults: { ...CAPACITY.base_adults, required: true, default: 2 },
    max_adults: { ...CAPACITY.max_adults, required: true, default: 2 },
    max_children: { ...CAPACITY.max_children, required: true, default: 1 },
    extra_beds: {
      kind: "integer",
      label: "Ek yatak",
      required: true,
      default: 0,
      min: 0,
      max: 5,
    },
    active: { kind: "boolean", label: "Kullanımda", default: true },
    room_count: { kind: "integer", label: "Oda", readOnly: true },
  },
  title: "name",
  rules: capacityRule,
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "base_adults", sortable: false, priority: 2 },
      { field: "max_adults", sortable: false, priority: 1 },
      { field: "max_children", sortable: false, priority: 3 },
      { field: "room_count", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: {
    columns: [
      "code",
      "name",
      "base_adults",
      "max_adults",
      "max_children",
      "extra_beds",
    ],
  },
  print: false,
});

/** Oda (`rooms.room`). Sold by its name, it has a type of its own behind it. */
const ROOM = defineRecord({
  id: "room",
  module: "rooms",
  class: "main",
  channel: "rooms.room",
  terms: { one: "room", many: "room.plural" },
  fields: {
    code: {
      kind: "text",
      label: "Oda no",
      required: true,
      maxLength: 20,
      search: true,
    },
    name: { kind: "text", label: "Oda adı", maxLength: 60, search: true },
    room_type: {
      kind: "ref",
      label: { term: "roomType" },
      record: "room_type",
      display: "name",
      table: "accommodation_room_type",
    },
    ...CAPACITY,
    floor: { kind: "text", label: "Kat", maxLength: 20 },
    features: {
      kind: "text",
      label: "Özellikler",
      maxLength: 200,
      help: "Manzara, balkon, şömine, küvet gibi.",
    },
    sellable: { kind: "boolean", label: "Satışa açık", default: true },
    type_name: {
      kind: "text",
      label: { term: "roomType" },
      readOnly: true,
    },
    title: { kind: "text", label: { term: "room" }, readOnly: true },
  },
  title: "title",
  rules: capacityRule,
  list: {
    columns: [
      { field: "code" },
      { field: "name", sortable: false, priority: 1 },
      { field: "type_name", sortable: false },
      { field: "floor", priority: 2 },
      { field: "sellable", sortable: false },
    ],
    defaultSort: { field: "code", direction: "asc" },
    filters: [
      {
        id: "room-type",
        label: { term: "roomType" },
        field: "room_type",
        kind: "ref",
      },
      {
        id: "sellable",
        label: "Satışa açık",
        field: "sellable",
        kind: "boolean",
      },
    ],
  },
  import: {
    key: "code",
    headers: {
      code: ["oda", "oda numarası", "no"],
      name: ["ad", "oda adı"],
      room_type: ["tip", "oda tipi", "tür"],
      max_adults: ["kişi", "kapasite"],
      floor: ["kat"],
    },
  },
  export: {
    columns: [
      "code",
      "name",
      "room_type",
      "base_adults",
      "max_adults",
      "max_children",
      "floor",
      "features",
      "sellable",
    ],
  },
  print: false,
});

/** Satış dışı (`rooms.block`): the nights a room is not given to anyone. */
const BLOCK = defineRecord({
  id: "room_block",
  module: "rooms",
  class: "main",
  channel: "rooms.block",
  terms: { one: "block", many: "block.plural" },
  fields: {
    room: {
      kind: "ref",
      label: { term: "room" },
      record: "room",
      display: "title",
      required: true,
    },
    starts_on: { kind: "date", label: "İlk gece", required: true },
    ends_on: {
      kind: "date",
      label: "Yeniden açılış",
      required: true,
      help: "O günün gecesi oda yeniden satılır.",
    },
    block_kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "maintenance",
      options: BLOCK_KINDS,
    },
    reason: { kind: "text", label: "Neden", required: true, maxLength: 200 },
    room_title: { kind: "text", label: { term: "room" }, readOnly: true },
  },
  title: "room_title",
  rules: ({ starts_on: from, ends_on: to, reason }) => [
    ...(typeof from === "string" && typeof to === "string" && to <= from
      ? [
          {
            field: "ends_on",
            message: "Yeniden açılış ilk geceden sonra olmalı.",
          },
        ]
      : []),
    ...(typeof reason === "string" && reason.trim().length < 3
      ? [{ field: "reason", message: "Nedenini en az üç harfle yazın." }]
      : []),
  ],
  list: {
    columns: [
      { field: "room_title", sortable: false },
      { field: "starts_on" },
      { field: "ends_on" },
      { field: "block_kind", sortable: false },
      { field: "reason", sortable: false, priority: 1 },
    ],
    defaultSort: { field: "starts_on", direction: "desc" },
    filters: [
      { id: "kind", label: "Tür", field: "block_kind", kind: "choice" },
      { id: "room", label: { term: "room" }, field: "room", kind: "ref" },
    ],
  },
  import: false,
  export: {
    columns: ["room", "starts_on", "ends_on", "block_kind", "reason"],
  },
  print: false,
});

export { BLOCK, BLOCK_KINDS, ROOM, ROOM_TYPE };
