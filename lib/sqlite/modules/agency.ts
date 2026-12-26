import { uniqueKey } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import { createSequences, createStore } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import {
  accommodationError,
  CONTRACT,
  GUEST,
  nightsOf,
} from "@handijitcom/engine-accommodation";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { countOn, EVER } from "../allotment";
import type { SoldRoom } from "../allotment";
import { needContract } from "../contracts";
import type { Contract } from "../contracts";
import { day, id, version } from "../input";
import { ACCOMMODATION_TABLE } from "../schema";
import { inText, searchIn } from "../search";
import type { Place } from "../search";
import type { AccommodationWorld } from "../world";
import { priceList } from "./pricing";

/** The most days the allotment is shown for at once. */
const MAX_USAGE_DAYS = 62;
/** The agency's card behind a contract `c`, and the contract as people say it. */
const AGENCY_NAME = `JOIN party_account ca ON ca.id = c.account_id JOIN party_contact cc ON cc.id = ca.contact_id`;
const contractTitle = (alias: string): string =>
  `cc.name || ' · ' || ${alias}.name`;
/** A contract is found by its own number and name, and by its agency's card. */
const CONTRACT_SEARCH: readonly Place[] = [
  inText("t.search"),
  (
    has
  ) => `t.account_id IN (SELECT sa.id FROM party_account sa JOIN party_contact sc ON sc.id = sa.contact_id
    WHERE ${has("sc.search")})`,
];
const stateSql = (today: string): string =>
  `(CASE WHEN t.status = 'active' AND t.ends_on < '${today}' THEN 'expired' ELSE t.status END)`;

/** Whether a booking was ever made by a contract. */
const isSold = (
  { data }: Pick<AccommodationWorld, "data">,
  contract: string
): boolean =>
  data.db
    .prepare(
      "SELECT 1 FROM accommodation_booking WHERE contract_id = ? AND deleted_at IS NULL LIMIT 1"
    )
    .get(contract) !== undefined;

const contractRecord = (world: AccommodationWorld): RecordService => {
  const { clock, data } = world;
  const allotments = createStore(data, ACCOMMODATION_TABLE.allotment);
  const sequences = createSequences(data);
  const text = searchIn(CONTRACT_SEARCH);
  const service = tableRecord(data, {
    table: ACCOMMODATION_TABLE.agency_contract,
    joins: `JOIN party_account ca ON ca.id = t.account_id JOIN party_contact cc ON cc.id = ca.contact_id`,
    select:
      () => `t.code AS code, t.account_id AS account, t.name AS name, t.starts_on AS starts_on,
      t.ends_on AS ends_on, t.rate_mode AS rate_mode, NULLIF(t.commission_pct, 0) AS commission_pct,
      t.release_days AS release_days, cc.name AS agency, ${contractTitle("t")} AS title,
      ${stateSql(clock.today())} AS state`,
    name: "t.starts_on",
    sorts: { starts_on: "t.starts_on" },
    filters: {
      state: (value) => ({
        sql: `${stateSql(clock.today())} IN (${(value as string[]).map(() => "?").join(",")})`,
        params: value as string[],
      }),
      account: "t.account_id",
      ...text.filter,
    },
    write: ({ value, previous }) => {
      const account = value("account") as string;
      const card = world.record(GUEST.id).get(account);
      if (card?.["kind"] !== "agency")
        throw accommodationError(
          "INVALID",
          "Kontrat bir acentayla yapılır; türü acenta olan kartı seçin.",
          "account"
        );
      if (
        previous !== null &&
        previous["account"] !== account &&
        isSold(world, previous.id as string)
      )
        throw accommodationError(
          "CONFLICT",
          "Bu kontratla rezervasyon yapılmış; acentası değişmez.",
          "account"
        );
      const isCommission = value("rate_mode") === "commission";
      const code =
        previous === null
          ? sequences.next("accommodation.contract", {
              prefix: "KT-",
              width: 6,
            }).text
          : (previous["code"] as string);
      return {
        code,
        code_key: uniqueKey(code),
        account_id: account,
        name: value("name"),
        starts_on: value("starts_on"),
        ends_on: value("ends_on"),
        rate_mode: value("rate_mode"),
        commission_pct: isCommission ? value("commission_pct") : 0,
        release_days: value("release_days"),
        ...(previous === null ? { status: "draft" } : {}),
      };
    },
    canRemove: (row) => {
      if (isSold(world, row.id))
        throw accommodationError(
          "CONFLICT",
          "Rezervasyonu olan kontrat silinmez; sonlandırın."
        );
    },
    removed: (row) => {
      // What was kept for it on the nights behind stays: a past month reads as it did.
      for (const night of allotments.list({
        where: "contract_id = ? AND day >= ?",
        params: [row.id, clock.today()],
      }))
        allotments.remove(night["id"] as string, night["version"] as number);
    },
  });
  return { ...service, list: text.list(service.list) };
};

const percent = z.number().int().min(0).max(100);
const childRates = z
  .array(z.object({ to: z.number().int().min(0).max(17), percent }))
  .max(10)
  .superRefine((rates, context) => {
    rates.forEach(({ to }, index) => {
      if (rates.findIndex((one) => one.to === to) !== index)
        context.addIssue({
          code: "custom",
          path: [index, "to"],
          message: "Bu yaş iki kez yazılmış.",
        });
    });
  });
const earlyBooking = z
  .array(
    z.object({
      until: day,
      percent: percent.min(1, "İndirim oranını yazın.").max(90),
    })
  )
  .max(10)
  .superRefine((tiers, context) => {
    tiers.forEach(({ until }, index) => {
      if (tiers.findIndex((one) => one.until === until) !== index)
        context.addIssue({
          code: "custom",
          path: [index, "until"],
          message: "Bu gün iki kez yazılmış.",
        });
    });
  });

/** `agency`: what was agreed with each agency, and the rooms kept for it. */
const agencyModule = (world: AccommodationWorld): OperationTable => {
  const { bridge, clock, data, operations } = world;
  const contracts = createStore(data, ACCOMMODATION_TABLE.agency_contract);
  const allotments = createStore(data, ACCOMMODATION_TABLE.allotment);
  const turn = (
    contract: string,
    status: Contract["status"],
    refusal: string
  ): void => {
    const row = needContract(world, contract);
    if (row.status === status)
      throw accommodationError("WRONG_STATUS", refusal);
    contracts.update(contract, row.version, { status });
  };
  const roomsOf = data.db.prepare(
    `SELECT COUNT(*) AS count FROM accommodation_room WHERE room_type_id = ? AND deleted_at IS NULL`
  );

  return {
    ...bridge(CONTRACT, contractRecord(world)),
    ...operationTable(operations, "agency", {
      "agency.contract.detail": operation({
        input: z.object({ contract: id }),
        run: ({ contract }) => {
          const { childRates: children, early } = needContract(world, contract);
          const { current, draft } = priceList(world, contract);
          return {
            contract: world.record(CONTRACT.id).get(contract),
            childRates: children,
            earlyBooking: early,
            /** The list in force today or from a later day; a draft is not one yet. */
            hasPrices: hasPrices(world, contract),
            isPriceDraft: draft !== null,
            pricesFrom: current?.effectiveFrom ?? null,
          };
        },
      }),
      "agency.contract.terms": operation({
        input: z.object({
          contract: id,
          version,
          childRates,
          earlyBooking,
        }),
        undo: "Kontrat kuralları değişti",
        run: ({
          childRates: children,
          contract,
          earlyBooking: early,
          ...seen
        }) => {
          needContract(world, contract);
          contracts.update(contract, seen.version, {
            child_ages_json: JSON.stringify(children),
            early_booking_json: JSON.stringify(early),
          });
        },
      }),
      "agency.contract.activate": operation({
        input: z.object({ contract: id }),
        undo: "Kontrat yürürlüğe kondu",
        run: ({ contract }) => {
          if (!hasPrices(world, contract))
            throw accommodationError(
              "WRONG_STATUS",
              "Önce kontratın fiyatlarını yazıp yürürlüğe koyun.",
              undefined,
              { reason: "noPrices" }
            );
          turn(contract, "active", "Kontrat zaten yürürlükte.");
        },
      }),
      "agency.contract.end": operation({
        input: z.object({ contract: id }),
        undo: "Kontrat sonlandırıldı",
        run: ({ contract }) => {
          turn(contract, "ended", "Kontrat zaten sonlandırılmış.");
        },
      }),
      "agency.allotment.setRange": operation({
        input: z.object({
          contract: id,
          roomType: id,
          from: day,
          /** The last night it is for. */
          to: day,
          /** Null: no number; the nights are sold freely. */
          rooms: z.number().int().min(0).max(9_999).nullable(),
        }),
        undo: "Kontenjan yazıldı",
        run: ({ contract, from, rooms, roomType, to }) => {
          const { endsOn, startsOn } = needContract(world, contract);
          if (to < from)
            throw accommodationError(
              "INVALID",
              "Son gece ilk geceden önce olamaz.",
              "to"
            );
          for (const [on, field] of [
            [from, "from"],
            [to, "to"],
          ] as const)
            if (on < startsOn || on > endsOn)
              throw accommodationError(
                "INVALID",
                "Kontratın günleri dışında.",
                field
              );
          const today = clock.today();
          if (to < today)
            throw accommodationError(
              "WRONG_STATUS",
              "Geçmiş gecelerin kontenjanı değişmez.",
              "to"
            );
          // Of a range that began before today, only the nights ahead are written.
          const first = from < today ? today : from;
          const { count } = roomsOf.get(roomType) as { count: number };
          if (rooms !== null && rooms > count)
            throw accommodationError(
              "INVALID",
              count === 0
                ? "Bu tipten oda yok."
                : `Bu tipten ${String(count)} oda var.`,
              "rooms"
            );
          const known = new Map(
            allotments
              .list({
                where:
                  "contract_id = ? AND room_type_id = ? AND day BETWEEN ? AND ?",
                params: [contract, roomType, first, to],
              })
              .map((row) => [row["day"] as string, row])
          );
          let changed = 0;
          for (const on of nightsOf({
            arrivalOn: first,
            departureOn: addDays(to, 1),
          })) {
            const row = known.get(on);
            if ((row?.["rooms"] ?? null) === rooms) continue;
            changed += 1;
            if (row === undefined)
              allotments.insert({
                contract_id: contract,
                room_type_id: roomType,
                day: on,
                rooms,
              });
            else if (rooms === null)
              allotments.remove(row["id"] as string, row["version"] as number);
            else
              allotments.update(row["id"] as string, row["version"] as number, {
                rooms,
              });
          }
          return { nights: changed };
        },
      }),
      "agency.allotment.usage": operation({
        input: z.object({
          contract: id,
          from: day,
          days: z.number().int().min(1).max(MAX_USAGE_DAYS),
        }),
        run: ({ contract, days, from }) => {
          const { endsOn, releaseDays, startsOn } = needContract(
            world,
            contract
          );
          const end = addDays(from, days);
          const given = allotments.list({
            where: "contract_id = ? AND day >= ? AND day < ?",
            params: [contract, from, end],
          });
          const sold = data.db
            .prepare(EVER)
            .all(end, from, contract) as SoldRoom[];
          const types = (
            data.db
              .prepare(
                `SELECT y.id AS id, y.name AS name, y.active AS active,
                   (SELECT COUNT(*) FROM accommodation_room m WHERE m.room_type_id = y.id AND m.deleted_at IS NULL) AS rooms
                 FROM accommodation_room_type y WHERE y.deleted_at IS NULL ORDER BY y.name`
              )
              .all() as Row[]
          ).filter(
            (type) =>
              (type["active"] === 1 && (type["rooms"] as number) > 0) ||
              sold.some(({ typeId }) => typeId === type["id"]) ||
              given.some((row) => row["room_type_id"] === type["id"])
          );
          const numbers = new Map(
            given.map((row) => [
              `${row["room_type_id"] as string}~${row["day"] as string}`,
              row["rooms"] as number,
            ])
          );
          return {
            types: types.map(({ id: type, name, rooms }) => ({
              id: type as string,
              name: name as string,
              rooms: rooms as number,
            })),
            nights: nightsOf({ arrivalOn: from, departureOn: end })
              .filter((on) => on >= startsOn && on <= endsOn)
              .map((on) => ({
                on,
                /** Its numbers do not change any more. */
                isOver: on < clock.today(),
                /** What was not sold went back to the house on this day. */
                isReleased: on <= addDays(clock.today(), releaseDays),
                cells: types.map(({ id: type }) => ({
                  roomType: type as string,
                  /** Null: sold freely. */
                  rooms: numbers.get(`${type as string}~${on}`) ?? null,
                  sold: countOn(sold, {
                    contractId: contract,
                    on,
                    typeId: type as string,
                  }),
                })),
              })),
          };
        },
      }),
    }),
  };
};

/** Whether a contract has a list that is, or will be, in force. */
const hasPrices = (
  world: Pick<AccommodationWorld, "services">,
  contract: string
): boolean => {
  const { tariffId } = priceList(world, contract);
  return (
    tariffId !== null &&
    world.services.pricing
      .revisions(tariffId as never)
      .some(({ status }) => status === "published")
  );
};

export { AGENCY_NAME, agencyModule, contractTitle };
