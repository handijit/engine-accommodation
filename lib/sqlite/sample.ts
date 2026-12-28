import { addDays } from "@handijitcom/date";
import type { SampleScript } from "@handijitcom/engine-kit/sqlite";

type Values = Readonly<Record<string, unknown>>;
type SampleRow = { readonly id: string; readonly version: number } & Values;
/** What the engine's sample is told besides. */
type SampleExtra = {
  /** Nobody has opened the till yet: its past evenings are the sample's to write. */
  readonly isTillNew: () => boolean;
  /** The house has its rooms kept here: staff, tasks and what was left behind. */
  readonly isKept: () => boolean;
  /** The house takes the lists of sales channels. */
  readonly isChannelsOn: boolean;
  /** The desk writes down what is to be done, for a day. */
  readonly isReminding: boolean;
  /** The house sells through agencies too. */
  readonly isAgencyOn: () => boolean;
};
type Method = "card" | "cash" | "wire_transfer";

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
/** How the guests pay as they leave, in turn. */
const WAYS: readonly Method[] = ["card", "card", "cash", "wire_transfer"];
/** What the guests have besides their room, in turn, in liras with VAT. */
const EXTRAS = [
  { description: "Minibar", price: 180, vatRate: 2_000 },
  { description: "Çamaşır", price: 250, vatRate: 2_000 },
  { description: "Akşam yemeği", price: 650, vatRate: 1_000 },
] as const;
/** The evenings the till was counted, back from yesterday. */
const COUNTED_DAYS = 5;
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
const ACCOMMODATION_SAMPLE: SampleScript<SampleExtra> = (
  call,
  { isAgencyOn, isChannelsOn, isKept, isReminding, isTillNew, on, today }
) => {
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

  // A house that has a price list keeps it: the sample's bookings then say their own prices.
  const list = call<{ current: unknown; draft: unknown; history: unknown[] }>(
    "pricing.tariff.read"
  );
  const isPriced = list.draft !== null || list.history.length > 0;
  plan(-40, "09:00", () => {
    if (isPriced) return;
    const sold = new Map(rooms.map(({ type, price }) => [type, price]));
    const saved = call<SampleRow>("pricing.tariff.save", {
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
      revision: saved.id,
      version: saved.version,
    });
  });

  // Extras to pick from; one the house has a card of is written by its name instead.
  const known = new Set(
    call<{ rows: readonly SampleRow[] }>("pricing.extra:list", {
      limit: 200,
    }).rows.map(({ name }) => name)
  );
  const products = EXTRAS.map(({ description, price, vatRate }) =>
    known.has(description)
      ? null
      : add("pricing.extra", {
          name: description,
          sale_price: price * 10_000,
          vat_rate: vatRate,
        }).id
  );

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
        manual:
          isPriced && more["contract"] === undefined
            ? {
                total: roomAt(room).price * 100 * nights,
                reason: "Örnek fiyat",
              }
            : null,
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
  const extra = (booking: string, index: number): void => {
    const at = index % EXTRAS.length;
    const { price, ...line } = EXTRAS[at] as (typeof EXTRAS)[number];
    call("folio.post", {
      booking,
      ...line,
      product: products[at],
      unitPrice: price * 10_000,
    });
  };
  const issue = ({ id, version }: SampleRow): void => {
    call("billing.invoice.issue", { invoice: id, version });
  };
  /** The key back: what the guest still owes is paid as they leave, and their invoice cut. */
  const leave = (stay: string, method: Method): void => {
    const { accounts } = call<{
      accounts: { id: string | null; kind: string; left: number }[];
    }>("stays.checkOut.preview", { stays: [stay] });
    const { invoices } = call<{ invoices: SampleRow[] }>("stays.checkOut", {
      stays: [stay],
      payments: accounts
        .filter(({ kind, left }) => kind === "guest" && left > 0)
        .map(({ id, left }) => ({ folio: id, amount: left, method })),
      withInvoice: true,
    });
    invoices.forEach(issue);
  };
  let left = 0;
  /** A stay that began; it ended on its last day unless the guest is still in. */
  const lived = (
    stay: Stay,
    isOver: boolean,
    /** Sold by the agency's contract, or its rooms paid by the agency without one. */
    agency?: { readonly account: string; readonly contract: string | null }
  ): void => {
    plan(stay.from - 5, "11:00", () => {
      const { id, name } = book(
        [stay],
        agency === undefined || agency.contract === null
          ? {}
          : { contract: agency.contract, voucherNo: `ORN-${String(count + 1)}` }
      );
      if (agency !== undefined && agency.contract === null)
        call("folio.route", {
          booking: id,
          kind: "room",
          guest: agency.account,
        });
      let entered = "";
      plan(stay.from, "15:00", () => {
        entered = enter(id, name, stay.room);
        if (stay.room % 3 === 0) extra(id, stay.room / 3);
      });
      if (isOver)
        plan(stay.from + stay.nights, "10:30", () => {
          leave(entered, WAYS[left % WAYS.length] as Method);
          left += 1;
          if (agency === undefined) return;
          const [, folio] = call<SampleRow[]>("folio.ofBooking", {
            booking: id,
          });
          const { invoice } = call<{ invoice: SampleRow }>("folio.close", {
            folio: (folio as SampleRow).id,
            dueOn: day(stay.from + stay.nights + 14),
          });
          issue(invoice);
        });
    });
  };

  const card = (name: string, kind: string, index: number): SampleRow =>
    add("party.account", {
      name,
      kind,
      phone: `0555 000 9${String(index)} 00`,
    });
  const agency = card("Örnek Tur", "agency", 0);
  const company = card("Örnek Mühendislik", "company", 1);

  // A hotel has a contract with it: a tenth under its own prices, two rooms of each large type.
  const contract = isAgencyOn()
    ? add("agency.contract", {
        account: agency.id,
        name: "Örnek kontrat",
        starts_on: day(-40),
        ends_on: day(200),
      }).id
    : null;
  if (contract !== null)
    plan(-39, "09:30", () => {
      const sold = new Map(rooms.map(({ type, price }) => [type, price]));
      const saved = call<SampleRow>("pricing.tariff.save", {
        contract,
        effectiveFrom: day(-40),
        version: null,
        lines: [...sold].map(([roomTypeId, price]) => ({
          roomTypeId,
          board: "BB",
          season: null,
          price: price * 90,
          weekend: null,
          single: null,
          extra: 80_000,
          minNights: 1,
        })),
      });
      call("pricing.tariff.publish", {
        revision: saved.id,
        version: saved.version,
      });
      call("agency.contract.activate", { contract });
      for (const type of [...sold.keys()].slice(0, 2))
        call("agency.allotment.setRange", {
          contract,
          roomType: type,
          from: day(-40),
          to: day(90),
          rooms: 2,
        });
    });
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
      true,
      // Two came through the agency: one of its accounts is past its day.
      index === 4 || index === 27 ? { account: agency.id, contract } : undefined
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
      {
        contactName: company["name"],
        groupName: "Bayi toplantısı",
        guest: company.id,
      }
    );
    for (let index = 0; index < 8; index += 1) {
      const { id } = book([
        {
          room: index,
          from: 8 + index * 2,
          nights: 2 + (index % 4),
          isRoomLeft: index % 3 === 0,
        },
      ]);
      // Two of those that did not are to be asked about it: one today, one in three days.
      if (isReminding && (index === 1 || index === 3))
        call("messaging.task.add", {
          of: { booking: id },
          title: index === 1 ? "Kapora dekontunu iste" : "Geliş saatini sor",
          dueDate: day(index === 1 ? 0 : 3),
        });
      // Half of them sent a kapora; the last one brings it today.
      if (index % 2 === 0)
        plan(index === 6 ? 0 : -2, "08:30", () =>
          call("billing.collect", {
            booking: id,
            amount: 200_000,
            method: index === 6 ? "cash" : "wire_transfer",
          })
        );
    }
  });
  // Options: one ran out yesterday, two still wait.
  plan(-2, "16:00", () => {
    for (const [index, until] of [-1, 1, 2].entries())
      book([{ room: 18, from: 5 + index * 5, nights: 3 }], {
        optionUntil: `${day(until)}T18:00`,
      });
  });
  // A site's list: two came by it, whose guests pay at the house.
  if (isChannelsOn)
    plan(-1, "11:00", () => {
      const channel = add("channels.channel", { name: "Örnek Kanal" }).id;
      const listed = [
        ["K-104512", "Pelin Sönmez", 20, 4],
        ["K-104530", "Cem Uçar", 21, 12],
      ] as const;
      call("channels.import.commit", {
        channel,
        fileName: "ornek-liste.xlsx",
        rows: listed.map(([number, name, room, from]) => [
          number,
          name,
          day(from),
          day(from + 2),
          "Örnek oda",
          roomAt(room).price * 2,
        ]),
        mapping: {
          reference: 0,
          name: 1,
          arrival: 2,
          departure: 3,
          roomType: 4,
          price: 5,
        },
        types: { "Örnek oda": roomAt(20).type },
        picked: listed.map(([number]) => number),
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
    if (isKept())
      call("housekeeping.fault", {
        room: roomAt(22).id,
        note: "Klima arızası",
        until: day(3),
      });
    else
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
  // What the house spent.
  for (const [offset, category, amount, note] of [
    [-20, "Personel", 45_000, "Kat görevlisi"],
    [-14, "Elektrik, su, doğal gaz", 18_400, "Elektrik"],
    [-9, "Temizlik ve çamaşır", 6_200, "Çamaşırhane"],
    [-4, "Mutfak ve kahvaltı", 8_750, "Kahvaltılık"],
    [-1, "Mutfak ve kahvaltı", 3_100, "Kahvaltılık"],
  ] as const)
    plan(offset, "17:00", () =>
      call("billing.book.add", {
        kind: "expense",
        category,
        amount: amount * 100,
        method: "wire_transfer",
        note,
      })
    );
  for (let offset = -24; offset < 0; offset += 1) tell(offset);
  if (isKept()) {
    const [first, second, third] = [
      ["Fatma Güneş", "Kat görevlisi"],
      ["Selma Bulut", "Kat görevlisi"],
      ["İsmail Tekin", "Kat görevlisi"],
      ["Cansu Yavuz", "Resepsiyon görevlisi"],
    ].map(([name, title], index) =>
      add("staff.employee", {
        name,
        title,
        phone: `0555 000 8${String(index)} 00`,
        hired_on: day(-400 + index * 90),
      })
    ) as [SampleRow, SampleRow, SampleRow, SampleRow];
    const own = new Set(rooms.map(({ id }) => id));
    /** The sample's rooms with something to do in them. */
    const waiting = (): SampleRow[] =>
      call<{ rows: readonly SampleRow[] }>(
        "housekeeping.board",
        {}
      ).rows.filter(
        ({ id, state, task }) =>
          own.has(id) && task !== null && state !== "out_of_order"
      );
    const mark = (status: string, marked: readonly SampleRow[]): void => {
      if (marked.length > 0)
        call("housekeeping.setStatus", {
          rooms: marked.map(({ id }) => id),
          status,
        });
    };
    for (let offset = -24; offset < 0; offset += 1)
      plan(offset, "20:30", () => mark("clean", waiting()));
    // This morning: who sleeps where is shared out, a room is done, another waits for a look.
    plan(0, "08:00", () => {
      // The room of one who comes today is not ready yet.
      call("housekeeping.setStatus", {
        rooms: [roomAt(10).id],
        status: "dirty",
      });
      call("housekeeping.plan");
      const list = waiting();
      for (const [index, { id }] of list.entries())
        call("housekeeping.assign", {
          room: id,
          staff: [first, second, third][Math.floor((index * 3) / list.length)]
            ?.id,
        });
      const done = list.filter(({ task }) => task === "stayover");
      mark("clean", done.slice(0, 1));
      mark("inspect", done.slice(1, 2));
    });
    for (const [offset, room, description, to] of [
      [-16, 4, "Siyah deri cüzdan", "Zeynep Demir"],
      [-8, 7, "Beyaz telefon şarj aleti", null],
      [-3, 2, "Çocuk montu, lacivert", null],
    ] as const)
      plan(offset, "11:30", () => {
        const item = add("housekeeping.lost-item", {
          description,
          found_on: day(offset),
          room: roomAt(room).id,
          found_by: first["name"],
        });
        if (to !== null)
          plan(offset + 2, "16:30", () =>
            call("housekeeping.lostItem.close", {
              item: item.id,
              outcome: "returned",
              to,
            })
          );
      });
  }
  // A till the house opened itself is left as it is.
  if (isTillNew())
    for (let ago = COUNTED_DAYS; ago > 0; ago -= 1)
      plan(-ago, "21:30", () => {
        const { tills } = call<{
          tills: {
            summary: { session: SampleRow; expected: number };
            comparisons: { label: string; expected: number }[];
          }[];
        }>("treasury.session.read");
        call("treasury.session.close", {
          counts: tills.map(({ comparisons, summary }) => ({
            sessionId: summary.session.id,
            counted: summary.expected,
            comparisons: comparisons.map((card) => ({
              ...card,
              reported: card.expected,
            })),
          })),
        });
      });

  // The oldest first, so that the numbers go by the days; a step may plan later ones.
  while (steps.length > 0) {
    steps.sort(
      (left, right) =>
        left.day - right.day || left.time.localeCompare(right.time)
    );
    const { day: offset, time, work } = steps.shift() as (typeof steps)[number];
    // Without a time today's are done by now, however early the sample is loaded.
    on(day(offset), work, offset === 0 ? undefined : time);
  }
};

export type { SampleExtra };
export { ACCOMMODATION_SAMPLE };
