import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { AccountId, ContactId } from "@handijitcom/domain-party";
import {
  accommodationError,
  BOOKING_ROOM,
  freeRooms,
  GUEST,
  ID_KINDS,
  identityIssues,
  NOTICE,
  OCCUPANT,
  omit,
} from "@handijitcom/engine-accommodation";
import type { GuestIdentity } from "@handijitcom/engine-accommodation";
import { EngineError } from "@handijitcom/engine-kit";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { BookingRoomRow, Bookings } from "../bookings";
import { day, id, reason } from "../input";
import { ACCOMMODATION_TABLE } from "../schema";
import { between, has, roomHas, searchIn } from "../search";
import type { AccommodationWorld } from "../world";
import { roomTitle } from "./rooms";

type StayRow = Row & {
  readonly id: string;
  readonly version: number;
  readonly booking_room_id: string;
  readonly room_id: string;
  readonly left_on: string | null;
};
type NoticeKind = "check_in" | "check_out" | "room_change";

/** A guest's fields as both lists show them; `g` is the guest, `s` the stay, `m` the room. */
const IDENTITY = `g.first_name || ' ' || g.last_name AS name, ${roomTitle("m")} AS room_title,
  g.nationality AS nationality, CASE WHEN g.with_parent = 1 THEN NULL ELSE g.id_kind END AS id_kind,
  CASE WHEN g.with_parent = 1 THEN 'Veli ile' ELSE g.id_no END AS id_no, g.birth_on AS birth_on,
  NULLIF(g.father_name, '') AS father_name, NULLIF(g.mother_name, '') AS mother_name`;

const final = (): never => {
  throw accommodationError(
    "WRONG_STATUS",
    "Konaklama kaydı giriş ve çıkış işlemleriyle yazılır."
  );
};

const occupantRecord = ({ data }: AccommodationWorld): RecordService => {
  const text = searchIn([has("t.search"), roomHas("s.room_id")]);
  const view = tableView(data, {
    table: ACCOMMODATION_TABLE.stay_guest,
    joins: `JOIN accommodation_stay s ON s.id = t.stay_id AND s.deleted_at IS NULL
      JOIN accommodation_stay_guest g ON g.id = t.id
      JOIN accommodation_room m ON m.id = s.room_id
      JOIN accommodation_booking_room r ON r.id = s.booking_room_id`,
    select: `${IDENTITY}, r.booking_id AS booking, s.entered_on AS entered_on,
      s.left_on AS left_on, s.left_on IS NULL AS is_in, s.id AS stay`,
    booleans: ["is_in"],
    name: "s.entered_on",
    sorts: { entered_on: "s.entered_on" },
    filters: {
      ...text.filter,
      "in-house": (value) => ({
        sql: `s.left_on IS ${value === true ? "NULL" : "NOT NULL"}`,
        params: [],
      }),
      entered: between("s.entered_on"),
    },
  });
  return { ...view, list: text.list(view.list), save: final, remove: final };
};

const noticeRecord = ({ clock, data }: AccommodationWorld): RecordService => {
  const text = searchIn([has("g.search"), roomHas("s.room_id")]);
  const state = (): string =>
    `(CASE WHEN t.status = 'pending' AND t.due_on < '${clock.today()}' THEN 'overdue' ELSE t.status END)`;
  const view = tableView(data, {
    table: ACCOMMODATION_TABLE.guest_notice,
    joins: `JOIN accommodation_stay_guest g ON g.id = t.stay_guest_id AND g.deleted_at IS NULL
      JOIN accommodation_stay s ON s.id = g.stay_id AND s.deleted_at IS NULL
      JOIN accommodation_room m ON m.id = s.room_id`,
    select:
      () => `${IDENTITY}, t.kind AS notice_kind, t.due_on AS due_on, ${state()} AS state,
      t.status = 'pending' AS is_open, t.done_on AS done_on, NULLIF(t.reference, '') AS reference`,
    booleans: ["is_open"],
    name: "t.due_on",
    sorts: { due_on: "t.due_on" },
    filters: {
      ...text.filter,
      state: (value) => ({
        sql: `${state()} IN (${(value as string[]).map(() => "?").join(",")})`,
        params: value as string[],
      }),
      open: (value) => ({
        sql: `t.status ${value === true ? "=" : "<>"} 'pending'`,
        params: [],
      }),
      kind: "t.kind",
    },
  });
  return { ...view, list: text.list(view.list), save: final, remove: final };
};

const line = z.string().trim().max(80);
const guestInput = z.object({
  /** The card of a guest who has one. */
  contact: id.nullable().default(null),
  firstName: line,
  lastName: line,
  nationality: z.string().regex(/^[A-Z]{2}$/, "Uyruğunu seçin."),
  idKind: z.enum(
    ID_KINDS.map(({ value }) => value) as [
      GuestIdentity["idKind"],
      ...GuestIdentity["idKind"][],
    ]
  ),
  idNo: z.string().trim().max(30),
  birthOn: day.nullable().default(null),
  gender: z.enum(["", "f", "m"]).default(""),
  fatherName: line.default(""),
  motherName: line.default(""),
  isWithParent: z.boolean().default(false),
});
type GuestInput = z.infer<typeof guestInput>;

/** `stays`: who is in the house, from the key given to the key back. */
const staysModule = (
  world: AccommodationWorld,
  bookings: Bookings
): OperationTable => {
  const { bridge, clock, data, house, operations, services } = world;
  const stays = createStore(data, ACCOMMODATION_TABLE.stay);
  const guests = createStore(data, ACCOMMODATION_TABLE.stay_guest);
  const notices = createStore(data, ACCOMMODATION_TABLE.guest_notice);

  const needOpen = (stay: string): StayRow => {
    const row = stays.get(stay) as StayRow | null | undefined;
    if (row === null || row === undefined || row["deleted_at"] !== null)
      throw accommodationError("NOT_FOUND", "Konaklama bulunamadı.");
    if (row.left_on !== null)
      throw accommodationError("WRONG_STATUS", "Bu konaklama kapanmış.");
    return row;
  };
  const guestsOf = (stay: string): Row[] =>
    guests.list({
      where: "stay_id = ?",
      params: [stay],
      orderBy: "is_primary DESC, created_at, id",
    });
  /** What has to be entered on the police's screen; written with what it tells of. */
  const notice = (guest: string, kind: NoticeKind): void => {
    notices.insert({
      stay_guest_id: guest,
      kind,
      due_on: clock.today(),
      status: "pending",
    });
  };
  /** Refuses a guest whose identity is not whole: the register is a duty (1774 md. 2). */
  const refuseUnknown = (
    given: readonly GuestInput[],
    path: (index: number) => string
  ): void => {
    const fields = given.flatMap((guest, index) =>
      identityIssues(guest).map(({ field, message }) => ({
        field: `${path(index)}${field}`,
        message,
      }))
    );
    if (fields.length > 0)
      throw new EngineError(
        "Kimlik bilgisi eksik ya da hatalı; tamamlanmadan giriş yapılmaz.",
        "BLOCKED",
        { fields, details: { reason: "guestIdentityMissing" } }
      );
  };
  const addGuest = (
    stay: string,
    given: GuestInput,
    { contact, isPrimary }: { contact: string | null; isPrimary: boolean }
  ): string =>
    guests.insert({
      stay_id: stay,
      contact_id: contact,
      first_name: given.firstName,
      last_name: given.lastName,
      nationality: given.nationality,
      id_kind: given.isWithParent ? "other" : given.idKind,
      id_no: given.isWithParent ? "" : given.idNo,
      birth_on: given.birthOn,
      gender: given.gender,
      father_name: given.fatherName,
      mother_name: given.motherName,
      is_primary: isPrimary,
      with_parent: given.isWithParent,
    })["id"] as string;
  const refuseCrowd = (row: BookingRoomRow, count: number): void => {
    const booked =
      row.adults + (JSON.parse(row.child_ages_json) as unknown[]).length;
    if (count > booked)
      throw accommodationError(
        "INVALID",
        `Rezervasyon ${String(booked)} kişilik; önce kişi sayısını değiştirin.`,
        "guests"
      );
  };
  /** The card a guest has, by the T.C. number they gave: one who comes again is the same person. */
  const contactOf = (given: GuestInput): string | null => {
    if (given.contact !== null) return given.contact;
    if (given.isWithParent || given.idKind !== "tckn") return null;
    return services.party.contacts.findByTaxNumber(given.idNo)[0]?.id ?? null;
  };
  /**
   * The card of who booked, made from the first guest when there is none (section 3.1); null when
   * it is not the first guest's own: a company's, an agency's or somebody else's.
   */
  const cardOf = (booking: string, first: GuestInput): string | null => {
    const head = bookings.need(booking);
    const known = contactOf(first);
    const account =
      head.account_id ??
      (known === null
        ? null
        : services.party.accounts.ensure(known as ContactId).id) ??
      world.record(GUEST.id).save(
        {
          id: null,
          version: null,
          values: {
            name: `${first.firstName} ${first.lastName}`,
            kind: "guest",
            phone: head.phone_e164 === "" ? null : head.phone_e164,
            nationality: first.nationality,
            birth_date: first.birthOn,
            tax_number: first.idKind === "tckn" ? first.idNo : null,
          },
        },
        null
      );
    if (head.account_id === null)
      bookings.update(booking, head.version, { account_id: account });
    const card = world.record(GUEST.id).get(account) as RecordServiceRow;
    const isOwn =
      card["kind"] === "guest" &&
      [null, first.idNo].includes(card["tax_number"] as string | null);
    return isOwn
      ? (
          services.party.accounts.get(account as AccountId) as {
            contactId: string;
          }
        ).contactId
      : null;
  };
  /** The nights ahead of a room: from today, or from an arrival still to come. */
  const aheadOf = (row: BookingRoomRow) => ({
    arrivalOn: row.arrival_on > clock.today() ? row.arrival_on : clock.today(),
    departureOn: row.departure_on,
    except: row.id,
  });

  return {
    ...bridge(OCCUPANT, occupantRecord(world)),
    ...bridge(NOTICE, noticeRecord(world)),
    ...operationTable(operations, "stays", {
      // What the check-in opens on: who booked, the rooms free, and who the guest was last time.
      "stays.checkIn.read": operation({
        input: z.object({ bookingRoom: id }),
        run: ({ bookingRoom }) => {
          const row = bookings.needRoom(bookingRoom);
          const head = bookings.need(row.booking_id);
          const ahead = aheadOf(row);
          const free =
            row.status === "active" && ahead.departureOn > ahead.arrivalOn
              ? freeRooms(row.room_type_id, ahead, house.planOf(ahead))
              : [];
          const titleOf = data.db.prepare(
            `SELECT m.id AS id, ${roomTitle("m")} AS title FROM accommodation_room m WHERE m.id = ?`
          );
          const card =
            head.account_id === null
              ? null
              : (world
                  .record(GUEST.id)
                  .get(head.account_id) as RecordServiceRow);
          return {
            bookingRoom: world.record(BOOKING_ROOM.id).get(bookingRoom),
            rooms: free.map((room) => titleOf.get(room)),
            people:
              row.adults +
              (JSON.parse(row.child_ages_json) as unknown[]).length,
            contactName: head.contact_name,
            guest:
              card === null
                ? null
                : {
                    id: card.id,
                    name: card["name"] as string,
                    isBlacklisted: card["blacklisted"] === true,
                  },
            /** The same guest as they were written the last time. */
            last:
              head.account_id === null
                ? null
                : (data.db
                    .prepare(
                      `SELECT g.first_name AS firstName, g.last_name AS lastName,
                         g.nationality AS nationality, g.id_kind AS idKind, g.id_no AS idNo,
                         g.birth_on AS birthOn, g.gender AS gender, g.father_name AS fatherName,
                         g.mother_name AS motherName
                       FROM accommodation_stay_guest g JOIN party_account a ON a.contact_id = g.contact_id
                       WHERE a.id = ? AND g.deleted_at IS NULL AND g.with_parent = 0
                       ORDER BY g.created_at DESC LIMIT 1`
                    )
                    .get(head.account_id) ?? null),
          };
        },
      }),
      "stays.checkIn": operation({
        input: z.object({
          bookingRoom: id,
          room: id,
          guests: z
            .array(guestInput)
            .min(1, "En az bir konaklayan yazın.")
            .max(30),
        }),
        undo: "Giriş yapıldı",
        run: ({ bookingRoom, room, guests: given }) => {
          const row = bookings.needRoom(bookingRoom);
          const today = clock.today();
          if (row.status !== "active")
            throw accommodationError(
              "WRONG_STATUS",
              "Bu oda için giriş yapılmış ya da rezervasyon kapanmış."
            );
          if (row.arrival_on > today || row.departure_on <= today)
            throw accommodationError(
              "INVALID",
              row.arrival_on > today
                ? "Giriş günü gelmedi; misafir erken geldiyse önce giriş tarihini değiştirin."
                : "Çıkış günü geçmiş; önce tarihleri değiştirin.",
              "bookingRoom"
            );
          refuseCrowd(row, given.length);
          refuseUnknown(given, (index) => `guests.${String(index)}.`);
          const patch = bookings.planChange(row, {
            ...bookings.requestOf(row),
            room,
          });
          const card = cardOf(row.booking_id, given[0] as GuestInput);
          const stay = stays.insert({
            booking_room_id: row.id,
            room_id: room,
            entered_on: today,
            checked_in_at: new Date(clock.now()).toISOString(),
          })["id"] as string;
          given.forEach((guest, index) => {
            notice(
              addGuest(stay, guest, {
                contact: contactOf(guest) ?? (index === 0 ? card : null),
                isPrimary: index === 0,
              }),
              "check_in"
            );
          });
          bookings.updateRoom(row, { ...patch, status: "in_house" });
          bookings.settle(row.booking_id);
          return { stay };
        },
      }),
      "stays.addGuest": operation({
        input: z.object({ stay: id, guest: guestInput }),
        undo: "Konaklayan eklendi",
        run: ({ stay, guest }) => {
          const { booking_room_id: bookingRoom } = needOpen(stay);
          refuseCrowd(
            bookings.needRoom(bookingRoom),
            guestsOf(stay).length + 1
          );
          refuseUnknown([guest], () => "guest.");
          const added = addGuest(stay, guest, {
            contact: contactOf(guest),
            isPrimary: false,
          });
          notice(added, "check_in");
          return { id: added };
        },
      }),
      "stays.moveRoom": operation({
        input: z.object({
          stay: id,
          room: id,
          reason,
          overbookReason: z.string().trim().max(300).default(""),
        }),
        undo: "Oda değişti",
        run: ({ stay, room, reason: why, overbookReason }) => {
          const open = needOpen(stay);
          const row = bookings.needRoom(open.booking_room_id);
          const today = clock.today();
          if (room === open.room_id)
            throw accommodationError(
              "INVALID",
              "Misafir zaten bu odada.",
              "room"
            );
          if (row.departure_on <= today)
            throw accommodationError(
              "INVALID",
              "Çıkış günü gelmiş; önce çıkış tarihini uzatın.",
              "room"
            );
          const patch = bookings.planChange(row, {
            ...bookings.requestOf(row),
            room,
            overbookReason,
          });
          const at = new Date(clock.now()).toISOString();
          stays.update(open.id, open.version, {
            left_on: today,
            checked_out_at: at,
          });
          const next = stays.insert({
            booking_room_id: row.id,
            room_id: room,
            entered_on: today,
            checked_in_at: at,
            moved_from_id: open.id,
            move_reason: why,
          })["id"] as string;
          for (const guest of guestsOf(open.id))
            notice(
              guests.insert({
                ...omit(
                  guest,
                  "id",
                  "version",
                  "created_at",
                  "updated_at",
                  "deleted_at",
                  "search"
                ),
                stay_id: next,
              })["id"] as string,
              "room_change"
            );
          bookings.updateRoom(row, patch);
          return { stay: next };
        },
      }),
      "stays.checkOut": operation({
        // The rooms of one booking that leave together leave at once.
        input: z.object({
          stays: z.array(id).min(1, "Çıkan odayı seçin.").max(100),
        }),
        undo: "Çıkış yapıldı",
        run: ({ stays: left }) => {
          for (const stay of left) {
            const open = needOpen(stay);
            stays.update(open.id, open.version, {
              left_on: clock.today(),
              checked_out_at: new Date(clock.now()).toISOString(),
            });
            for (const guest of guestsOf(open.id))
              notice(guest["id"] as string, "check_out");
            const row = bookings.needRoom(open.booking_room_id);
            bookings.updateRoom(row, { status: "checked_out" });
            bookings.settle(row.booking_id);
          }
        },
      }),
      "stays.notice.markManual": operation({
        input: z.object({
          notices: z.array(id).min(1, "Bildirim seçin.").max(1_000),
          note: z.string().trim().max(200).default(""),
        }),
        undo: "Elle bildirildi olarak işaretlendi",
        run: ({ notices: marked, note }) => {
          for (const one of marked) {
            const row = notices.get(one) as Row | null | undefined;
            if (row === null || row === undefined)
              throw accommodationError("NOT_FOUND", "Bildirim bulunamadı.");
            if (row["status"] === "pending")
              notices.update(one, row["version"] as number, {
                status: "manual_done",
                done_on: clock.today(),
                reference: note,
              });
          }
          return { marked: marked.length };
        },
      }),
    }),
  };
};

export { staysModule };
