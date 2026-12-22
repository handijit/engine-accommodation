import { addDays } from "@handijitcom/date";
import type { Revision, RevisionId } from "@handijitcom/domain-pricing";
import { productRecord } from "@handijitcom/domain-product/sqlite";
import {
  accommodationError,
  BOARDS,
  EXTRA,
  nightsOf,
  PER_NIGHT,
  PER_PERSON,
  PRICE,
  READY_EXTRAS,
  ROOM_TYPE,
  seasonValue,
  TARIFF_CODE,
  tariffIssues,
  tariffLines,
  tariffRows,
  withLodgingTax,
} from "@handijitcom/engine-accommodation";
import type {
  BoardCode,
  LodgingTaxRate,
  Season,
  TariffLine,
} from "@handijitcom/engine-accommodation";
import { EngineError } from "@handijitcom/engine-kit";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { compareTr, foldTurkish } from "@handijitcom/tr";
import { z } from "zod";

import { spread } from "../bookings";
import { needContract } from "../contracts";
import {
  amount,
  board,
  day,
  id,
  isStay,
  kurus,
  nothing,
  party,
  stayDays,
} from "../input";
import { boardLabel, quoteStay } from "../quote";
import type { AccommodationWorld } from "../world";

/** What an extra is charged by, as its product card's marks. */
const PER_FLAGS: Readonly<Record<string, readonly string[]>> = {
  piece: [],
  night: [PER_NIGHT],
  person: [PER_PERSON],
  person_night: [PER_NIGHT, PER_PERSON],
};

const extraRecord = ({
  data,
  services: { products },
}: AccommodationWorld): RecordService =>
  productRecord(data, products, {
    kinds: ["service"],
    codePrefix: "EK-",
    priceIncludesVat: true,
    extra: {
      read: (card) => ({
        per:
          [
            ...(card.flags.includes(PER_PERSON) ? ["person"] : []),
            ...(card.flags.includes(PER_NIGHT) ? ["night"] : []),
          ].join("_") || "piece",
      }),
      input: (draft, { value }) => ({
        ...draft,
        flags: PER_FLAGS[value("per") as string] as string[],
      }),
    },
  }) as unknown as RecordService;

/** The list of a contract, or the house's own: its code and its name in the package. */
const listOf = (
  world: Pick<AccommodationWorld, "data">,
  contract: string | null
): { readonly code: string; readonly name: string } =>
  contract === null
    ? { code: TARIFF_CODE, name: "Oda fiyatları" }
    : { code: contract, name: needContract(world, contract).name };

/** The price list as it is now: the draft being written, else the one in force. */
type PriceList = {
  readonly tariffId: string | null;
  readonly current: Revision | null;
  readonly draft: Revision | null;
  readonly lines: readonly TariffLine[];
};

const priceList = (
  { services: { pricing } }: Pick<AccommodationWorld, "services">,
  contract: string | null = null
): PriceList => {
  const [tariff] = pricing.listTariffs({ code: contract ?? TARIFF_CODE }).rows;
  if (tariff === undefined)
    return { tariffId: null, current: null, draft: null, lines: [] };
  const read = (one: { readonly id: RevisionId } | null): Revision | null =>
    one === null ? null : pricing.getRevision(one.id);
  const current = read(tariff.current);
  const draft = read(tariff.draft);
  return {
    tariffId: tariff.id,
    current,
    draft,
    lines: tariffLines((draft ?? current)?.rows ?? []),
  };
};

/** The day a new list starts: today, or the day after one that starts today or later. */
const nextStart = (today: string, current: Revision | null): string =>
  current === null || current.effectiveFrom < today
    ? today
    : addDays(current.effectiveFrom, 1);

/** Writes the whole price list into the draft, opened when there is none. */
const saveDraft = (
  world: AccommodationWorld,
  lines: readonly TariffLine[],
  effectiveFrom?: string,
  contract: string | null = null
): Revision => {
  const {
    clock,
    data,
    services: { pricing },
    setting,
  } = world;
  const issues = tariffIssues(lines);
  if (issues.length > 0)
    throw new EngineError("Fiyat listesini düzeltin.", "INVALID", {
      fields: issues,
    });
  const { tariffId, draft, current } = priceList(world, contract);
  const types = new Map(
    (
      data.db.prepare("SELECT id, name FROM accommodation_room_type").all() as {
        id: string;
        name: string;
      }[]
    ).map((type) => [type.id, type.name])
  );
  const seasons = new Map(
    setting<readonly Season[]>("pricing.seasons").map(({ code, name }) => [
      code,
      name,
    ])
  );
  return pricing.saveRevision({
    id: draft?.id ?? null,
    ...(draft === null ? {} : { version: draft.version }),
    tariffId:
      (tariffId as Revision["tariffId"] | null) ??
      pricing.saveTariff({
        id: null,
        ...listOf(world, contract),
        scope: { kind: "general" },
        pricesIncludeVat: true,
      }).id,
    // A second list cannot start on the day the first did.
    effectiveFrom:
      effectiveFrom ??
      draft?.effectiveFrom ??
      nextStart(clock.today(), current),
    dimensions: [
      "room_type",
      "board",
      "season",
      "person",
      "day_type",
      "nights",
    ].map((key) => ({ key })),
    rows: tariffRows(lines, ({ roomTypeId, board: own, season }) =>
      [
        types.get(roomTypeId) as string,
        boardLabel(own),
        ...(season === null ? [] : [seasons.get(season) ?? season]),
      ].join(", ")
    ),
  });
};

/** The price list's lines as records, for its Excel file (`PRICE`). */
const priceRecord = (world: AccommodationWorld): RecordService => {
  const seasonsOf = (): readonly Season[] => world.setting("pricing.seasons");
  const rowOf = (line: TariffLine): RecordServiceRow => {
    const type = world.record(ROOM_TYPE.id).get(line.roomTypeId)?.["name"];
    const season =
      seasonsOf().find(({ code }) => code === line.season)?.name ?? line.season;
    return {
      id: `${line.roomTypeId}~${line.board}~${seasonValue(line.season)}`,
      version: 1,
      created_at: "",
      updated_at: "",
      deleted_at: null,
      label: [
        type,
        boardLabel(line.board),
        ...(season === null ? [] : [season]),
      ].join(" · "),
      room_type: line.roomTypeId,
      board: line.board,
      season,
      price: line.price,
      weekend: line.weekend,
      single: line.single,
      extra: line.extra,
      min_nights: line.minNights,
    };
  };
  const rows = (): RecordServiceRow[] => priceList(world).lines.map(rowOf);
  const seasonCode = (name: string | null): string | null => {
    if (name === null || name === "") return null;
    const season = seasonsOf().find(
      (one) => foldTurkish(one.name) === foldTurkish(name)
    );
    if (season === undefined)
      throw accommodationError(
        "INVALID",
        `“${name}” adında bir sezon yok; önce Fiyatlar › Kurallar'da sezonu yazın.`,
        "season"
      );
    return season.code;
  };
  const without = (rowId: string): TariffLine[] =>
    priceList(world).lines.filter((line) => rowOf(line).id !== rowId);
  return {
    list: ({ search, offset, limit }) => {
      const words = foldTurkish(search).split(" ");
      const found = rows()
        .filter((row) =>
          words.every((word) =>
            foldTurkish(row["label"] as string).includes(word)
          )
        )
        .sort((one, other) =>
          compareTr(one["label"] as string, other["label"] as string)
        );
      return { rows: found.slice(offset, offset + limit), total: found.length };
    },
    get: (rowId) => rows().find((row) => row.id === rowId) ?? null,
    save: ({ id: rowId, values }, previous) => {
      const value = <T>(field: string): T =>
        ((Object.hasOwn(values, field) ? values[field] : previous?.[field]) ??
          null) as T;
      const line: TariffLine = {
        roomTypeId: value("room_type"),
        board: value("board"),
        season: seasonCode(value("season")),
        price: value("price"),
        weekend: value("weekend"),
        single: value("single"),
        extra: value("extra"),
        minNights: value("min_nights"),
      };
      const saved = rowOf(line).id;
      // A line of the same type, board and season is the one a price file brings again.
      saveDraft(world, [...without(rowId ?? saved), line]);
      return saved;
    },
    // Taken back, a line is what the list in force says again, or gone; a draft that says
    // nothing else than the list in force is no draft.
    remove: ({ id: rowId }) => {
      const { current, draft } = priceList(world);
      const inForce = tariffLines(current?.rows ?? []);
      const kept = inForce.filter((line) => rowOf(line).id === rowId);
      const left = [...without(rowId), ...(draft === null ? [] : kept)];
      const isSame =
        left.length === inForce.length &&
        left.every((line) =>
          inForce.some((one) => JSON.stringify(one) === JSON.stringify(line))
        );
      if (draft !== null && (left.length === 0 || isSame))
        world.services.pricing.removeRevision(draft.id, draft.version);
      else saveDraft(world, left);
    },
  };
};

const line = z.object({
  roomTypeId: id,
  board,
  season: z.string().nullable(),
  price: kurus,
  weekend: kurus.nullable(),
  single: kurus.nullable(),
  extra: kurus.nullable(),
  minNights: z.number().int().min(1).max(60),
});
const revision = z.object({ revision: id, version: z.number().int() });
const change = (message: string) =>
  z
    .number()
    .int()
    .refine((value) => value !== 0, message);
/** Whose list it is: a contract's, or the house's own. */
const ofContract = { contract: id.nullable().default(null) };
const raise = z.object({
  ...ofContract,
  change: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("percent"), percent: change("Oranı yazın.") }),
    z.object({ kind: z.literal("amount"), amount: change("Tutarı yazın.") }),
  ]),
  /** The new prices are a multiple of this, in kuruş. */
  step: z.number().int().min(1).max(100_000).default(100),
  roomTypes: z.array(id).default([]),
  seasons: z.array(z.string()).default([]),
  effectiveFrom: day,
});

/** `pricing`: the extras, the price list and what a stay costs. */
const pricingModule = (world: AccommodationWorld): OperationTable => {
  const { bridge, operations, services, setting } = world;
  const { pricing } = services;

  /** A raise as the package takes it: over the draft being written, else over the list in force. */
  const raiseOf = ({
    change: by,
    step,
    roomTypes,
    seasons,
    effectiveFrom,
    contract,
  }: z.infer<typeof raise>): Parameters<typeof pricing.raise>[0] => {
    const { tariffId, draft } = priceList(world, contract);
    if (tariffId === null)
      throw accommodationError("NOT_FOUND", "Önce fiyatları yazın.");
    const when = {
      ...(roomTypes.length === 0 ? {} : { room_type: roomTypes }),
      ...(seasons.length === 0 ? {} : { season: seasons }),
    };
    return {
      tariffId: tariffId as Revision["tariffId"],
      ...(draft === null
        ? {}
        : { revisionId: draft.id, version: draft.version }),
      effectiveFrom,
      change: by,
      rounding: { step },
      ...(Object.keys(when).length === 0 ? {} : { select: { when } }),
    };
  };
  const shown = (one: Revision | null) =>
    one === null
      ? null
      : {
          id: one.id,
          version: one.version,
          no: one.revisionNo,
          effectiveFrom: one.effectiveFrom,
          lines: tariffLines(one.rows),
        };

  return {
    ...bridge(EXTRA, extraRecord(world)),
    ...bridge(PRICE, priceRecord(world)),
    ...operationTable(operations, "pricing", {
      "pricing.tariff.read": operation({
        input: z.object(ofContract).default({ contract: null }),
        run: ({ contract }) => {
          const { tariffId, current, draft } = priceList(world, contract);
          return {
            current: shown(current),
            draft: shown(draft),
            seasons: setting<readonly Season[]>("pricing.seasons"),
            boards: BOARDS.filter(({ value }) =>
              setting<readonly BoardCode[]>("pricing.boards").includes(value)
            ),
            history:
              tariffId === null
                ? []
                : pricing
                    .revisions(tariffId as Revision["tariffId"])
                    .filter((one) => one.status === "published")
                    .map((one) => ({
                      ...(shown(pricing.getRevision(one.id)) as object),
                      publishedAt: one.publishedAt,
                    })),
          };
        },
      }),
      "pricing.tariff.save": operation({
        input: z.object({
          ...ofContract,
          effectiveFrom: day,
          version: z.number().int().nullable().default(null),
          lines: z
            .array(line)
            .min(1, "En az bir fiyat satırı yazın.")
            .max(1_000),
        }),
        undo: "Fiyat taslağı kaydedildi",
        run: ({ contract, effectiveFrom, version, lines }) => {
          const { draft } = priceList(world, contract);
          if ((draft?.version ?? null) !== version)
            throw accommodationError(
              "CONFLICT",
              "Fiyat taslağı bu arada değişti; sayfayı yenileyip yeniden deneyin."
            );
          return shown(saveDraft(world, lines, effectiveFrom, contract));
        },
      }),
      "pricing.tariff.publish": operation({
        input: revision,
        write: true,
        run: (input) =>
          shown(
            pricing.publishRevision(input.revision as RevisionId, input.version)
          ),
      }),
      "pricing.tariff.discard": operation({
        input: revision,
        undo: "Fiyat taslağı silindi",
        run: (input) => {
          pricing.removeRevision(input.revision as RevisionId, input.version);
        },
      }),
      "pricing.tariff.raisePreview": operation({
        input: raise,
        run: (input) => {
          const { raised, skipped } = pricing.previewRaise(raiseOf(input));
          return { raised, skipped };
        },
      }),
      "pricing.tariff.bulkRaise": operation({
        input: raise,
        undo: "Fiyatlar toplu değişti",
        run: (input) => shown(pricing.raise(raiseOf(input)).revision),
      }),
      "pricing.quote": operation({
        input: z
          .object({
            ...stayDays,
            ...party,
            roomType: id,
            board,
            ...ofContract,
            /** What was agreed instead of the list's price. */
            total: amount.nullable().default(null),
          })
          .superRefine(isStay),
        run: ({ total, ...input }) => {
          const quote =
            total === null
              ? quoteStay(world, input)
              : { nights: spread(nightsOf(input), total), total, early: 0 };
          return {
            ...quote,
            /** Added to the price on the account, as its own line. */
            lodgingTax: withLodgingTax(
              quote.nights,
              setting<readonly LodgingTaxRate[]>("folio.lodgingTax")
            ).tax,
          };
        },
      }),
      "pricing.setup": operation({
        input: nothing,
        undo: "Hazır ek hizmetler eklendi",
        run: () => {
          const service = world.record(EXTRA.id);
          const { total } = service.list({
            search: "",
            filters: {},
            sort: { field: "name", direction: "asc" },
            offset: 0,
            limit: 1,
          });
          if (total > 0) return { extras: 0 };
          for (const ready of READY_EXTRAS)
            service.save(
              {
                id: null,
                version: null,
                values: {
                  sale_price: 0,
                  vat_rate: 2_000,
                  // Out of use until the user writes its price.
                  active: false,
                  ...ready,
                },
              },
              null
            );
          return { extras: READY_EXTRAS.length };
        },
      }),
    }),
  };
};

export { priceList, pricingModule };
