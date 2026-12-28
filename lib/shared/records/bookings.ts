import { defineRecord } from "@handijitcom/engine-kit";

import { BOARDS } from "../rules/tariff";
import type { Tone } from "../types";

/** Where a booking stands; `expired` is an option whose time is over, read from the clock. */
const BOOKING_STATES = Object.freeze([
  { value: "option", label: "Opsiyon" },
  { value: "expired", label: "Opsiyonu doldu" },
  { value: "confirmed", label: "Kesin" },
  { value: "in_house", label: "İçeride" },
  { value: "checked_out", label: "Çıktı" },
  { value: "cancelled", label: "İptal" },
  { value: "no_show", label: "Gelmedi" },
] as const);

const BOOKING_STATE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  option: "warning",
  expired: "danger",
  confirmed: "info",
  in_house: "info",
  checked_out: "success",
  cancelled: "neutral",
  no_show: "danger",
});

const CHANNELS = Object.freeze([
  { value: "phone", label: "Telefon" },
  { value: "walk_in", label: "Kapıdan gelen" },
  { value: "message", label: "Mesaj" },
  { value: "agency", label: "Acenta" },
  { value: "online", label: "İnternet" },
  { value: "other", label: "Diğer" },
] as const);

const SEGMENTS = Object.freeze([
  { value: "individual", label: "Bireysel" },
  { value: "agency", label: "Acenta" },
  { value: "company", label: "Şirket" },
  { value: "group", label: "Grup" },
  { value: "online", label: "İnternet" },
] as const);

/** Where one room of a booking stands. */
const BOOKING_ROOM_STATES = Object.freeze([
  { value: "active", label: "Gelecek" },
  { value: "in_house", label: "İçeride" },
  { value: "checked_out", label: "Çıktı" },
  { value: "cancelled", label: "İptal" },
  { value: "no_show", label: "Gelmedi" },
] as const);

const BOOKING_ROOM_STATE_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  active: "warning",
  in_house: "info",
  checked_out: "success",
  cancelled: "neutral",
  no_show: "danger",
});

const ROOM_TYPE_REF = {
  kind: "ref",
  label: { term: "roomType" },
  record: "room_type",
  display: "name",
} as const;
const ROOM_REF = {
  kind: "ref",
  label: { term: "room" },
  record: "room",
  display: "title",
} as const;

/**
 * Rezervasyon (`bookings.booking`): who comes, and the first of its rooms. A booking of one room
 * is written whole with these fields (a file's row too); one of many has its own operation
 * (`bookings.create`). Its rooms change on the booking's page, by their own operations.
 */
const BOOKING = defineRecord({
  id: "booking",
  module: "bookings",
  class: "main",
  channel: "bookings.booking",
  terms: { one: "booking", many: "booking.plural" },
  fields: {
    code: { kind: "text", label: "No", readOnly: true, search: true },
    contact_name: {
      kind: "text",
      label: "Ad soyad",
      required: true,
      maxLength: 120,
      search: true,
    },
    phone: { kind: "phone", label: "Telefon", search: true },
    email: { kind: "email", label: "E-posta" },
    guest: {
      kind: "ref",
      // Not "Misafir": a file's column of that name holds the caller's name (`contact_name`).
      label: "Kayıtlı misafir ya da firma",
      record: "guest",
      display: "name",
      table: "party_account",
      help: "Boş bırakılırsa kaydı girişte açılır.",
    },
    contract: {
      kind: "ref",
      label: { term: "contract" },
      record: "agency_contract",
      display: "title",
      table: "accommodation_agency_contract",
      help: "Seçilirse fiyat kontrattan gelir, oda ücretini acenta öder.",
    },
    contract_title: { kind: "text", label: "Kontrat", readOnly: true },
    arrival_on: { kind: "date", label: "Giriş", required: true },
    departure_on: { kind: "date", label: "Çıkış", required: true },
    room_type: { ...ROOM_TYPE_REF, required: true },
    room: { ...ROOM_REF, help: "Boş kalırsa oda sonra atanır." },
    adults: {
      kind: "integer",
      label: "Yetişkin",
      required: true,
      default: 2,
      min: 1,
      max: 20,
    },
    board: {
      kind: "choice",
      label: "Pansiyon tipi",
      required: true,
      default: "BB",
      options: BOARDS,
    },
    price: {
      kind: "number",
      label: "Anlaşılan tutar",
      scale: "kurus",
      min: 0,
      help: "Boş bırakılırsa fiyat listesinden hesaplanır.",
    },
    channel: {
      kind: "choice",
      label: "Nereden geldi",
      required: true,
      default: "phone",
      options: CHANNELS,
    },
    channel_name: { kind: "text", label: "Kanal", readOnly: true },
    voucher_no: {
      kind: "text",
      label: "Voucher no",
      maxLength: 40,
      search: true,
    },
    // Asked by no form any more: what was written stays with its booking.
    segment: {
      kind: "choice",
      label: "Segment",
      options: SEGMENTS,
      readOnly: true,
    },
    group_name: {
      kind: "text",
      label: "Grup adı",
      maxLength: 80,
      search: true,
    },
    option_until: {
      kind: "wall-time",
      label: "Opsiyon bitişi",
      help: "Yazılırsa rezervasyon opsiyonlu açılır.",
    },
    note: { kind: "text", label: "Not", multiline: true, maxLength: 1_000 },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: BOOKING_STATES,
    },
    nights: { kind: "integer", label: "Gece", readOnly: true },
    room_count: { kind: "integer", label: "Oda", readOnly: true },
    room_codes: { kind: "text", label: "Oda no", readOnly: true },
    total: {
      kind: "number",
      label: "Oda tutarı",
      scale: "kurus",
      readOnly: true,
    },
    // Everything on the booking's accounts, with the nights still to come and their tax.
    amount: { kind: "number", label: "Tutar", scale: "kurus", readOnly: true },
    // Off all of it, as it will be when the nights still to come are on the accounts.
    discount: {
      kind: "number",
      label: "İskonto",
      scale: "kurus",
      readOnly: true,
    },
    discount_rate: {
      kind: "number",
      label: "İskonto (%)",
      scale: "pct2",
      readOnly: true,
    },
    paid: { kind: "number", label: "Ödenen", scale: "kurus", readOnly: true },
    left: { kind: "number", label: "Kalan", scale: "kurus", readOnly: true },
    title: { kind: "text", label: "Rezervasyon", readOnly: true },
    is_room_missing: {
      kind: "boolean",
      label: "Odası atanmamış",
      readOnly: true,
    },
    is_overbooked: { kind: "boolean", label: "Fazla satış", readOnly: true },
  },
  title: "title",
  rules: ({ arrival_on: from, departure_on: to }) =>
    typeof from === "string" && typeof to === "string" && to <= from
      ? [{ field: "departure_on", message: "Çıkış girişten sonra olmalı." }]
      : [],
  list: {
    columns: [
      { field: "contact_name", sortable: false },
      { field: "room_codes", sortable: false },
      { field: "arrival_on" },
      { field: "departure_on" },
      { field: "nights", sortable: false },
      { field: "discount", sortable: false },
      { field: "amount", sortable: false },
      { field: "paid", sortable: false },
      { field: "left", sortable: false },
      { field: "state", sortable: false },
      { field: "phone", sortable: false },
      { field: "channel", sortable: false },
      { field: "code" },
    ],
    defaultSort: { field: "arrival_on", direction: "asc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      {
        id: "arrival",
        label: "Giriş",
        field: "arrival_on",
        kind: "date-range",
      },
      {
        id: "channel",
        label: "Nereden geldi",
        field: "channel",
        kind: "choice",
      },
      {
        id: "room-missing",
        label: "Odası atanmamış",
        field: "is_room_missing",
        kind: "boolean",
      },
      {
        id: "overbooked",
        label: "Fazla satış",
        field: "is_overbooked",
        kind: "boolean",
      },
      {
        id: "guest",
        label: { term: "guest" },
        field: "guest",
        kind: "ref",
      },
      {
        id: "contract",
        label: { term: "contract" },
        field: "contract",
        kind: "ref",
      },
    ],
  },
  import: {
    headers: {
      contact_name: ["misafir", "misafir adı", "isim", "müşteri"],
      phone: ["telefon", "cep"],
      arrival_on: ["giriş tarihi", "geliş", "check in"],
      departure_on: ["çıkış tarihi", "gidiş", "check out"],
      room_type: ["tip", "oda tipi"],
      room: ["oda", "oda no"],
      adults: ["kişi", "yetişkin sayısı"],
      board: ["pansiyon", "konsept"],
      price: ["tutar", "fiyat", "toplam"],
      channel: ["kanal", "kaynak"],
      voucher_no: ["voucher"],
      note: ["not", "açıklama"],
    },
  },
  export: {
    columns: [
      "code",
      "contact_name",
      "phone",
      "arrival_on",
      "departure_on",
      "nights",
      "room_count",
      "channel",
      "contract_title",
      "channel_name",
      "voucher_no",
      "group_name",
      "state",
      "total",
      "discount",
      "discount_rate",
      "amount",
      "paid",
      "left",
      "note",
    ],
  },
  print: false,
});

/**
 * Rezervasyonun odası (`bookings.room`): who comes, who is in and who leaves are lists of these.
 * Written by the booking's operations.
 */
const BOOKING_ROOM = defineRecord({
  id: "booking_room",
  module: "bookings",
  class: "main",
  channel: "bookings.room",
  terms: { one: "bookingRoom", many: "bookingRoom.plural" },
  fields: {
    booking: {
      kind: "ref",
      label: { term: "booking" },
      record: "booking",
      display: "title",
      readOnly: true,
    },
    code: { kind: "text", label: "Rezervasyon no", readOnly: true },
    contact_name: { kind: "text", label: "Ad soyad", readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    room: { ...ROOM_REF, readOnly: true },
    room_title: { kind: "text", label: { term: "room" }, readOnly: true },
    room_type: { ...ROOM_TYPE_REF, readOnly: true },
    type_name: { kind: "text", label: { term: "roomType" }, readOnly: true },
    arrival_on: { kind: "date", label: "Giriş", readOnly: true },
    departure_on: { kind: "date", label: "Çıkış", readOnly: true },
    nights: { kind: "integer", label: "Gece", readOnly: true },
    adults: { kind: "integer", label: "Yetişkin", readOnly: true },
    children: { kind: "integer", label: "Çocuk", readOnly: true },
    board: {
      kind: "choice",
      label: "Pansiyon tipi",
      readOnly: true,
      options: BOARDS,
    },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: BOOKING_ROOM_STATES,
    },
    is_option: { kind: "boolean", label: "Opsiyon", readOnly: true },
    total: { kind: "number", label: "Tutar", scale: "kurus", readOnly: true },
    // Of the whole booking: what its guest still has to pay, not what an agency pays.
    left: { kind: "number", label: "Kalan", scale: "kurus", readOnly: true },
    stay: { kind: "text", label: "Konaklama", readOnly: true },
  },
  title: "contact_name",
  list: {
    columns: [
      { field: "room_title", sortable: false },
      { field: "contact_name", sortable: false },
      { field: "type_name", sortable: false, priority: 3 },
      { field: "arrival_on" },
      { field: "departure_on" },
      { field: "adults", sortable: false, priority: 2 },
      { field: "children", sortable: false, priority: 4 },
      { field: "board", sortable: false, priority: 1 },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "arrival_on", direction: "asc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      {
        id: "arrival",
        label: "Giriş",
        field: "arrival_on",
        kind: "date-range",
      },
      {
        id: "departure",
        label: "Çıkış",
        field: "departure_on",
        kind: "date-range",
      },
      {
        id: "room-type",
        label: { term: "roomType" },
        field: "room_type",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: false,
  print: false,
});

export {
  BOOKING,
  BOOKING_ROOM,
  BOOKING_ROOM_STATE_TONES,
  BOOKING_ROOM_STATES,
  BOOKING_STATE_TONES,
  BOOKING_STATES,
  CHANNELS,
  SEGMENTS,
};
