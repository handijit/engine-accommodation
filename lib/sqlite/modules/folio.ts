import { addDays } from "@handijitcom/date";
import {
  accommodationError,
  EXTRA,
  FOLIO_RECORD,
  GUEST,
  omit,
} from "@handijitcom/engine-accommodation";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { FOLIO } from "../folios";
import type { FolioRow, Folios } from "../folios";
import { amount, day, id, nothing, reason } from "../input";
import type { Invoicing } from "../invoicing";
import type { Payments } from "../payments";
import { ACCOMMODATION_TABLE } from "../schema";
import {
  between,
  bookedRoomHas,
  bookingHas,
  inText,
  searchIn,
} from "../search";
import type { AccommodationWorld } from "../world";

/** What a payer's ledger still has open of an account. */
const OPEN_DEBT = `COALESCE((SELECT o.open_amount FROM party_movement m
  JOIN party_open_item o ON o.movement_id = m.id
  WHERE m.source_type = '${FOLIO}' AND m.source_id = t.id LIMIT 1), 0)`;
/**
 * What is left to pay: a guest's is on the account itself; a company pays its closed account
 * from its own page, so its ledger says it.
 */
const LEFT = `(CASE WHEN t.kind = 'guest' OR t.charged = 0 THEN t.charged - t.paid ELSE ${OPEN_DEBT} END)`;
const stateSql = (
  today: string
): string => `(CASE WHEN t.status = 'open' THEN 'open'
  WHEN ${LEFT} <= 0 THEN 'paid' WHEN t.due_on < '${today}' THEN 'overdue' ELSE 'waiting' END)`;
const CLOSED_STATES = ["waiting", "overdue", "paid"] as const;
/** The rooms of the booking, by their numbers. */
const ROOMS = `(SELECT group_concat(code, ', ') FROM (SELECT DISTINCT m.code AS code
  FROM accommodation_booking_room r JOIN accommodation_room m ON m.id = r.room_id
  WHERE r.booking_id = t.booking_id AND r.deleted_at IS NULL
    AND r.status NOT IN ('cancelled','no_show') ORDER BY m.code_key))`;
const FOLIO_SEARCH = [
  inText("t.search"),
  bookedRoomHas("t.booking_id"),
  bookingHas("t.booking_id"),
];

const folioRecord = ({ clock, data }: AccommodationWorld): RecordService => {
  const text = searchIn(FOLIO_SEARCH);
  const state = (): string => stateSql(clock.today());
  const view = tableView(data, {
    table: ACCOMMODATION_TABLE.folio,
    // Every account has its payer: joined this way, a count reads neither table.
    joins: `LEFT JOIN party_account pa ON pa.id = t.account_id LEFT JOIN party_contact pc ON pc.id = pa.contact_id
      LEFT JOIN accommodation_booking bk ON bk.id = t.booking_id`,
    select:
      () => `t.code AS code, t.title AS title, t.account_id AS guest, pc.name AS party_name,
      t.kind AS folio_kind, t.booking_id AS booking, bk.code AS booking_code, ${ROOMS} AS rooms,
      t.opened_on AS opened_on, t.due_on AS due_on, t.charged AS charged,
      t.charged - ${LEFT} AS paid, ${LEFT} AS "left", ${state()} AS state,
      t.status = 'closed' AS is_closed, ${LEFT} <> 0 AS is_owing`,
    booleans: ["is_closed", "is_owing"],
    name: "t.title",
    sorts: { code: "t.code", opened_on: "t.opened_on" },
    filters: {
      ...text.filter,
      // What is asked for whole is on the row itself; only a part of the closed ones is reckoned.
      state: (value) => {
        const asked = value as readonly string[];
        const closed = CLOSED_STATES.filter((each) => asked.includes(each));
        const own = [
          ...(asked.includes("open") ? ["t.status = 'open'"] : []),
          ...(closed.length === CLOSED_STATES.length
            ? ["t.status = 'closed'"]
            : closed.length > 0
              ? [
                  `(t.status = 'closed' AND ${state()} IN (${closed.map(() => "?").join(",")}))`,
                ]
              : []),
        ];
        return {
          sql: own.length === 0 ? "0" : `(${own.join(" OR ")})`,
          params: closed.length === CLOSED_STATES.length ? [] : [...closed],
        };
      },
      // The search of an account to move a line to asks for this one alone.
      "is-open": () => ({ sql: "t.status = 'open'", params: [] }),
      kind: "t.kind",
      opened: between("t.opened_on"),
      owing: (value) => ({
        sql: `${LEFT} ${value === true ? "<>" : "="} 0`,
        params: [],
      }),
      guest: "t.account_id",
      booking: "t.booking_id",
    },
  });
  const final = (): never => {
    throw accommodationError(
      "WRONG_STATUS",
      "Hesap kendi işlemleriyle değişir."
    );
  };
  return { ...view, list: text.list(view.list), save: final, remove: final };
};

const lines = z.array(id).min(1, "Hareket seçin.").max(200);

/** `folio`: what each booking owes, line by line, and who pays which part of it. */
const folioModule = (
  world: AccommodationWorld,
  {
    folios,
    invoicing,
    payments,
  }: {
    readonly folios: Folios;
    readonly invoicing: Invoicing;
    readonly payments: Payments;
  }
): OperationTable => {
  const { bridge, clock, days, operations, services } = world;
  const shown = (folio: FolioRow) => {
    const row = world.record(FOLIO_RECORD.id).get(folio.id) as RecordServiceRow;
    return { ...row, isMain: folio.is_main === 1 };
  };
  const needPayer = (guest: string): void => {
    if (world.record(GUEST.id).get(guest) === null)
      throw accommodationError(
        "NOT_FOUND",
        "Ödeyecek kart bulunamadı.",
        "guest"
      );
  };

  return {
    ...bridge(FOLIO_RECORD, folioRecord(world)),
    ...operationTable(operations, "folio", {
      "folio.detail": operation({
        input: z.object({ folio: id }),
        run: ({ folio }) => {
          const row = folios.need(folio);
          const standing = new Set(folios.standing(folio).map((one) => one.id));
          const siblings = folios.ofBooking(row.booking_id);
          const invoices = invoicing.liveOf(folio);
          const main = siblings.find(
            ({ is_main }) => is_main === 1
          ) as FolioRow;
          const route = JSON.parse(main.route_json) as Readonly<
            Record<string, string>
          >;
          return {
            folio: shown(row),
            /** What the rooms will still write on it. */
            coming: row.status === "open" ? folios.coming(row) : 0,
            // What the payer owes elsewhere: money too much on this one is not taken off it.
            previous: Math.max(
              0,
              services.party.ledger.accountSummary(row.account_id as never)
                .balance - payments.leftOf(row)
            ),
            lines: folios.linesOf(folio).map((line) => ({
              ...omit(line, "folio_id", "version", "updated_at", "deleted_at"),
              isStanding: standing.has(line.id),
            })),
            siblings: siblings
              .filter((one) => one.id !== folio)
              .map((one) => ({
                id: one.id,
                code: one.code,
                title: one.title,
                status: one.status,
              })),
            routes: ["room", "extra"].map((kind) => {
              const target = siblings.find((one) => one.id === route[kind]);
              return {
                kind,
                guest: target?.account_id ?? null,
                name: target?.title ?? null,
              };
            }),
            invoices,
            /** An account whose invoice was issued stays closed. */
            canReopen:
              row.status === "closed" &&
              invoices.every(({ finalizedAt }) => finalizedAt === null),
          };
        },
      }),
      /** The accounts of a booking and what is still to come on each. */
      "folio.ofBooking": operation({
        input: z.object({ booking: id }),
        run: ({ booking }) =>
          folios.ofBooking(booking).map((folio) => ({
            ...shown(folio),
            coming: folio.status === "open" ? folios.coming(folio) : 0,
          })),
      }),
      "folio.open": operation({
        input: z.object({ booking: id }),
        undo: "Hesap açıldı",
        run: ({ booking }) => ({ id: folios.ensure(booking).id }),
      }),
      "folio.post": operation({
        input: z
          .object({
            folio: id.nullable().default(null),
            booking: id.nullable().default(null),
            product: id.nullable().default(null),
            description: z.string().trim().max(120).default(""),
            /** In thousandths, as a product's quantity is typed. */
            quantity: z.number().int().min(1).max(100_000_000).default(10_000),
            /** With VAT, in ten-thousandths; null: the extra's own price. */
            unitPrice: z.number().int().min(0).nullable().default(null),
            /** The day it was served: today, or the day before while that is open. */
            on: day.nullable().default(null),
          })
          .refine(({ folio, booking }) => folio !== null || booking !== null, {
            path: ["folio"],
            message: "Hesabı seçin.",
          }),
        write: true,
        run: ({ folio, booking, product, ...line }) => {
          const { on: before, isOpen, why } = days.previous();
          const on = line.on ?? clock.today();
          if (on !== clock.today() && (on !== before || !isOpen))
            throw accommodationError(
              days.isClosed(on) ? "PERIOD_LOCKED" : "INVALID",
              (on === before ? why : null) ??
                "Hizmet günü bugün ya da henüz kapanmamış dün olabilir.",
              "on"
            );
          const target = folio ?? folios.ensure(booking as string).id;
          const card =
            product === null ? null : world.record(EXTRA.id).get(product);
          if (product !== null && card === null)
            throw accommodationError(
              "NOT_FOUND",
              "Ek hizmet bulunamadı.",
              "product"
            );
          if (card === null && line.description === "")
            throw accommodationError(
              "INVALID",
              "Ne için, yazın.",
              "description"
            );
          const unitPrice =
            line.unitPrice ??
            (card === null ? 0 : (card["sale_price"] as number));
          if (unitPrice === 0)
            throw accommodationError("INVALID", "Fiyatını yazın.", "unitPrice");
          return folios.postExtra(target, {
            product,
            description: line.description || (card?.["name"] as string),
            quantity: line.quantity,
            unitPrice,
            on,
            // What is of no card may have another rate chosen on the invoice.
            vatRate:
              (card?.["vat_rate"] as number | null | undefined) ??
              world.vatRate(),
          });
        },
      }),
      /** The days something may be written on: today, and the day before while it is open. */
      "folio.serviceDays": operation({
        input: nothing,
        run: () => ({ today: clock.today(), previous: days.previous() }),
      }),
      "folio.discount": operation({
        input: z.object({
          folio: id,
          /** The extra it is on; null: the room's price. */
          line: id.nullable().default(null),
          amount,
          reason,
        }),
        write: true,
        run: ({ folio, line, amount: off, reason: why }) => ({
          line: folios.discount(folio, line, off, why),
        }),
      }),
      "folio.correct": operation({
        input: z.object({
          line: id,
          reason,
          /** The right amount; 0: the line should not have been there. */
          amount: amount.or(z.literal(0)).default(0),
        }),
        write: true,
        run: ({ line, reason: why, amount: right }) => {
          folios.correct(line, why, right);
        },
      }),
      "folio.transfer": operation({
        input: z.object({ lines, to: id }),
        write: true,
        run: ({ lines: moved, to }) => {
          folios.transfer(moved, to);
        },
      }),
      "folio.split": operation({
        input: z.object({
          folio: id,
          lines,
          guest: id.nullable().default(null),
          title: z.string().trim().min(1, "Hesaba bir ad yazın.").max(120),
        }),
        write: true,
        run: ({ folio, lines: moved, guest, title }) => {
          if (guest !== null) needPayer(guest);
          return { id: folios.split(folio, moved, { account: guest, title }) };
        },
      }),
      "folio.route": operation({
        input: z.object({
          booking: id,
          kind: z.enum(["room", "extra"]),
          guest: id.nullable(),
        }),
        undo: "Kimin ödeyeceği değişti",
        run: ({ booking, kind, guest }) => {
          if (guest !== null) needPayer(guest);
          folios.route(booking, kind, guest);
        },
      }),
      "folio.close": operation({
        input: z.object({
          folio: id,
          withInvoice: z.boolean().default(true),
          /** The day a company pays in; null: none, left out: the house's own days. */
          dueOn: day.nullable().optional(),
          /** What the guest still owes stays as their debt. */
          asDebt: z.boolean().default(false),
        }),
        write: true,
        run: ({ folio, withInvoice, dueOn, asDebt }) => {
          folios.close(folio, {
            asDebt,
            dueOn:
              dueOn === undefined
                ? addDays(
                    clock.today(),
                    world.setting<number>("folio.companyDueDays")
                  )
                : dueOn,
          });
          return {
            invoice:
              withInvoice && invoicing.liveOf(folio).length === 0
                ? invoicing.draft(folio)
                : null,
          };
        },
      }),
      "folio.reopen": operation({
        input: z.object({ folio: id }),
        write: true,
        run: ({ folio }) => {
          invoicing.dropDraft(folio);
          folios.reopen(folio);
        },
      }),
      /** The nights that are over: run when the day turns and when the program opens. */
      "folio.postNights": operation({
        input: nothing,
        write: true,
        run: () => ({ nights: folios.postHouse() }),
      }),
      "folio.search": operation({
        input: z.object({
          text: z.string().default(""),
          except: id.nullable().default(null),
        }),
        run: ({ text, except }) =>
          world
            .record(FOLIO_RECORD.id)
            .list({
              search: text,
              filters: { "is-open": true },
              sort: { field: "opened_on", direction: "desc" },
              offset: 0,
              limit: 30,
              countLimit: 30,
            })
            .rows.filter((row) => row.id !== except),
      }),
    }),
  };
};

export { folioModule, LEFT, OPEN_DEBT };
