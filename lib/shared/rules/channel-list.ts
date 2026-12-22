import { suggestMapping } from "@handijitcom/data";
import type { WireCell } from "@handijitcom/data";
import { readCell } from "@handijitcom/engine-kit";
import type { FieldDef } from "@handijitcom/engine-kit";
import { foldTurkish } from "@handijitcom/tr";

/** What a sales channel's list says of a booking, by the column it is read from. */
const CHANNEL_FIELDS = Object.freeze([
  {
    key: "reference",
    label: "Rezervasyon no",
    required: true,
    aliases: [
      "rezervasyon numarası",
      "book number",
      "booking number",
      "reservation id",
      "reservation number",
      "confirmation code",
      "onay kodu",
      "voucher no",
    ],
  },
  {
    key: "name",
    label: "Misafir",
    required: true,
    aliases: [
      "misafir adı",
      "misafir adları",
      "guest name s",
      "guest name",
      "guest",
      "ad soyad",
      "rezervasyonu yapan",
      "booked by",
    ],
  },
  {
    key: "arrival",
    label: "Giriş",
    required: true,
    aliases: ["giriş tarihi", "check in", "checkin", "arrival", "start date"],
  },
  {
    key: "departure",
    label: "Çıkış",
    required: true,
    aliases: ["çıkış tarihi", "check out", "checkout", "departure", "end date"],
  },
  {
    key: "roomType",
    label: "Oda tipi",
    required: false,
    aliases: [
      "birim tipi",
      "unit type",
      "room type",
      "room",
      "oda",
      "listing",
      "kayıt",
    ],
  },
  {
    key: "rooms",
    label: "Oda sayısı",
    required: false,
    aliases: ["odalar", "rooms", "number of rooms"],
  },
  {
    key: "adults",
    label: "Yetişkin",
    required: false,
    aliases: [
      "yetişkin sayısı",
      "adults",
      "of adults",
      "kişi sayısı",
      "people",
    ],
  },
  {
    key: "children",
    label: "Çocuk",
    required: false,
    aliases: ["çocuk sayısı", "children", "of children"],
  },
  {
    key: "childAges",
    label: "Çocuk yaşları",
    required: false,
    aliases: ["çocukların yaşları", "children s age s", "child ages"],
  },
  {
    key: "price",
    label: "Tutar",
    required: false,
    aliases: [
      "fiyat",
      "price",
      "total",
      "booking amount",
      "toplam",
      "earnings",
    ],
  },
  {
    key: "currency",
    label: "Para birimi",
    required: false,
    aliases: ["currency", "döviz"],
  },
  {
    key: "status",
    label: "Durum",
    required: false,
    aliases: ["status", "rezervasyon durumu"],
  },
  {
    key: "phone",
    label: "Telefon",
    required: false,
    aliases: ["telefon numarası", "phone number", "phone", "contact"],
  },
  {
    key: "email",
    label: "E-posta",
    required: false,
    aliases: ["email", "e mail", "eposta"],
  },
  {
    key: "note",
    label: "Not",
    required: false,
    aliases: ["notlar", "remarks", "açıklama", "special requests"],
  },
] as const);

type ChannelField = (typeof CHANNEL_FIELDS)[number]["key"];

/** One room of a listed booking. */
type ListedRoom = {
  /** The room as the channel calls it; empty when the list does not say. */
  readonly name: string;
  readonly arrivalOn: string;
  readonly departureOn: string;
  readonly adults: number;
  readonly childAges: readonly number[];
  /** Null: the list has no price. */
  readonly total: number | null;
};
/** A booking of a channel's list, its rows put together. */
type ListedBooking = {
  readonly reference: string;
  readonly name: string;
  readonly phone: string;
  readonly email: string;
  readonly note: string;
  readonly rooms: readonly ListedRoom[];
  readonly isCancelled: boolean;
  /** Why it cannot be read; null: it can. */
  readonly problem: string | null;
};

/** The columns a list's headers name, by the field each is; a field without one is left out. */
const suggestColumns = (
  headers: readonly string[]
): Readonly<Partial<Record<ChannelField, number>>> =>
  Object.fromEntries(
    Object.entries(
      suggestMapping(
        headers,
        CHANNEL_FIELDS.map((field) => ({ ...field, type: "text" }))
      )
    ).filter(([, column]) => column !== null)
  );

type Cells = Readonly<Partial<Record<ChannelField, WireCell>>>;

const DAY_FIELD: FieldDef = { kind: "date", label: "Tarih" };
const PHONE_FIELD: FieldDef = { kind: "phone", label: "Telefon" };
const MAX_KURUS = 100_000_000_000;

const textOf = (cell: WireCell | undefined): string =>
  cell === null || cell === undefined ? "" : String(cell).trim();
/** A text, cut where the booking's own field ends. */
const shortText = (cell: WireCell | undefined, length: number): string =>
  textOf(cell).slice(0, length).trim();
const wholeOf = (cell: WireCell | undefined): number | null => {
  const found = /\d+/.exec(textOf(cell));
  return found === null ? null : Number(found[0]);
};
const dayIn = (cell: WireCell | undefined): string | null => {
  const read = readCell(DAY_FIELD, cell ?? null);
  return read.ok && typeof read.value === "string" ? read.value : null;
};

const LIRA = /₺|\b(?:try|tl)\b/gi;
/**
 * A list's price in kuruş: `1.234,56 TL`, `TRY 1234.56`, `₺1,234.56`, `4500`. The last mark with
 * one or two digits after it is the decimal one, whichever it is. Null: empty; undefined: not an
 * amount in lira.
 */
const kurusOf = (cell: WireCell | undefined): number | null | undefined => {
  if (typeof cell === "number")
    return cell >= 0 && cell * 100 <= MAX_KURUS
      ? Math.round(cell * 100)
      : undefined;
  const text = textOf(cell).replace(LIRA, "").replace(/\s/g, "");
  if (text === "") return textOf(cell) === "" ? null : undefined;
  if (!/^\d[\d.,]*$/.test(text)) return undefined;
  const parts = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(text) as unknown as [
    string,
    string,
    string | undefined,
  ];
  const kurus =
    Number(parts[1].replace(/[.,]/g, "")) * 100 +
    Number((parts[2] ?? "").padEnd(2, "0"));
  return kurus <= MAX_KURUS ? kurus : undefined;
};

const CANCELLED = /iptal|cancel/;
const NO_SHOW = /gelmedi|no.?show/;
/** Whether a state says so, in either language and any letter case. */
const says = (state: RegExp, cell: WireCell | undefined): boolean =>
  state.test(foldTurkish(textOf(cell)));

/** A number shared over so many, the first with what does not divide. */
const share = (total: number, count: number): readonly number[] => {
  const each = Math.floor(total / count);
  return Array.from({ length: count }, (_, index) =>
    index === 0 ? total - each * (count - 1) : each
  );
};

const MAX_ROOMS = 100;
const MAX_ADULTS = 20;

/** A row's rooms, or why it cannot be read. */
const roomsIn = (cells: Cells): readonly ListedRoom[] | string => {
  const arrivalOn = dayIn(cells.arrival);
  const departureOn = dayIn(cells.departure);
  if (arrivalOn === null) return "Giriş günü okunamadı.";
  if (departureOn === null) return "Çıkış günü okunamadı.";
  if (departureOn <= arrivalOn) return "Çıkış günü girişten sonra değil.";
  const total = kurusOf(cells.price);
  const isLira = textOf(cells.currency).replace(LIRA, "").trim() === "";
  if (total === undefined || (total !== null && !isLira))
    return "Tutar okunamadı; yalnız Türk lirası tutar alınır.";
  const count = Math.max(1, wholeOf(cells.rooms) ?? 1);
  if (count > MAX_ROOMS) return "Oda sayısı okunamadı.";
  const adults = share(Math.max(count, wholeOf(cells.adults) ?? 2), count);
  if (adults.some((each) => each > MAX_ADULTS))
    return "Yetişkin sayısı okunamadı.";
  const ages = (textOf(cells.childAges).match(/\d+/g) ?? [])
    .map(Number)
    .filter((age) => age <= 17);
  const named = textOf(cells.roomType);
  const names = named.split(",").map((name) => name.trim());
  const totals = total === null ? null : share(total, count);
  return adults.map((each, index) => ({
    // Several rooms in one cell: a name for each, or one name for them all.
    name: names.length === count ? (names[index] as string) : named,
    arrivalOn,
    departureOn,
    adults: each,
    childAges: ages.filter((_, at) => at % count === index).slice(0, 10),
    total: totals === null ? null : (totals[index] as number),
  }));
};

/** The rows of one reference as a booking. */
const bookingOf = (
  reference: string,
  rows: readonly Cells[]
): ListedBooking => {
  const isOff = ({ status }: Cells): boolean => says(CANCELLED, status);
  const live = rows.filter((row) => !isOff(row));
  const told = live.length === 0 ? rows : live;
  const [first] = told as readonly [Cells];
  const read = told.map(roomsIn);
  const wrong = read.find((one) => typeof one === "string");
  const name = shortText(first.name, 120);
  const phone = readCell(PHONE_FIELD, first.phone ?? null);
  const children = wholeOf(first.children) ?? 0;
  return {
    reference,
    name,
    phone: phone.ok && typeof phone.value === "string" ? phone.value : "",
    email: shortText(first.email, 200),
    note: [
      shortText(first.note, 900),
      children > 0 && textOf(first.childAges) === ""
        ? `${String(children)} çocuk (yaşı listede yok)`
        : "",
    ]
      .filter(Boolean)
      .join("\n"),
    rooms: read.flatMap((one) => (typeof one === "string" ? [] : one)),
    isCancelled: live.length === 0,
    problem:
      reference.length > 40
        ? "Rezervasyon no okunamadı."
        : name === ""
          ? "Misafirin adı yok."
          : told.some(({ status }) => says(NO_SHOW, status))
            ? "Kanalda “gelmedi” olarak işaretli; rezervasyonun sayfasından yazın."
            : (wrong ?? null),
  };
};

/**
 * A channel's list as its bookings, in the list's order: rows with one reference are the rooms of
 * one booking. A row without a reference is nobody's booking (a total under the list).
 */
const readChannelList = (
  rows: readonly (readonly WireCell[])[],
  mapping: Readonly<Partial<Record<ChannelField, number>>>
): readonly ListedBooking[] => {
  const groups = new Map<string, Cells[]>();
  for (const row of rows) {
    const cells = Object.fromEntries(
      Object.entries(mapping).map(([key, column]) => [key, row[column] ?? null])
    ) as Cells;
    const reference = textOf(cells.reference);
    if (reference === "") continue;
    const group = groups.get(reference);
    if (group === undefined) groups.set(reference, [cells]);
    else group.push(cells);
  }
  return [...groups].map(([reference, cells]) => bookingOf(reference, cells));
};

/** Days that follow one another as ranges: the first and the last of each. */
const dayRanges = (
  nights: readonly string[],
  next: (day: string) => string
): readonly { readonly from: string; readonly to: string }[] => {
  const ranges: { from: string; to: string }[] = [];
  for (const night of nights) {
    const last = ranges.at(-1);
    if (last !== undefined && next(last.to) === night) last.to = night;
    else ranges.push({ from: night, to: night });
  }
  return ranges;
};

/** What a row of a list is to the program. */
const CHANNEL_ROW_KINDS = Object.freeze([
  { value: "new", label: "Yeni" },
  { value: "changed", label: "Değişen" },
  { value: "cancelled", label: "İptal" },
  { value: "conflict", label: "Çakışan" },
  { value: "issue", label: "Alınamayan" },
  { value: "same", label: "Aynı" },
  { value: "past", label: "Atlanan" },
] as const);

type ChannelRowKind = (typeof CHANNEL_ROW_KINDS)[number]["value"];

export type { ChannelField, ChannelRowKind, ListedBooking, ListedRoom };
export {
  CHANNEL_FIELDS,
  CHANNEL_ROW_KINDS,
  dayRanges,
  readChannelList,
  suggestColumns,
};
