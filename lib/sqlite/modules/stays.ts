import type { Row } from "@handijitcom/data";
import { searchText } from "@handijitcom/data";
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
  nightChoices,
  roomConflicts,
  usualNight,
} from "@handijitcom/engine-accommodation";
import type {
  GuestIdentity,
  NightChoice,
} from "@handijitcom/engine-accommodation";
import { EngineError } from "@handijitcom/engine-kit";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { foldTurkish } from "@handijitcom/tr";
import { z } from "zod";

import type { BookingRoomRow, Bookings } from "../bookings";
import { balanceOf } from "../folios";
import { breakfastOf } from "../breakfast";
import type { Housekeeping } from "../housekeeping";
import type { Folios } from "../folios";
import { accept, amount, day, id, reason } from "../input";
import type { Invoicing } from "../invoicing";
import { money } from "../money";
import { calledNow, followCard } from "../names";
import type { Payments } from "../payments";
import type { Returns } from "../returns";
import { ACCOMMODATION_TABLE } from "../schema";
import { between, inText, roomHas, searchIn } from "../search";
import type { AccommodationWorld } from "../world";
import { roomTitle } from "./rooms";

type StayRow = Row & {
  readonly id: string;
  readonly version: number;
  readonly booking_room_id: string;
  readonly room_id: string;
  readonly entered_on: string;
  readonly left_on: string | null;
};
type NoticeKind = "check_in" | "check_out" | "room_change";

/** A guest's fields as both lists show them; `g` is the guest here, `m` the room. */
const identity = (
  g: string
): string => `${g}.first_name || ' ' || ${g}.last_name AS name, ${roomTitle("m")} AS room_title,
  ${g}.nationality AS nationality, CASE WHEN ${g}.with_parent = 1 THEN NULL ELSE ${g}.id_kind END AS id_kind,
  CASE WHEN ${g}.with_parent = 1 THEN 'Veli ile' ELSE ${g}.id_no END AS id_no, ${g}.birth_on AS birth_on,
  NULLIF(${g}.father_name, '') AS father_name, NULLIF(${g}.mother_name, '') AS mother_name`;

const final = (): never => {
  throw accommodationError(
    "WRONG_STATUS",
    "Konaklama kaydı giriş ve çıkış işlemleriyle yazılır."
  );
};

const occupantRecord = ({ data }: AccommodationWorld): RecordService => {
  const text = searchIn([inText("t.search"), roomHas("s.room_id")]);
  const view = tableView(data, {
    table: ACCOMMODATION_TABLE.stay_guest,
    joins: `JOIN accommodation_stay s ON s.id = t.stay_id AND s.deleted_at IS NULL
      LEFT JOIN accommodation_room m ON m.id = s.room_id
      LEFT JOIN accommodation_booking_room r ON r.id = s.booking_room_id`,
    select: `${identity("t")}, r.booking_id AS booking, t.entered_on AS entered_on,
      s.left_on AS left_on, s.left_on IS NULL AS is_in, s.id AS stay`,
    booleans: ["is_in"],
    name: "t.entered_on",
    sorts: { entered_on: "t.entered_on" },
    filters: {
      ...text.filter,
      "in-house": (value) => ({
        sql: `s.left_on IS ${value === true ? "NULL" : "NOT NULL"}`,
        params: [],
      }),
      entered: between("t.entered_on"),
    },
  });
  return { ...view, list: text.list(view.list), save: final, remove: final };
};

const noticeRecord = ({ clock, data }: AccommodationWorld): RecordService => {
  const text = searchIn([inText("g.search"), roomHas("s.room_id")]);
  const state = (): string =>
    `(CASE WHEN t.status = 'pending' AND t.due_on < '${clock.today()}' THEN 'overdue' ELSE t.status END)`;
  const view = tableView(data, {
    table: ACCOMMODATION_TABLE.guest_notice,
    joins: `JOIN accommodation_stay_guest g ON g.id = t.stay_guest_id AND g.deleted_at IS NULL
      JOIN accommodation_stay s ON s.id = g.stay_id AND s.deleted_at IS NULL
      JOIN accommodation_room m ON m.id = s.room_id`,
    select:
      () => `${identity("g")}, g.id AS guest, t.kind AS notice_kind, t.due_on AS due_on, ${state()} AS state,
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
/** One word of an identity, or all of it: what is not said stays. */
const correction = {
  firstName: line.optional(),
  lastName: line.optional(),
  nationality: guestInput.shape.nationality.optional(),
  idKind: guestInput.shape.idKind.optional(),
  idNo: guestInput.shape.idNo.optional(),
  birthOn: day.nullable().optional(),
  gender: z.enum(["", "f", "m"]).optional(),
  fatherName: line.optional(),
  motherName: line.optional(),
  isWithParent: z.boolean().optional(),
};
const given = (patch: Readonly<Record<string, unknown>>) =>
  Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined)
  ) as Partial<GuestIdentity>;
/** A guest's identity as its row keeps it, and back. */
const identityColumns = (guest: GuestIdentity) => ({
  first_name: guest.firstName,
  last_name: guest.lastName,
  nationality: guest.nationality,
  id_kind: guest.isWithParent ? "other" : guest.idKind,
  id_no: guest.isWithParent ? "" : guest.idNo,
  birth_on: guest.birthOn,
  gender: guest.gender,
  father_name: guest.fatherName,
  mother_name: guest.motherName,
  with_parent: guest.isWithParent,
});
const identityOf = (row: Readonly<Record<string, unknown>>): GuestIdentity => ({
  firstName: row["first_name"] as string,
  lastName: row["last_name"] as string,
  nationality: row["nationality"] as string,
  idKind: row["id_kind"] as GuestIdentity["idKind"],
  idNo: row["id_no"] as string,
  birthOn: row["birth_on"] as string | null,
  gender: row["gender"] as GuestIdentity["gender"],
  fatherName: row["father_name"] as string,
  motherName: row["mother_name"] as string,
  isWithParent: row["with_parent"] === 1 || row["with_parent"] === true,
});
const leaving = z.array(id).min(1, "Çıkan odayı seçin.").max(100);
type GuestInput = z.infer<typeof guestInput>;

/** `stays`: who is in the house, from the key given to the key back. */
const staysModule = (
  world: AccommodationWorld,
  bookings: Bookings,
  {
    folios,
    invoicing,
    payments,
    returns,
  }: {
    readonly folios: Folios;
    readonly invoicing: Invoicing;
    readonly payments: Payments;
    readonly returns: Returns;
  },
  keeping: Housekeeping
): OperationTable => {
  const { bridge, clock, data, days, house, operations, services, wallNow } =
    world;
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
  const needGuest = (guest: string): Row => {
    const row = guests.get(guest) as Row | null | undefined;
    if (row === null || row === undefined || row["deleted_at"] !== null)
      throw accommodationError("NOT_FOUND", "Konaklayan bulunamadı.");
    return row;
  };
  /** Refuses a guest whose identity is not whole: the register is a duty (1774 md. 2). */
  const refuseUnknown = (
    given: readonly GuestIdentity[],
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
    stay: Pick<StayRow, "id" | "entered_on">,
    given: GuestInput,
    { contact, isPrimary }: { contact: string | null; isPrimary: boolean }
  ): string =>
    guests.insert({
      stay_id: stay.id,
      entered_on: stay.entered_on,
      contact_id: contact,
      is_primary: isPrimary,
      ...identityColumns(given),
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
  /**
   * The guest of an account as they were written the last time; without the name when their card was
   * given another since.
   */
  const lastTime = (account: string) => {
    const found = data.db
      .prepare(
        `SELECT g.id AS id, g.first_name AS firstName, g.last_name AS lastName,
           g.nationality AS nationality, g.id_kind AS idKind, g.id_no AS idNo,
           g.birth_on AS birthOn, g.gender AS gender, g.father_name AS fatherName,
           g.mother_name AS motherName
         FROM accommodation_stay_guest g JOIN party_account a ON a.contact_id = g.contact_id
         WHERE a.id = ? AND g.deleted_at IS NULL AND g.with_parent = 0
         ORDER BY g.created_at DESC LIMIT 1`
      )
      .get(account) as
      { id: string; firstName: string; lastName: string } | undefined;
    if (found === undefined) return null;
    const { id: row, ...last } = found;
    const name = `${last.firstName} ${last.lastName}`;
    const now = calledNow(data, account, name, {
      table: ACCOMMODATION_TABLE.stay_guest.name,
      row,
    });
    return now === null ? last : omit(last, "firstName", "lastName");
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
    const name = `${first.firstName} ${first.lastName}`;
    const account =
      head.account_id ??
      (known === null
        ? folios.knownCard({ name, phone: head.phone_e164 })
        : services.party.accounts.ensure(known as ContactId).id) ??
      world.record(GUEST.id).save(
        {
          id: null,
          version: null,
          values: {
            name,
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
    // A card without a number is the first guest's when it has their name: a kapora opened it.
    const isOwn =
      card["kind"] === "guest" &&
      (card["tax_number"] === first.idNo ||
        (card["tax_number"] === null &&
          (known === card.id ||
            foldTurkish(card["name"] as string) === foldTurkish(name))));
    // The number they give now is what finds them the next time.
    if (
      isOwn &&
      card["tax_number"] === null &&
      known === null &&
      first.idKind === "tckn"
    )
      world.record(GUEST.id).save(
        {
          id: card.id,
          version: card.version,
          values: { tax_number: first.idNo },
        },
        card
      );
    return isOwn
      ? (
          services.party.accounts.get(account as AccountId) as {
            contactId: string;
          }
        ).contactId
      : null;
  };
  /** The nights the guests of a booking's room may enter for now. */
  const choicesOf = (row: BookingRoomRow): readonly NightChoice[] => {
    const { isOpen, on } = days.previous();
    return row.status === "active"
      ? nightChoices(
          {
            arrivalOn: row.arrival_on,
            departureOn: row.departure_on,
            isWalkIn: bookings.need(row.booking_id)["channel"] === "walk_in",
          },
          { today: clock.today(), previous: isOpen ? on : null }
        )
      : [];
  };
  /** Who is in a room, by their name; null when it is empty or theirs. */
  const whoIsIn = (room: string, except: string): string | null =>
    (
      data.db
        .prepare(
          `SELECT g.first_name || ' ' || g.last_name AS name FROM accommodation_stay s
           JOIN accommodation_stay_guest g ON g.stay_id = s.id AND g.deleted_at IS NULL
           WHERE s.room_id = ? AND s.left_on IS NULL AND s.deleted_at IS NULL AND s.booking_room_id <> ?
           ORDER BY g.is_primary DESC, g.created_at LIMIT 1`
        )
        .get(room, except) as { name: string } | undefined
    )?.name ?? null;
  /** Refuses a room somebody has not left yet, even one who leaves today. */
  const refuseOccupied = (room: string, except: string): void => {
    const name = whoIsIn(room, except);
    if (name === null) return;
    const { code } = data.db
      .prepare("SELECT code FROM accommodation_room WHERE id = ?")
      .get(room) as { code: string };
    throw accommodationError(
      "CONFLICT",
      `${code} odasında ${name} var; önce çıkışını yapın.`,
      "room",
      { reason: "roomOccupied" }
    );
  };
  /** Those of the guests who are in another room too, by their number: "Ayşe Yılmaz, 308". */
  const elsewhere = (
    given: readonly GuestInput[],
    bookingRoom: string
  ): readonly string[] =>
    given.flatMap(({ firstName, idNo, isWithParent, lastName }) => {
      if (isWithParent || idNo === "") return [];
      const found = data.db
        .prepare(
          `SELECT m.code AS code FROM accommodation_stay s
           JOIN accommodation_stay_guest g ON g.stay_id = s.id AND g.deleted_at IS NULL
           JOIN accommodation_room m ON m.id = s.room_id
           WHERE s.left_on IS NULL AND s.deleted_at IS NULL AND s.booking_room_id <> ? AND g.id_no = ? LIMIT 1`
        )
        .get(bookingRoom, idNo) as { code: string } | undefined;
      return found === undefined
        ? []
        : [`${firstName} ${lastName}, ${found.code}`];
    });
  /** A check-in of today that can be taken back; refused when it cannot. */
  const needEntry = (bookingRoom: string) => {
    const row = bookings.needRoom(bookingRoom);
    const all = stays.list({
      where: "booking_room_id = ?",
      params: [bookingRoom],
    }) as StayRow[];
    const [stay] = all;
    if (
      row.status !== "in_house" ||
      stay === undefined ||
      stay.entered_on !== clock.today()
    )
      throw accommodationError(
        "WRONG_STATUS",
        "Yalnız bugün yapılan giriş geri alınır."
      );
    if (all.length > 1)
      throw accommodationError(
        "WRONG_STATUS",
        "Misafir başka odaya geçmiş; giriş geri alınmaz."
      );
    // They came for the night before, and that day's report says so.
    if (days.isClosed(row.arrival_on))
      throw accommodationError(
        "WRONG_STATUS",
        "Misafirin ilk gecesi kapatılmış; giriş geri alınmaz, çıkış yapın."
      );
    return { row, stay };
  };
  /** The rooms free for the nights a guest enters for, and what those nights come to. */
  const offerOf = (row: BookingRoomRow, choice: NightChoice) => {
    const { arrivalOn, departureOn } = choice;
    const today = clock.today();
    const ahead = {
      // Nobody is put in a room for a night that is over, the one just past aside.
      arrivalOn: choice.night === "tonight" ? today : days.previous().on,
      departureOn,
      except: row.id,
    };
    const rooms = freeRooms(row.room_type_id, ahead, house.planOf(ahead));
    const room =
      row.room_id !== null && rooms.includes(row.room_id)
        ? row.room_id
        : (rooms.find((one) => whoIsIn(one, row.id) === null) ??
          rooms[0] ??
          null);
    try {
      const { total } = bookings.planChange(row, {
        ...bookings.requestOf(row),
        arrivalOn,
        departureOn,
        room,
      });
      return { ...choice, rooms, total: total as number, why: null };
    } catch (error) {
      if (!(error instanceof EngineError)) throw error;
      return { ...choice, rooms, total: null, why: error.message };
    }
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
          const offers = choicesOf(row).map((choice) => offerOf(row, choice));
          const shown = (rooms: readonly string[]) =>
            rooms.map((room) => titleOf.get(room));
          return {
            bookingRoom: world.record(BOOKING_ROOM.id).get(bookingRoom),
            rooms: shown(free),
            /** The nights they may enter for, the rooms free for each and its price. */
            nights: offers.map((offer) => ({
              ...offer,
              rooms: shown(offer.rooms),
            })),
            usual: usualNight(offers, wallNow().slice(11))?.night ?? null,
            /** Why the night before is not among them, while it might be looked for. */
            whyNotPrevious: days.previous().why,
            /** How each of them stands, where the house has its rooms kept here. */
            states: keeping.isOn()
              ? Object.fromEntries(
                  [
                    ...new Set([
                      ...free,
                      ...offers.flatMap(({ rooms }) => rooms),
                    ]),
                    ...(row.room_id === null ? [] : [row.room_id]),
                  ].map((room) => [room, keeping.stateOf(room)])
                )
              : {},
            /** Who has not left a room yet, by the room. */
            occupants: Object.fromEntries(
              [
                ...new Set([
                  ...free,
                  ...offers.flatMap(({ rooms }) => rooms),
                  ...(row.room_id === null ? [] : [row.room_id]),
                ]),
              ].flatMap((room) => {
                const name = whoIsIn(room, row.id);
                return name === null ? [] : [[room, name]];
              })
            ),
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
            last: head.account_id === null ? null : lastTime(head.account_id),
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
          /** The night they enter for; null: the usual one at this hour. */
          night: z.enum(["previous", "tonight"]).nullable().default(null),
        }),
        undo: "Giriş yapıldı",
        run: ({ bookingRoom, room, guests: given, night }) => {
          const row = bookings.needRoom(bookingRoom);
          const today = clock.today();
          if (row.status !== "active")
            throw accommodationError(
              "WRONG_STATUS",
              "Bu oda için giriş yapılmış ya da rezervasyon kapanmış."
            );
          const choices = choicesOf(row);
          const chosen =
            night === null
              ? usualNight(choices, wallNow().slice(11))
              : choices.find((choice) => choice.night === night);
          if (chosen === undefined && choices.length > 0)
            throw accommodationError(
              "INVALID",
              night === "previous"
                ? (days.previous().why ?? "Önceki gece geçti; bu geceyi seçin.")
                : "Rezervasyon bu gece için değil; önce çıkış tarihini uzatın.",
              "night"
            );
          if (chosen === undefined)
            throw accommodationError(
              "INVALID",
              row.arrival_on > today
                ? "Giriş günü gelmedi; misafir erken geldiyse önce giriş tarihini değiştirin."
                : "Çıkış günü geçmiş; önce tarihleri değiştirin.",
              "bookingRoom"
            );
          refuseOccupied(room, row.id);
          refuseCrowd(row, given.length);
          refuseUnknown(given, (index) => `guests.${String(index)}.`);
          const patch = bookings.planChange(row, {
            ...bookings.requestOf(row),
            arrivalOn: chosen.arrivalOn,
            departureOn: chosen.departureOn,
            room,
          });
          const card = cardOf(row.booking_id, given[0] as GuestInput);
          // An agency's rooms go on its own account from the first night.
          if (bookings.need(row.booking_id).contract_id !== null)
            folios.ensure(row.booking_id);
          const stay = stays.insert({
            booking_room_id: row.id,
            room_id: room,
            entered_on: today,
            // The hour is the real one; the room is theirs from the night they enter for.
            night_from:
              chosen.night === "previous" ? days.previous().on : today,
            checked_in_at: new Date(clock.now()).toISOString(),
          })["id"] as string;
          given.forEach((guest, index) => {
            notice(
              addGuest({ id: stay, entered_on: today }, guest, {
                contact: contactOf(guest) ?? (index === 0 ? card : null),
                isPrimary: index === 0,
              }),
              "check_in"
            );
          });
          bookings.updateRoom(row, { ...patch, status: "in_house" });
          // Who comes later than their first night pays the nights that were kept for them.
          folios.postNights(bookings.needRoom(row.id));
          bookings.settle(row.booking_id);
          return { stay, elsewhere: elsewhere(given, row.id) };
        },
      }),
      // Pressed for the wrong guest or the wrong room: they never came in. Extras written on the
      // account since stay on it, for the booking is still there.
      "stays.checkIn.reverse": operation({
        input: z.object({ bookingRoom: id }),
        write: true,
        run: ({ bookingRoom }) => {
          const { row, stay } = needEntry(bookingRoom);
          let wasTold = false;
          for (const guest of guestsOf(stay.id)) {
            const guestId = guest["id"] as string;
            for (const told of notices.list({
              where: "stay_guest_id = ?",
              params: [guestId],
            })) {
              wasTold ||= told["status"] !== "pending";
              notices.remove(told["id"] as string, told["version"] as number);
            }
            guests.remove(guestId, guest["version"] as number);
          }
          stays.remove(stay.id, stay.version);
          folios.unpostNights(row);
          bookings.updateRoom(bookings.needRoom(row.id), {
            ...bookings.beforeEntry(row),
            status: "active",
          });
          bookings.settle(row.booking_id);
          return {
            /** The police were told of them already: what was entered there is taken back by hand. */
            wasTold,
          };
        },
      }),
      "stays.addGuest": operation({
        input: z.object({ stay: id, guest: guestInput }),
        undo: "Konaklayan eklendi",
        run: ({ stay, guest }) => {
          const open = needOpen(stay);
          refuseCrowd(
            bookings.needRoom(open.booking_room_id),
            guestsOf(stay).length + 1
          );
          refuseUnknown([guest], () => "guest.");
          const added = addGuest(open, guest, {
            contact: contactOf(guest),
            isPrimary: false,
          });
          notice(added, "check_in");
          return { id: added };
        },
      }),
      // Where a guest can move: the rooms free for the nights left, those that take them first.
      "stays.moveRoom.read": operation({
        input: z.object({ stay: id }),
        run: ({ stay }) => {
          const open = needOpen(stay);
          const row = bookings.needRoom(open.booking_room_id);
          const ahead = aheadOf(row);
          if (ahead.departureOn <= ahead.arrivalOn) return [];
          const plan = house.planOf(ahead);
          const people =
            row.adults + (JSON.parse(row.child_ages_json) as unknown[]).length;
          return (
            data.db
              .prepare(
                `SELECT m.id AS id, ${roomTitle("m")} AS title, m.room_type_id AS type, y.name AS type_name,
                   y.max_adults + y.max_children AS most
                 FROM accommodation_room m JOIN accommodation_room_type y ON y.id = m.room_type_id
                 WHERE m.deleted_at IS NULL AND m.sellable = 1 ORDER BY m.code_key`
              )
              .all() as {
              id: string;
              title: string;
              type: string;
              type_name: string;
              most: number;
            }[]
          )
            .filter(
              (room) =>
                room.id !== open.room_id &&
                roomConflicts(room.id, ahead, plan).length === 0 &&
                whoIsIn(room.id, row.id) === null
            )
            .map(({ most, type, ...room }) => ({
              ...room,
              isSameType: type === row.room_type_id,
              isSmall: most < people,
              state: keeping.isOn() ? keeping.stateOf(room.id) : "clean",
            }))
            .sort(
              (one, other) =>
                Number(one.isSmall) - Number(other.isSmall) ||
                Number(other.isSameType) - Number(one.isSameType)
            );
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
          refuseOccupied(room, row.id);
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
            night_from: today,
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
                entered_on: today,
              })["id"] as string,
              "room_change"
            );
          if (keeping.isOn()) keeping.vacated(open.room_id);
          bookings.updateRoom(row, patch);
          return { stay: next };
        },
      }),
      // What the check-out opens on: each account with the nights that will be written on it.
      "stays.checkOut.preview": operation({
        input: z.object({ stays: leaving }),
        run: ({ stays: left }) => {
          const rows = left.map((stay) =>
            bookings.needRoom(needOpen(stay).booking_room_id)
          );
          const due = folios.due(rows);
          const booking = rows[0]?.booking_id as string;
          const found = folios.ofBooking(booking);
          const others = bookings
            .rowsOf(booking)
            .filter((row) => !rows.some((one) => one.id === row.id));
          return {
            isLast: !others.some(({ status }) => status === "in_house"),
            isOver: !others.some(({ status }) =>
              ["in_house", "active"].includes(status)
            ),
            accounts: [
              // No account yet: the nights will open the booking's own.
              ...(due.has(null)
                ? [
                    {
                      id: null,
                      code: null,
                      title: bookings.need(booking).contact_name,
                      kind: "guest",
                      left: due.get(null) as number,
                    },
                  ]
                : []),
              ...found
                .filter(({ status }) => status === "open")
                .map((folio) => ({
                  id: folio.id as string | null,
                  code: folio.code as string | null,
                  title: folio.title,
                  kind: folio.kind as string,
                  left: balanceOf(folio) + (due.get(folio.id) ?? 0),
                })),
            ],
          };
        },
      }),
      "stays.checkOut": operation({
        // The rooms of one booking that leave together leave at once, paid for as they do.
        input: z.object({
          stays: leaving,
          payments: z
            .array(
              z.object({
                /** Null: the booking's own account. */
                folio: id.nullable().default(null),
                amount,
                method: z.enum(["cash", "card", "wire_transfer"], {
                  error: "Ödeme türünü seçin.",
                }),
              })
            )
            .max(20)
            .default([]),
          /** What is not paid now stays as the guest's debt. */
          asDebt: z.boolean().default(false),
          /** The guest's account closes with the booking, its invoice drafted. */
          withInvoice: z.boolean().default(false),
          accept,
        }),
        write: true,
        run: ({
          stays: left,
          payments: given,
          withInvoice,
          asDebt,
          accept: yes,
        }) => {
          for (const stay of left) {
            const open = needOpen(stay);
            stays.update(open.id, open.version, {
              left_on: clock.today(),
              checked_out_at: new Date(clock.now()).toISOString(),
            });
            for (const guest of guestsOf(open.id))
              notice(guest["id"] as string, "check_out");
            if (keeping.isOn()) keeping.vacated(open.room_id);
            folios.postNights(bookings.needRoom(open.booking_room_id), true);
            const row = bookings.needRoom(open.booking_room_id);
            bookings.updateRoom(row, { status: "checked_out" });
            bookings.settle(row.booking_id);
          }
          const { booking_id: booking } = bookings.needRoom(
            (stays.get(left[0] as string) as StayRow).booking_room_id
          );
          const papers = given.map(({ folio, amount: paid, method }) =>
            payments.collect(
              folio ?? folios.ensure(booking).id,
              paid,
              method,
              yes
            )
          );
          const rows = bookings.rowsOf(booking);
          const isLeft = (status: string): boolean =>
            rows.some((row) => row.status === status);
          if (isLeft("in_house")) return { papers, invoices: [] };
          const own = folios
            .ofBooking(booking)
            .filter(
              ({ kind, status }) => kind === "guest" && status === "open"
            );
          const isOver = !isLeft("active");
          const owing = own.find((folio) => {
            const balance = balanceOf(folio);
            return balance > 0 ? !asDebt : isOver && balance < 0;
          });
          if (owing !== undefined) {
            const balance = balanceOf(owing);
            throw accommodationError(
              "BLOCKED",
              balance > 0
                ? `Hesapta ${money(balance)} kalan var; tahsil edin ya da borç yazın.`
                : `Misafire ${money(-balance)} iade edilecek; önce hesabından iade edin.`,
              undefined,
              { reason: "openBalance", folio: owing.id, balance }
            );
          }
          if (!isOver) return { papers, invoices: [] };
          return {
            papers,
            invoices: own.flatMap(({ id: folio }) => {
              folios.close(folio, { asDebt, dueOn: null });
              const drafted = withInvoice ? invoicing.draft(folio) : null;
              return drafted === null ? [] : [drafted];
            }),
          };
        },
      }),
      // A guest who left by mistake, or came back for the night: today's check-out is taken back.
      "stays.checkOut.reverse": operation({
        input: z.object({ bookingRoom: id }),
        write: true,
        run: ({ bookingRoom }) => {
          const {
            folios: closed,
            isOversold,
            row,
            stay,
          } = returns.need(bookingRoom);
          for (const folio of closed) {
            invoicing.dropDraft(folio);
            folios.reopen(folio);
          }
          stays.update(stay.id, stay.version, {
            left_on: null,
            checked_out_at: null,
          });
          for (const guest of guestsOf(stay.id))
            for (const told of notices.list({
              where: "stay_guest_id = ? AND kind = 'check_out'",
              params: [guest["id"] as string],
            }))
              notices.remove(told["id"] as string, told["version"] as number);
          // They never left, whatever was sold meanwhile: the type is then sold twice, and says so.
          bookings.updateRoom(row, {
            status: "in_house",
            ...(isOversold && row.overbook_reason === ""
              ? { overbook_reason: "Çıkış geri alındı" }
              : {}),
          });
          bookings.settle(row.booking_id);
          followCard(data, "booking", row.booking_id);
        },
      }),
      // Who has breakfast in the house that morning, room by room.
      "stays.breakfast": operation({
        input: z.object({
          day: day.optional(),
          search: z.string().default(""),
          limit: z.number().int().min(1).optional(),
        }),
        // Everyone, whatever the list's limit: the kitchen misses nobody.
        run: ({ day: on = clock.today(), search }) => {
          const words = searchText(search).split(" ").filter(Boolean);
          const rows = breakfastOf(world, on).filter(({ name, room }) => {
            const text = searchText(`${room} ${name}`);
            return words.every((word) => text.includes(word));
          });
          return { rows, total: rows.length };
        },
      }),
      "stays.guest.identity": operation({
        input: z.object({ guest: id }),
        run: ({ guest }) => identityOf(needGuest(guest)),
      }),
      // A number read wrong at the desk: the register is put right, and as whole as at the check-in.
      "stays.guest.change": operation({
        input: z.object({ guest: id, ...correction }),
        undo: "Konaklayanın kimliği düzeltildi",
        run: ({ guest, ...patch }) => {
          const row = needGuest(guest);
          const next = { ...identityOf(row), ...given(patch) };
          refuseUnknown([next], () => "");
          guests.update(guest, row["version"] as number, identityColumns(next));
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
