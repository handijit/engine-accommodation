import type { JsonValue } from "@handijitcom/data";

import type { CancelRule, LodgingTaxRate } from "./rules/folio";
import type { BoardCode, ChildRate } from "./rules/tariff";

/** A ready text of Ayarlar › Mesaj metinleri, in app-kit's `MessageTextDefinition` shape. */
type MessageText = {
  readonly kind: string;
  /** The module whose records it is written for: a program without it has no such text. */
  readonly module: string;
  readonly label: string;
  readonly setting: string;
  readonly marks: readonly string[];
};

/**
 * The program's ready texts (ORTAK section 13: the program sends nothing, the user presses Send
 * in WhatsApp). Every text also has {misafir}, {firma} and {telefon}.
 */
const MESSAGE_TEXTS: readonly MessageText[] = Object.freeze([
  {
    kind: "reservation",
    module: "bookings",
    label: "Rezervasyon teyidi",
    setting: "messaging.text.reservation",
    marks: ["giriş", "çıkış", "oda", "tutar", "kapora"],
  },
  {
    kind: "directions",
    module: "bookings",
    label: "Yol tarifi",
    setting: "messaging.text.directions",
    marks: ["giriş", "adres"],
  },
  {
    kind: "thanks",
    module: "stays",
    label: "Çıkış sonrası teşekkür",
    setting: "messaging.text.thanks",
    marks: [],
  },
]);

/** The kind of house, chosen once at the first start (engine document section 1.1). */
const BUSINESS_TYPES = Object.freeze([
  { value: "hotel", label: "Otel" },
  { value: "boutique", label: "Butik otel" },
  { value: "guesthouse", label: "Pansiyon ya da apart" },
] as const);
type BusinessType = (typeof BUSINESS_TYPES)[number]["value"];

/** A season of the price list: a name, and its days every year (`MM-DD`) or once (`YYYY-MM-DD`). */
type Season = {
  readonly code: string;
  readonly name: string;
  readonly from: string;
  readonly to: string;
};

/** Every setting's value until the user changes it. */
const SETTING_DEFAULTS = Object.freeze({
  "core.businessType": "hotel",
  /** Whether a booking is of a type (`room_type`) or of one room by its name (`room`). */
  "core.sellBy": "room_type",
  "core.checkInTime": "14:00",
  "core.checkOutTime": "12:00",
  /** The hours an option is kept for unless another end is written. */
  "bookings.optionHours": 48,
  "pricing.seasons": [] as readonly Season[],
  /** The board types the house sells, in the order of the lists. */
  "pricing.boards": ["RO", "BB", "HB", "FB", "AI"] as readonly BoardCode[],
  /** The nights with the weekend's price, by the day they begin on (0 is Sunday). */
  "pricing.weekendNights": [5, 6] as readonly number[],
  "pricing.childRates": [
    { to: 6, percent: 0 },
    { to: 12, percent: 50 },
  ] as readonly ChildRate[],
  /** What is kept when a booking is given up; null: nothing, and its confirmation says so. */
  "bookings.cancelRule": null as CancelRule | null,
  /** The lodging tax by the night's day (YASAL.md); no line: none is written. */
  "folio.lodgingTax": [
    { from: "2026-05-01", to: "2027-12-31", rate: 100 },
    { from: "2028-01-01", to: null, rate: 200 },
  ] as readonly LodgingTaxRate[],
  /** The days a company or an agency pays its closed account in. */
  "folio.companyDueDays": 30,
  "messaging.text.reservation":
    "Sayın {misafir}, {giriş} – {çıkış} tarihleri için rezervasyonunuz alındı. {oda}, toplam {tutar}. {firma} · {telefon}",
  "messaging.text.directions":
    "Sayın {misafir}, {giriş} günü sizi bekliyoruz. Adresimiz: {adres}. {firma} · {telefon}",
  "messaging.text.thanks":
    "Sayın {misafir}, bizi tercih ettiğiniz için teşekkür ederiz. Sizi yeniden ağırlamaktan mutluluk duyarız. {firma} · {telefon}",
} satisfies Readonly<
  Record<string, JsonValue | readonly Season[] | readonly LodgingTaxRate[]>
>);

type SettingKey = keyof typeof SETTING_DEFAULTS;

/** What each kind of house starts with. */
const BUSINESS_PRESETS: Readonly<
  Record<BusinessType, Readonly<Partial<Record<SettingKey, JsonValue>>>>
> = Object.freeze({
  hotel: {},
  boutique: { "core.sellBy": "room", "pricing.boards": ["RO", "BB"] },
  guesthouse: { "core.sellBy": "room", "pricing.boards": ["RO", "BB"] },
});

export type { BusinessType, MessageText, Season, SettingKey };
export { BUSINESS_PRESETS, BUSINESS_TYPES, MESSAGE_TEXTS, SETTING_DEFAULTS };
