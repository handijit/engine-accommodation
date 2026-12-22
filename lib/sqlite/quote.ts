import { isNoPrice, seasonOn } from "@handijitcom/domain-pricing";
import type { RuleRow } from "@handijitcom/domain-pricing";
import {
  accommodationError,
  BOARDS,
  capacityIssue,
  extraShares,
  NO_SEASON,
  nightsOf,
  ROOM_TYPE,
  seasonValue,
  TARIFF_CODE,
  tariffLines,
  weekdayOf,
} from "@handijitcom/engine-accommodation";
import type {
  BoardCode,
  Capacity,
  ChildRate,
  Party,
  Season,
  StayDays,
} from "@handijitcom/engine-accommodation";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import { ONE } from "@handijitcom/domain-pricing";

import type { AccommodationWorld } from "./world";

/** What a room's price is asked with. */
type QuoteRequest = StayDays &
  Party & { readonly roomType: string; readonly board: BoardCode };

/** One night of the price, in kuruş. */
type QuoteNight = {
  readonly on: string;
  /** The season's name; null in none. */
  readonly season: string | null;
  readonly isWeekend: boolean;
  /** The room for its usual adults, or for one. */
  readonly room: number;
  /** What the extra adults and the children add. */
  readonly persons: number;
  readonly amount: number;
};
type Quote = {
  readonly nights: readonly QuoteNight[];
  readonly total: number;
};

const capacityOf = (type: RecordServiceRow): Capacity => ({
  baseAdults: type["base_adults"] as number,
  maxAdults: type["max_adults"] as number,
  maxChildren: type["max_children"] as number,
});

/** A room type, the hidden one of a room sold by its name too. */
const typeOf = (
  world: Pick<AccommodationWorld, "record">,
  roomType: string
): RecordServiceRow => {
  const row = world.record(ROOM_TYPE.id).get(roomType);
  if (row === null)
    throw accommodationError("NOT_FOUND", "Oda tipi bulunamadı.", "roomType");
  return row;
};

const boardLabel = (board: string): string =>
  (BOARDS.find(({ value }) => value === board) as { label: string }).label;

/**
 * What a room costs (engine document section 5.2, `pricing.quote`): each night by its own season
 * and kind of day, one adult at the single price, each adult over the usual number at the extra
 * person's, each child at the share of its age.
 */
const quoteStay = (
  world: AccommodationWorld,
  { roomType, board, adults, childAges, ...stay }: QuoteRequest
): Quote => {
  const { services, setting } = world;
  const type = typeOf(world, roomType);
  const capacity = capacityOf(type);
  const issue = capacityIssue(capacity, { adults, childAges });
  if (issue !== null)
    throw accommodationError("INVALID", issue.message, issue.field);
  const seasons = setting<readonly Season[]>("pricing.seasons");
  const ranges = seasons.map(({ code, from, to }) => ({
    season: code,
    from,
    to,
  }));
  const nameOf = new Map(seasons.map(({ code, name }) => [code, name]));
  const weekend = setting<readonly number[]>("pricing.weekendNights");
  const nights = nightsOf(stay);

  const rowsOn = new Map<string, readonly RuleRow[]>();
  /** The lines of the type and its board in the list of a night. */
  const rowsFor = (on: string): readonly RuleRow[] => {
    const revision = services.pricing.resolve({
      code: TARIFF_CODE,
      on,
    })?.revision;
    if (revision === undefined) return [];
    const kept =
      rowsOn.get(revision.id) ??
      revision.rows.filter(
        ({ when }) =>
          when["room_type"]?.[0] === roomType && when["board"]?.[0] === board
      );
    rowsOn.set(revision.id, kept);
    return kept;
  };
  const asked = nights.map((on) => {
    const season = seasonOn(ranges, on);
    const rows = rowsFor(on);
    const isPriced = rows.some(({ when }) => when["season"]?.[0] === season);
    const value = seasonValue(isPriced ? season : null);
    const own = rows.filter(({ when }) => when["season"]?.[0] === value);
    return {
      on,
      season: value,
      isWeekend: weekend.includes(weekdayOf(on)),
      hasSingle: own.some(({ when }) => when["person"]?.[0] === "single"),
      minNights: tariffLines(own)[0]?.minNights ?? 1,
    };
  });
  const tooShort = asked.find(({ minNights }) => minNights > nights.length);
  if (tooShort !== undefined)
    throw accommodationError(
      "INVALID",
      `${nameOf.get(tooShort.season) ?? "Bu tarihler"} için en az ${String(tooShort.minNights)} gece satılıyor.`,
      "departureOn",
      { reason: "minNights", minNights: tooShort.minNights }
    );

  const priced = (
    personOf: (night: (typeof asked)[number]) => string,
    missing: string,
    field: string
  ): number[] => {
    try {
      return services.pricing
        .quoteDays({
          code: TARIFF_CODE,
          days: asked.map((night) => ({
            on: night.on,
            values: {
              room_type: roomType,
              board,
              season: night.season,
              person: personOf(night),
              day_type: night.isWeekend ? "weekend" : "weekday",
              nights: nights.length * ONE,
            },
          })),
        })
        .days.map(({ amount }) => amount);
    } catch (error) {
      if (!isNoPrice(error)) throw error;
      throw accommodationError("INVALID", missing, field, {
        reason: "missingNights",
        missingNights: (
          error.details["missing"] as readonly { readonly on: string }[]
        ).map(({ on }) => on),
      });
    }
  };
  const name = `${type["name"] as string}, ${boardLabel(board)}`;
  const room = priced(
    ({ hasSingle }) => (adults === 1 && hasSingle ? "single" : "room"),
    `${name}: bu tarihlerin fiyatı yok; Fiyatlar'dan yazın ya da anlaşılan tutarı girin.`,
    "roomType"
  );
  const shares = extraShares(
    capacity,
    { adults, childAges },
    setting<readonly ChildRate[]>("pricing.childRates")
  );
  const percent =
    shares.adults * 100 +
    shares.children.reduce((sum, share) => sum + share, 0);
  const extra =
    percent === 0
      ? nights.map(() => 0)
      : priced(
          () => "extra",
          `${name}: ek kişi fiyatı yazılmamış; Fiyatlar'dan yazın ya da anlaşılan tutarı girin.`,
          "adults"
        );
  const breakdown = asked.map((night, index): QuoteNight => {
    const own = room[index] as number;
    const each = extra[index] as number;
    // Each person's part is rounded on its own, as it is told to them.
    const persons =
      shares.adults * each +
      shares.children.reduce(
        (sum, share) => sum + Math.round((each * share) / 100),
        0
      );
    return {
      on: night.on,
      season:
        night.season === NO_SEASON
          ? null
          : (nameOf.get(night.season) as string),
      isWeekend: night.isWeekend,
      room: own,
      persons,
      amount: own + persons,
    };
  });
  return {
    nights: breakdown,
    total: breakdown.reduce((sum, { amount }) => sum + amount, 0),
  };
};

export type { Quote, QuoteNight, QuoteRequest };
export { boardLabel, quoteStay, typeOf };
