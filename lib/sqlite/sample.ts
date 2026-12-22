import { addDays } from "@handijitcom/date";
import type { SampleScript } from "@handijitcom/engine-kit/sqlite";

type Values = Readonly<Record<string, unknown>>;
type SampleRow = { readonly id: string; readonly version: number } & Values;

const TYPES = [
  { code: "STD", name: "Standart", adults: 2, children: 1, price: 3_200 },
  { code: "DLX", name: "Deluxe", adults: 3, children: 1, price: 4_100 },
  { code: "AIL", name: "Aile", adults: 4, children: 2, price: 5_400 },
  { code: "SUI", name: "Süit", adults: 3, children: 2, price: 7_500 },
] as const;
/** The type of each of the hotel's 24 rooms, eight on a floor. */
const FLOOR = [0, 0, 0, 0, 1, 1, 2, 3] as const;
const PEOPLE = [
  "Ayşe Yılmaz",
  "Mehmet Kaya",
  "Zeynep Demir",
  "Emre Çelik",
  "Elif Şahin",
  "Burak Aydın",
  "Derya Koç",
  "Onur Arslan",
  "Seda Kurt",
  "Tolga Özkan",
  "Hatice Polat",
  "Kerem Doğan",
  "Gizem Aslan",
  "Murat Yıldız",
  "Sevgi Acar",
  "Hakan Erdem",
] as const;
const CHANNELS = ["phone", "online", "message", "phone"] as const;
/** The rooms whose stays go round; the rest are out of sale now and then. */
const ROUND = 20;

/** A T.C. number that passes its check, out of nine digits. */
const nationalId = (nine: number): string => {
  const digits = Array.from(String(nine), Number);
  const sum = (from: number): number =>
    digits.reduce(
      (total, digit, index) => (index % 2 === from ? total + digit : total),
      0
    );
  const tenth = (((sum(0) * 7 - sum(1)) % 10) + 10) % 10;
  const eleventh = (sum(0) + sum(1) + tenth) % 10;
  return `${String(nine)}${String(tenth)}${String(eleventh)}`;
};

type Stay = {
  readonly from: number;
  readonly nights: number;
  /** The room's place in the house. */
  readonly room: number;
  /** Not given a room yet. */
  readonly isRoomLeft?: boolean;
};

/**
 * The engine's sample (engine document section 10): a house of 24 rooms and 60 bookings, past, in
 * the house, coming, waiting on an option, cancelled and not shown up. A house that sells its
 * rooms by name has the same rooms without types.
 */
const ACCOMMODATION_SAMPLE: SampleScript = (call, { on, today }) => {
  const day = (offset: number): string => addDays(today, offset);
  const add = (channel: string, values: Values): SampleRow =>
    call<{ row: SampleRow }>(`${channel}:save`, values).row;
  const steps: { day: number; time: string; work: () => void }[] = [];
  /** Remembers what is done that many days from today, at a time of that day. */
  const plan = (offset: number, time: string, work: () => void): void => {
    steps.push({ day: offset, time, work });
  };

  const isByRoom =
    call<Record<string, { readonly value: unknown }>>("core.settings.get", {
      keys: ["core.sellBy"],
    })["core.sellBy"]?.value === "room";
  const types = isByRoom
    ? []
    : TYPES.map(({ code, name, adults, children }) =>
        add("rooms.room-type", {
          code,
          name,
          base_adults: 2,
          max_adults: adults,
          max_children: children,
        })
      );
  const rooms = Array.from({ length: FLOOR.length * 3 }, (_, index) => {
    const floor = Math.floor(index / FLOOR.length) + 1;
    const kind = FLOOR[index % FLOOR.length] as number;
    const { adults, children, name, price } = TYPES[
      kind
    ] as (typeof TYPES)[number];
    const code = `${String(floor)}0${String((index % FLOOR.length) + 1)}`;
    const row = add("rooms.room", {
      code,
      floor: String(floor),
      ...(isByRoom
        ? {
            name: `${name} ${code}`,
            base_adults: 2,
            max_adults: adults,
            max_children: children,
          }
        : { room_type: (types[kind] as SampleRow).id }),
    });
    return { id: row.id, type: String(row["room_type"]), price };
  });
  const roomAt = (index: number): (typeof rooms)[number] =>
    rooms[index] as (typeof rooms)[number];

  plan(-40, "09:00", () => {
    const sold = new Map(rooms.map(({ type, price }) => [type, price]));
    const list = call<SampleRow>("pricing.tariff.save", {
      effectiveFrom: day(-40),
      version: null,
      lines: [...sold].map(([roomTypeId, price]) => ({
        roomTypeId,
        board: "BB",
        season: null,
        price: price * 100,
        weekend: Math.round(price * 1.2) * 100,
        single: Math.round(price * 0.8) * 100,
        extra: 90_000,
        minNights: 1,
      })),
    });
    call("pricing.tariff.publish", {
      revision: list.id,
      version: list.version,
    });
  });

  let count = 0;
  const book = (
    stays: readonly Stay[],
    more: Values = {}
  ): { id: string; name: string } => {
    const index = count;
    count += 1;
    const name = PEOPLE[index % PEOPLE.length] as string;
    const { id } = call<SampleRow>("bookings.create", {
      contactName: name,
      phone: `0555 000 ${String(10 + (index % PEOPLE.length))} 00`,
      channel: CHANNELS[index % CHANNELS.length],
      rooms: stays.map(({ from, isRoomLeft = false, nights, room }) => ({
        roomType: roomAt(room).type,
        // A room sold by its name is known from the start.
        room: isRoomLeft && !isByRoom ? null : roomAt(room).id,
        arrivalOn: day(from),
        departureOn: day(from + nights),
        adults: 1 + (index % 2),
        board: "BB",
      })),
      ...more,
    });
    return { id, name };
  };
  const enter = (booking: string, name: string, room: number): string => {
    const [bookingRoom] = call<{ rooms: readonly SampleRow[] }>(
      "bookings.detail",
      { booking }
    ).rooms;
    const [firstName, lastName] = name.split(" ");
    return call<{ stay: string }>("stays.checkIn", {
      bookingRoom: (bookingRoom as SampleRow).id,
      room: roomAt(room).id,
      guests: [
        {
          firstName,
          lastName,
          nationality: "TR",
          idKind: "tckn",
          idNo: nationalId(100_000_000 + PEOPLE.indexOf(name as "Ayşe Yılmaz")),
        },
      ],
    }).stay;
  };
  /** What the day's comings and goings leave to be told is marked in the evening. */
  const tell = (offset: number): void =>
    plan(offset, "21:00", () => {
      const waiting = call<{ rows: readonly SampleRow[] }>(
        "stays.notice:list",
        { filters: { open: true }, limit: 100 }
      ).rows;
      if (waiting.length > 0)
        call("stays.notice.markManual", {
          notices: waiting.map(({ id }) => id),
        });
    });
  /** A stay that began; it ended on its last day unless the guest is still in. */
  const lived = (stay: Stay, isOver: boolean): void => {
    plan(stay.from - 5, "11:00", () => {
      const { id, name } = book([stay]);
      let entered = "";
      plan(stay.from, "15:00", () => {
        entered = enter(id, name, stay.room);
      });
      if (isOver)
        plan(stay.from + stay.nights, "10:30", () => {
          call("stays.checkOut", { stays: [entered] });
        });
    });
  };

  // Gone: thirty, two after one another in most rooms.
  for (let index = 0; index < 30; index += 1)
    lived(
      index < ROUND
        ? { room: index, from: -24 + (index % 5), nights: 2 + (index % 3) }
        : {
            room: index - ROUND,
            from: -12 + (index % 5),
            nights: 2 + (index % 4),
          },
      true
    );
  // In the house: two leave today, one should have left yesterday.
  for (let room = 0; room < 9; room += 1) {
    const from = -1 - (room % 3);
    lived(
      { room, from, nights: -from + (room < 2 ? 0 : (room % 4) + 1) },
      false
    );
  }
  lived({ room: 9, from: -4, nights: 3 }, false);
  // Expected yesterday, and today.
  plan(-6, "12:00", () => {
    book([{ room: 13, from: -1, nights: 3 }]);
    for (const room of [10, 11, 12])
      book([{ room, from: 0, nights: 1 + (room % 3) }]);
    book([{ room: 14, from: 0, nights: 2, isRoomLeft: true }]);
  });
  // Coming, one of them a company's three rooms.
  plan(-3, "14:00", () => {
    book(
      [15, 16, 17].map((room) => ({ room, from: 6, nights: 3 })),
      { contactName: "Örnek Mühendislik", groupName: "Bayi toplantısı" }
    );
    for (let index = 0; index < 8; index += 1)
      book([
        {
          room: index,
          from: 8 + index * 2,
          nights: 2 + (index % 4),
          isRoomLeft: index % 3 === 0,
        },
      ]);
  });
  // Options: one ran out yesterday, two still wait.
  plan(-2, "16:00", () => {
    for (const [index, until] of [-1, 1, 2].entries())
      book([{ room: 18, from: 5 + index * 5, nights: 3 }], {
        optionUntil: `${day(until)}T18:00`,
      });
  });
  plan(-15, "10:00", () => {
    const missed = book([{ room: 19, from: -3, nights: 2 }]);
    plan(-2, "09:00", () => call("bookings.noShow", { booking: missed.id }));
    for (const from of [3, 10]) {
      const { id } = book([{ room: 19, from, nights: 2 }]);
      plan(-7, "13:00", () =>
        call("bookings.cancel", { booking: id, reason: "Planı değişti" })
      );
    }
  });
  plan(-1, "10:00", () => {
    add("rooms.block", {
      room: roomAt(22).id,
      starts_on: day(-1),
      ends_on: day(3),
      block_kind: "out_of_order",
      reason: "Klima arızası",
    });
    add("rooms.block", {
      room: roomAt(23).id,
      starts_on: day(7),
      ends_on: day(10),
      block_kind: "maintenance",
      reason: "Boya",
    });
  });
  for (let offset = -24; offset < 0; offset += 1) tell(offset);

  // The oldest first, so that the numbers go by the days; a step may plan later ones.
  while (steps.length > 0) {
    steps.sort(
      (left, right) =>
        left.day - right.day || left.time.localeCompare(right.time)
    );
    const { day: offset, time, work } = steps.shift() as (typeof steps)[number];
    on(day(offset), work, time);
  }
};

export { ACCOMMODATION_SAMPLE };
