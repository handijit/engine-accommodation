import type { FieldIssue } from "@handijitcom/data";
import { LIMITS, ONE } from "@handijitcom/domain-pricing";
import type { RuleRow, RuleRowInput } from "@handijitcom/domain-pricing";

/** The price list's code: a house has one, general to every guest. */
const TARIFF_CODE = "oda";
/** The season of a night in none of the user's seasons. */
const NO_SEASON = "none";

/** What the price holds beside the bed (`accommodation_booking_room.board_code`). */
const BOARDS = Object.freeze([
  { value: "RO", label: "Yalnız oda" },
  { value: "BB", label: "Oda ve kahvaltı" },
  { value: "HB", label: "Yarım pansiyon" },
  { value: "FB", label: "Tam pansiyon" },
  { value: "AI", label: "Her şey dahil" },
] as const);

type BoardCode = (typeof BOARDS)[number]["value"];

/** What a price depends on (`createPricingService` `dimensions`). */
const PRICE_DIMENSIONS = Object.freeze([
  { key: "room_type", label: "Oda tipi", kind: "choice" },
  { key: "board", label: "Pansiyon tipi", kind: "choice", options: BOARDS },
  { key: "season", label: "Sezon", kind: "choice" },
  {
    key: "person",
    label: "Kişi",
    kind: "choice",
    options: [
      { value: "room", label: "Oda" },
      { value: "single", label: "Tek kişi" },
      { value: "extra", label: "Ek kişi" },
    ],
  },
  { key: "day_type", label: "Gün", kind: "choice" },
  {
    key: "nights",
    label: "Gece",
    kind: "measure",
    unit: "gece",
    whole: true,
  },
] as const);

/** One line of the price list: a type with its board in a season, a night's prices in kuruş. */
type TariffLine = {
  readonly roomTypeId: string;
  readonly board: BoardCode;
  /** A season's code, or null for the nights in no season. */
  readonly season: string | null;
  /** A night for the type's usual number of adults. */
  readonly price: number;
  /** The same on the weekend's nights; null: no difference. */
  readonly weekend: number | null;
  /** A night for one adult; null: the room's own price. */
  readonly single: number | null;
  /** Added for each adult over the usual number; null: not sold to more. */
  readonly extra: number | null;
  /** The shortest stay the line is for. */
  readonly minNights: number;
};

const seasonValue = (season: string | null): string => season ?? NO_SEASON;

/** The list's lines as the tariff's rows. The weekend's difference is one adult's too. */
const tariffRows = (
  lines: readonly TariffLine[],
  nameOf: (line: TariffLine) => string
): RuleRowInput[] =>
  lines.flatMap((line) => {
    const name = nameOf(line);
    const row = (
      person: "room" | "single" | "extra",
      dayType: "weekday" | "weekend" | null,
      label: string,
      amount: number
    ): RuleRowInput => ({
      role: "base",
      label: `${name}, ${label}`,
      when: {
        room_type: line.roomTypeId,
        board: line.board,
        season: seasonValue(line.season),
        person,
        ...(dayType === null ? {} : { day_type: dayType }),
      },
      tier:
        line.minNights === 1
          ? null
          : {
              dimension: "nights",
              above: (line.minNights - 1) * ONE,
              upTo: null,
              mode: "bracket",
            },
      calc: "fixed",
      amount,
    });
    const nights = (
      person: "room" | "single",
      label: string,
      amount: number
    ): RuleRowInput[] =>
      line.weekend === null
        ? [row(person, null, label, amount)]
        : [
            row(person, "weekday", label, amount),
            row(
              person,
              "weekend",
              `${label}, hafta sonu`,
              Math.max(0, amount + line.weekend - line.price)
            ),
          ];
    return [
      ...nights("room", "gece", line.price),
      ...(line.single === null
        ? []
        : nights("single", "tek kişi", line.single)),
      ...(line.extra === null
        ? []
        : [row("extra", null, "ek kişi", line.extra)]),
    ];
  });

/** The tariff's rows read back as the list's lines, in the order written. */
const tariffLines = (
  rows: readonly Pick<RuleRow, "when" | "tier" | "amount">[]
): TariffLine[] => {
  const lines = new Map<
    string,
    { -readonly [K in keyof TariffLine]: TariffLine[K] }
  >();
  for (const { when, tier, amount } of rows) {
    const only = (key: string): string => (when[key] as readonly [string])[0];
    const [roomTypeId, board, season] = [
      only("room_type"),
      only("board"),
      only("season"),
    ];
    const key = `${roomTypeId}~${board}~${season}`;
    const price = amount as number;
    const isWeekend = when["day_type"]?.[0] === "weekend";
    const line = lines.get(key);
    // The room's own weekday price is written first.
    if (line === undefined)
      lines.set(key, {
        roomTypeId,
        board: board as BoardCode,
        season: season === NO_SEASON ? null : season,
        price,
        weekend: null,
        single: null,
        extra: null,
        minNights: tier === null ? 1 : (tier.above as number) / ONE + 1,
      });
    else if (only("person") === "extra") line.extra = price;
    else if (only("person") === "single") {
      if (!isWeekend) line.single = price;
    } else line.weekend = price;
  }
  return [...lines.values()];
};

/** What keeps the list from being saved, on the line's field (`lines.2.season`). */
const tariffIssues = (lines: readonly TariffLine[]): FieldIssue[] => {
  const seen = new Set<string>();
  const twice = lines.flatMap((line, index): FieldIssue[] => {
    const key = `${line.roomTypeId}~${line.board}~${seasonValue(line.season)}`;
    const isTwice = seen.has(key);
    seen.add(key);
    return isTwice
      ? [
          {
            field: `lines.${index}.season`,
            message:
              "Bu oda tipi ve pansiyon tipinin bu sezonu iki kez yazılmış.",
          },
        ]
      : [];
  });
  const rows = tariffRows(lines, () => "").length;
  return rows > LIMITS.rowsPerRevision
    ? [
        ...twice,
        {
          field: "lines",
          message:
            "Fiyat listesi çok uzun; kullanmadığınız pansiyon tipi ya da sezon satırlarını silin.",
        },
      ]
    : twice;
};

/** A child's share by age: up to `to` (included), a percentage of an extra adult's price. */
type ChildRate = { readonly to: number; readonly percent: number };

/** What a child of an age pays; older than every range is an adult's price. */
const childPercent = (rates: readonly ChildRate[], age: number): number =>
  [...rates].sort((one, other) => one.to - other.to).find(({ to }) => age <= to)
    ?.percent ?? 100;

/** What a type holds, and who comes. */
type Capacity = {
  readonly baseAdults: number;
  readonly maxAdults: number;
  readonly maxChildren: number;
};
type Party = {
  readonly adults: number;
  readonly childAges: readonly number[];
};

/** Why a party does not fit a room, or null. */
const capacityIssue = (
  { maxAdults, maxChildren }: Capacity,
  { adults, childAges }: Party
): FieldIssue | null =>
  adults > maxAdults
    ? {
        field: "adults",
        message: `Bu oda tipi en çok ${maxAdults} yetişkin alır.`,
      }
    : childAges.length > maxChildren
      ? {
          field: "childAges",
          message:
            maxChildren === 0
              ? "Bu oda tipi çocuk almaz."
              : `Bu oda tipi en çok ${maxChildren} çocuk alır.`,
        }
      : null;

/** How many extra adult prices a party pays, a child's as a part of one, in hundredths. */
const extraShares = (
  { baseAdults }: Capacity,
  { adults, childAges }: Party,
  rates: readonly ChildRate[]
): { readonly adults: number; readonly children: readonly number[] } => ({
  adults: Math.max(0, adults - baseAdults),
  children: childAges.map((age) => childPercent(rates, age)),
});

export type { BoardCode, Capacity, ChildRate, Party, TariffLine };
export {
  BOARDS,
  capacityIssue,
  childPercent,
  extraShares,
  NO_SEASON,
  PRICE_DIMENSIONS,
  seasonValue,
  TARIFF_CODE,
  tariffIssues,
  tariffLines,
  tariffRows,
};
