import { createStore } from "@handijitcom/data/sqlite";
import type { AccountId, ContactId } from "@handijitcom/domain-party";
import { contactRecordService } from "@handijitcom/domain-party/sqlite";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  ACCOMMODATION_RECORD_TYPES,
  accommodationError,
  GUEST,
} from "@handijitcom/engine-accommodation";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { cardOf, followLiving } from "../card";
import { createCharges } from "../charges";
import { accept, amount, day, id } from "../input";
import { ACCOMMODATION_TABLE } from "../schema";
import { createStatement } from "../statement";
import type { AccommodationWorld } from "../world";

/** The texts `accommodation_guest` keeps beside a card, by the record's field. */
const TEXT_FIELDS = [
  "nationality",
  "pillow",
  "allergy",
  "diet",
  "celebration",
] as const;
const FLAG_FIELDS = ["blacklisted", "deposit_required"] as const;

/** The last day a guest came to the house, themselves or by a booking of their account. */
const LAST_STAY = `(SELECT MAX(s.entered_on) FROM accommodation_booking lb
  JOIN accommodation_booking_room lr ON lr.booking_id = lb.id
  JOIN accommodation_stay s ON s.booking_room_id = lr.id AND s.deleted_at IS NULL
  WHERE lb.account_id = a.id AND lb.deleted_at IS NULL)`;

/** One value of the stays of an account's bookings. */
const ofStays = (value: string, last = ""): string =>
  `(SELECT ${value} FROM accommodation_booking lb
    JOIN accommodation_booking_room lr ON lr.booking_id = lb.id AND lr.deleted_at IS NULL
      AND lr.status IN ('in_house','checked_out')
    LEFT JOIN accommodation_room lm ON lm.id = lr.room_id
    WHERE lb.account_id = a.id AND lb.deleted_at IS NULL ${last})`;

/** A guest's card as the engine's record keeps it; the record's id is the account's. */
const guestRecord = ({
  clock,
  data,
  services: { documents, party },
}: AccommodationWorld): RecordService => {
  const guests = createStore(data, ACCOMMODATION_TABLE.guest);
  const rowOf = (accountId: string, deleted = false) =>
    data.db
      .prepare(
        `SELECT id, version FROM accommodation_guest
         WHERE account_id = ? AND deleted_at IS ${deleted ? "NOT NULL ORDER BY deleted_at DESC LIMIT 1" : "NULL"}`
      )
      .get(accountId) as { id: string; version: number };
  const record = contactRecordService(party, {
    context: data,
    today: clock.today,
    keyedBy: "account",
    // The package reads a card's kind back from what only one of them has.
    kinds: {
      guest: { kind: "customer", entity: "person", accountKind: "person" },
      company: { kind: "customer", entity: "company", accountKind: "company" },
      agency: { kind: "both", entity: "company" },
      supplier: { kind: "supplier", entity: "company" },
    },
    extension: {
      from: "JOIN accommodation_guest g ON g.account_id = a.id AND g.deleted_at IS NULL",
      version: "g.version",
      select: [
        ...FLAG_FIELDS.map((field) => `g.${field} AS ${field}`),
        ...TEXT_FIELDS.map((field) => `NULLIF(g.${field}, '') AS ${field}`),
        `${LAST_STAY} AS last_stay`,
        `${ofStays("lm.code", "ORDER BY lr.arrival_on DESC, lr.id DESC LIMIT 1")} AS last_room`,
        `${ofStays("COUNT(DISTINCT lb.id)")} AS stays`,
      ].join(", "),
      read: (row) => ({
        blacklisted: row["blacklisted"] === 1,
        deposit_required: row["deposit_required"] === 1,
      }),
      save: ({ accountId }, { values }, previous) => {
        const patch: Record<string, unknown> = {};
        for (const field of FLAG_FIELDS)
          if (Object.hasOwn(values, field)) patch[field] = values[field];
        for (const field of TEXT_FIELDS)
          if (Object.hasOwn(values, field)) patch[field] = values[field] ?? "";
        if (previous === null)
          guests.insert({ account_id: accountId, ...patch });
        else {
          const row = rowOf(accountId as string);
          guests.update(row.id, row.version, patch);
        }
      },
      remove: ({ accountId }) => {
        if (
          data.db
            .prepare(
              "SELECT 1 FROM accommodation_booking WHERE (account_id = ?1 OR payer_id = ?1) AND deleted_at IS NULL LIMIT 1"
            )
            .get(accountId as string) !== undefined
        )
          throw accommodationError(
            "CONFLICT",
            "Rezervasyonu olan misafir silinmez."
          );
        if (
          data.db
            .prepare(
              "SELECT 1 FROM accommodation_agency_contract WHERE account_id = ? AND deleted_at IS NULL LIMIT 1"
            )
            .get(accountId as string) !== undefined
        )
          throw accommodationError(
            "CONFLICT",
            "Kontratı olan acenta silinmez."
          );
        if (
          data.db
            .prepare(
              "SELECT 1 FROM accommodation_channel WHERE account_id = ? AND deleted_at IS NULL LIMIT 1"
            )
            .get(accountId as string) !== undefined
        )
          throw accommodationError(
            "CONFLICT",
            "Bir kanalın hesabı olan cari silinmez; önce Rezervasyonlar › Kanallar'da değiştirin."
          );
        const row = rowOf(accountId as string);
        guests.remove(row.id, row.version);
      },
      restore: ({ accountId }) => {
        const row = rowOf(accountId as string, true);
        guests.restore(row.id, row.version);
      },
      filters: {
        blacklisted: (value) => ({
          sql: `g.blacklisted = ${value === true ? "1" : "0"}`,
          params: [],
        }),
      },
    },
  });
  return {
    ...record,
    save: (save, previous) => {
      const before = save.id === null ? null : cardOf(party, save.id);
      const saved = record.save(save, previous);
      // Noted as nobody's: it does not stop a merge from being taken back, which takes it back too.
      if (before !== null)
        party.contacts.derived(() => {
          followLiving(data, documents, saved, before, cardOf(party, saved));
        });
      return saved;
    },
  };
};

/** `party`: the guests, their account, the risky ones, one guest made of two. */
const partyModule = (world: AccommodationWorld): OperationTable => {
  const { bridge, clock, data, operations, services } = world;
  const { party } = services;
  const charges = createCharges(world);
  const statement = createStatement(world);
  const written = {
    amount,
    date: day,
    description: z.string().trim().max(200).default(""),
  };
  const guestOps = bridge(GUEST, guestRecord(world));
  const need = (guest: string): RecordServiceRow => {
    const row = world.record(GUEST.id).get(guest);
    if (row === null)
      throw accommodationError(
        "NOT_FOUND",
        "Misafir bulunamadı; silinmiş olabilir."
      );
    return row;
  };
  const contactOf = (guest: string): ContactId =>
    (
      party.accounts.get(need(guest).id as AccountId) as {
        contactId: ContactId;
      }
    ).contactId;

  return {
    ...guestOps,
    ...operationTable(operations, "party", {
      "party.duplicates.find": operation({
        input: z.object({
          name: z.string().optional(),
          phone: z.string().optional(),
          email: z.string().optional(),
          exclude: id.optional(),
        }),
        run: ({ exclude, ...asked }) =>
          party.contacts
            .suggestDuplicates({
              order: "priority",
              ...(asked as { name?: string }),
              ...(exclude === undefined
                ? {}
                : { excludeId: contactOf(exclude) }),
            })
            .flatMap(({ contact, reasons }) => {
              const guest = data.db
                .prepare(
                  `SELECT s.account_id AS id FROM accommodation_guest s
                   JOIN party_account a ON a.id = s.account_id
                   WHERE a.contact_id = ? AND s.deleted_at IS NULL`
                )
                .get(contact.id) as { id: string } | undefined;
              if (guest === undefined) return [];
              const row = need(guest.id);
              return [
                {
                  id: row.id,
                  version: row.version,
                  name: row["name"],
                  phone: row["phone"],
                  balance: row["balance"],
                  last_movement: row["last_movement"],
                  reasons,
                },
              ];
            }),
      }),
      "party.duplicates.merge": operation({
        input: z.object({ keep: id, merge: id, version: z.number().int() }),
        write: true,
        run: ({ keep, merge, version }) => {
          if (keep === merge)
            throw accommodationError(
              "INVALID",
              "İki ayrı misafir seçin.",
              "merge"
            );
          const keepId = contactOf(keep);
          const mergeId = contactOf(merge);
          if (need(merge).version !== version)
            throw accommodationError(
              "CONFLICT",
              "Birleştirilecek misafir bu arada değişti; sayfayı yenileyip yeniden deneyin."
            );
          party.contacts.merge({
            keepId,
            mergeId,
            mergeVersion: (party.contacts.get(mergeId) as { version: number })
              .version,
          });
          return need(keep);
        },
      }),
      /** The last card merged into this one; null when none was. */
      "party.duplicates.merged": operation({
        input: z.object({ guest: id }),
        run: ({ guest }) => party.contacts.lastMerged(contactOf(guest)),
      }),
      /** Two cards again, each with its own rows; refused once the one that stayed was worked with. */
      "party.duplicates.unmerge": operation({
        input: z.object({ merge: id }),
        write: true,
        run: ({ merge }) => {
          const { contact } = party.contacts.unmerge({
            mergeId: merge as ContactId,
          });
          return { name: contact.name };
        },
      }),
      "party.account.state": operation({
        input: z.object({ guest: id }),
        run: ({ guest }) => {
          const accountId = need(guest).id as AccountId;
          const today = clock.today();
          const { balance, dueDate, overdueDays, oldestOpenDate } =
            party.ledger.accountSummary(accountId, { today });
          const debts = party.ledger
            .openDebts({ accountId, today })
            .map(({ movement, dueOn, overdue }) => ({
              movement: movement.id,
              label:
                movement.sourceType === ACCOMMODATION_RECORD_TYPES.charge
                  ? movement.description || "Borç"
                  : movement.reference || "Devir",
              // A night added to an account leaves its debt the age of the first.
              date: movement.countsFrom ?? movement.date,
              open: movement.openAmount,
              dueOn,
              isOverdue: overdue,
            }));
          return {
            balance,
            overdue: debts
              .filter((debt) => debt.isOverdue)
              .reduce((sum, debt) => sum + debt.open, 0),
            dueDate,
            overdueDays,
            oldestOpenDate,
            debts,
          };
        },
      }),
      "party.account.statement": operation({
        input: z.object({
          guest: id,
          from: day.optional(),
          to: day.optional(),
        }),
        run: ({ guest, ...range }) =>
          statement(need(guest).id as AccountId, range as { from?: string }),
      }),
      "party.charge": operation({
        input: z.object({ guest: id, ...written }),
        write: true,
        run: ({ guest, ...charge }) => ({
          id: charges.write(need(guest).id, charge),
        }),
      }),
      "party.charge.get": operation({
        input: z.object({ charge: id }),
        run: ({ charge }) => charges.get(charge),
      }),
      "party.charge.change": operation({
        input: z.object({ charge: id, ...written, accept }),
        write: true,
        run: ({ charge, accept: yes, ...right }) =>
          charges.change(charge, right, yes),
      }),
      "party.charge.reverse": operation({
        input: z.object({ charge: id, accept }),
        write: true,
        run: ({ charge, accept: yes }) =>
          charges.change(charge, { amount: 0 }, yes),
      }),
      "party.account.debtors": operation({
        input: z.object({
          search: z.string().default(""),
          overdue: z.boolean().default(false),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: ({ search, overdue, offset, limit }) => {
          const page = party.ledger.debtors({
            today: clock.today(),
            search,
            overdueOnly: overdue,
            offset,
            limit,
          });
          return {
            total: page.total,
            rows: page.rows.map((row) => ({
              ...row,
              guest: row.accountId,
              phone: (
                party.contacts.get(row.contactId) as {
                  phoneE164: string | null;
                }
              ).phoneE164,
            })),
          };
        },
      }),
    }),
  };
};

export { partyModule };
