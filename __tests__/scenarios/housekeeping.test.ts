import {
  defineAccommodationProgram,
  MODULE_LIST,
  shareTasks,
} from "@handijitcom/engine-accommodation";
import { describe, expect, it } from "vitest";

import { DAY, on, smallHotel } from "../support/house";
import type { House, Row, Values } from "../support/house";

type Hotel = ReturnType<typeof smallHotel>;
type BoardRow = Values & { readonly id: string; readonly title: string };

const board = (house: House, search = ""): BoardRow[] =>
  house.call<{ rows: BoardRow[] }>("housekeeping.board", { search }).rows;
const stand = (house: House, room: Row): BoardRow =>
  board(house).find(({ id }) => id === room.id) as BoardRow;
const mark = (house: House, room: Row, status: string): void => {
  house.call("housekeeping.setStatus", { rooms: [room.id], status });
};
const keeper = (house: House, name: string, more: Values = {}): Row =>
  house.add("staff.employee", { name, title: "Kat görevlisi", ...more });
/** A guest in the first room, for so many nights. */
const guestIn = (house: Hotel, nights: number, room = house.rooms[0]) => {
  const booking = house.book([house.want(house.standard, 0, nights)]);
  return { booking, stay: house.checkIn(booking, room) };
};

describe("the rooms' keeping (S01, G8)", () => {
  it("a room given back is dirty, cleaned, looked at and ready", () => {
    const house = smallHotel();
    const [room] = house.rooms;
    expect(stand(house, room)).toMatchObject({ state: "clean", task: null });
    const { stay } = guestIn(house, 1);
    house.days(1);
    expect(house.call("housekeeping.plan")).toEqual({ tasks: 1 });
    // Once a day, however often the program opens.
    expect(house.call("housekeeping.plan")).toEqual({ tasks: 0 });
    expect(stand(house, room)).toMatchObject({
      state: "dirty",
      task: "departure",
      departure_on: on(1),
    });
    house.checkOut([stay]);
    expect(stand(house, room)).toMatchObject({
      state: "dirty",
      task: "departure",
      guest: null,
    });
    mark(house, room, "inspect");
    expect(stand(house, room)).toMatchObject({
      state: "inspect",
      task: "inspect",
    });
    // Looked at and not good: it is cleaned again.
    mark(house, room, "dirty");
    expect(stand(house, room)).toMatchObject({
      state: "dirty",
      task: "departure",
    });
    mark(house, room, "inspect");
    mark(house, room, "clean");
    expect(stand(house, room)).toMatchObject({ state: "clean", task: null });
    house.engine().undo.undo();
    expect(stand(house, room)["state"]).toBe("inspect");
  });

  it("a room slept in is made up every morning; what was left goes on the next day", () => {
    const house = smallHotel();
    const [room, other] = house.rooms;
    guestIn(house, 5);
    guestIn(house, 1, house.rooms[2]);
    house.days(1);
    house.call("housekeeping.plan");
    const sheet = house.call<{ html: string }>("outputs.render", {
      output: "hk-list",
      record: "none",
    }).html;
    expect(sheet).toContain("İçeride");
    expect(sheet).toContain("Bugün çıkıyor");
    const [leaving] = house.list("bookings.booking", { search: "Misafir 3" })
      .rows as [Row];
    house.checkOut([house.firstRoom(leaving).stay as string]);
    mark(house, house.rooms[2], "clean");
    expect(stand(house, room)).toMatchObject({
      state: "dirty",
      task: "stayover",
    });
    mark(house, room, "clean");
    mark(house, other, "dirty");
    house.days(1);
    expect(house.call("housekeeping.plan")).toEqual({ tasks: 2 });
    expect(stand(house, other)["task"]).toBe("departure");
    mark(house, other, "inspect");
    house.days(1);
    house.call("housekeeping.plan");
    expect(stand(house, other)["task"]).toBe("inspect");
    // A guest who moves leaves the old room to be cleaned.
    const [open] = house.detail(
      house.list("bookings.booking").rows[0] as Row
    ).rooms;
    mark(house, room, "clean");
    house.call("stays.moveRoom", {
      stay: open?.stay,
      room: house.rooms[2].id,
      reason: "Gürültü",
    });
    expect(stand(house, room)).toMatchObject({
      state: "dirty",
      task: "departure",
    });
    expect(stand(house, house.rooms[2])["guest"]).not.toBeNull();
  });

  it("gives the rooms out evenly, and again when somebody is missing", () => {
    const house = smallHotel();
    const all = [...house.rooms, house.big];
    all.forEach((room) => mark(house, room, "dirty"));
    const [ayla, nur] = [keeper(house, "Ayla"), keeper(house, "Nur")];
    const share = (input: Values) =>
      house.call("housekeeping.distribute", input);
    house.call("housekeeping.assign", { room: all[0]?.id, staff: ayla.id });
    expect(share({ staff: [ayla.id, nur.id] })).toEqual({ assigned: 3 });
    const given = () =>
      board(house).map(({ staff_name: name, title }) => [title, name]);
    expect(given()).toEqual([
      ["101", "Ayla"],
      ["102", "Ayla"],
      ["103", "Nur"],
      ["201", "Nur"],
    ]);
    expect(share({ staff: [ayla.id] })).toEqual({ assigned: 0 });
    expect(share({ staff: [nur.id], again: true })).toEqual({ assigned: 4 });
    expect(new Set(given().map(([, name]) => name))).toEqual(new Set(["Nur"]));
    expect(board(house, "nur 10").map(({ title }) => title)).toEqual([
      "101",
      "102",
      "103",
    ]);
    house.call("housekeeping.assign", { room: all[0]?.id, staff: null });
    expect(stand(house, all[0] as Row)["staff"]).toBeNull();
    const sheet = (staff: string) =>
      house.call<{ html: string }>("outputs.render", {
        output: "hk-list",
        record: staff,
      }).html;
    expect(sheet(nur.id)).toContain("Görevli: <strong>Nur</strong>");
    expect(sheet("none")).toContain("Dağıtılmadı");
  });

  it("refuses who does not keep rooms, and a room with nothing to do", () => {
    const house = smallHotel();
    const [room] = house.rooms;
    const desk = keeper(house, "Can", { title: "Resepsiyon görevlisi" });
    const gone = keeper(house, "Eski", { active: false });
    mark(house, room, "dirty");
    for (const { id } of [desk, gone])
      expect(
        house.issue("housekeeping.distribute", { staff: [id] }).message
      ).toBe("Yalnız çalışan bir kat görevlisi seçilir.");
    expect(
      house.issue("housekeeping.assign", {
        room: house.rooms[1].id,
        staff: null,
      }).message
    ).toBe("Bu odada bekleyen görev yok.");
    expect(
      house.issue("housekeeping.setStatus", { rooms: ["yok"], status: "clean" })
        .code
    ).toBe("NOT_FOUND");
  });

  it("a broken room is not sold until the day given, or until it is mended", () => {
    const house = smallHotel();
    const [room, other, third] = house.rooms;
    const fault = (one: Row, until: string | null) => ({
      room: one.id,
      note: "Klima çalışmıyor",
      until,
    });
    const blocks = () => house.list("rooms.block").rows;
    mark(house, room, "dirty");
    house.call("housekeeping.fault", fault(room, on(5)));
    expect(stand(house, room)).toMatchObject({
      state: "out_of_order",
      task: "fault",
      note: "Klima çalışmıyor",
      closed_until: on(5),
    });
    expect(blocks()).toMatchObject([{ starts_on: DAY, ends_on: on(5) }]);
    expect(
      house.issue("housekeeping.fault", fault(room, null)).message
    ).toContain("açık arıza");
    expect(house.issue("housekeeping.fault", fault(other, DAY)).fields).toEqual(
      [{ field: "until", message: "Yeniden açılış bugünden sonra olmalı." }]
    );
    // Mended the day it broke: as if it was never closed.
    mark(house, room, "clean");
    expect(blocks()).toEqual([]);
    house.call("housekeeping.fault", fault(room, on(5)));
    house.days(2);
    expect(house.call("housekeeping.plan")).toEqual({ tasks: 0 });
    mark(house, room, "dirty");
    expect(blocks()).toMatchObject([{ starts_on: DAY, ends_on: on(2) }]);
    // A room with a guest in it is broken and still theirs.
    const booking = house.book([house.want(house.standard, 2, 2)]);
    const stay = house.checkIn(booking, other);
    expect(house.issue("housekeeping.fault", fault(other, on(6))).code).toBe(
      "CONFLICT"
    );
    house.call("housekeeping.fault", fault(other, null));
    house.days(2);
    house.checkOut([stay]);
    expect(stand(house, other)["state"]).toBe("out_of_order");
    expect(stand(house, third)["state"]).toBe("clean");
  });

  it("says on Bugün and at the check-in that a room is not ready", () => {
    const house = smallHotel();
    const [room] = house.rooms;
    const booking = house.book([
      house.want(house.standard, 0, 2, { room: room.id }),
    ]);
    const waits = () =>
      house.today().items.filter(({ group }) => group === "not-ready");
    expect(waits()).toEqual([]);
    mark(house, room, "dirty");
    expect(waits()).toMatchObject([
      { text: "Oda 101: kirli; misafiri bugün geliyor." },
    ]);
    const { states } = house.call<{ states: Values }>("stays.checkIn.read", {
      bookingRoom: house.firstRoom(booking).id,
    });
    expect(states).toMatchObject({
      [room.id]: "dirty",
      [house.rooms[1].id]: "clean",
    });
    expect(stand(house, room)["arrival"]).toBe("Misafir 1");
    expect(
      house.call<{ html: string }>("outputs.render", {
        output: "hk-list",
        record: "none",
      }).html
    ).toContain("Bugün misafir geliyor");
    // It is told, not refused.
    const stay = house.checkIn(booking, room, [
      house.person(),
      { ...house.person("Can Yılmaz"), idNo: "", isWithParent: true },
    ]);
    const list = house.call<{ html: string }>("outputs.render", {
      output: "guest-list",
      record: DAY,
    }).html;
    expect(list).toContain("Veli ile");
    expect(list).toContain("T.C.");
    expect(stay).not.toBe("");
  });

  it("is not a guesthouse's, nor a program's without the module", () => {
    const small = smallHotel({
      program: defineAccommodationProgram({
        id: "deneme",
        name: "Deneme",
        glyph: "program-frame",
        modules: MODULE_LIST.filter((module) => module !== "housekeeping"),
      }),
    });
    const { stay } = guestIn(small, 1);
    expect(
      small.call<{ states: Values }>("stays.checkIn.read", {
        bookingRoom: small.firstRoom(
          small.book([small.want(small.standard, 0, 1)])
        ).id,
      }).states
    ).toEqual({});
    const moved = small.call<{ stay: string }>("stays.moveRoom", {
      stay,
      room: small.rooms[1].id,
      reason: "Gürültü",
    }).stay;
    small.days(1);
    small.checkOut([moved]);
    expect(
      small.today().items.filter(({ group }) => group === "not-ready")
    ).toEqual([]);
    const house = smallHotel();
    house.engine().settings.save("core.businessType", "guesthouse");
    const { booking, stay: other } = guestIn(house, 1);
    expect(house.call("housekeeping.plan")).toEqual({ tasks: 0 });
    house.days(1);
    house.checkOut([other]);
    expect(stand(house, house.rooms[0])["state"]).toBe("clean");
    expect(house.detail(booking).rooms).toHaveLength(1);
  });
});

it("shares the tasks so that nobody has two more than another", () => {
  const share = (tasks: number, has: readonly number[]) => {
    const staff = has.map((count, index) => ({
      id: String(index),
      has: count,
    }));
    const given = shareTasks(
      Array.from({ length: tasks }, (_, index) => `t${String(index)}`),
      staff
    );
    return [...given.values()].join("");
  };
  expect(share(7, [0, 0, 0])).toBe("0001122");
  expect(share(3, [2, 0])).toBe("011");
  expect(share(0, [1])).toBe("");
});

describe("what a guest left behind", () => {
  it("is kept until it is handed over, with its paper", () => {
    const house = smallHotel();
    const item = (more: Values) => ({
      description: "Siyah cüzdan",
      found_on: DAY,
      ...more,
    });
    expect(house.issue("housekeeping.lost-item:save", item({})).message).toBe(
      "Odayı seçin ya da nerede bulunduğunu yazın."
    );
    const first = house.add(
      "housekeeping.lost-item",
      item({ room: house.rooms[0].id, place: "banyo" })
    );
    const second = house.add("housekeeping.lost-item", item({ place: "Lobi" }));
    expect(first).toMatchObject({ code: "KE-00001", where: "Oda 101, banyo" });
    expect(second["where"]).toBe("Lobi");
    const close = (one: Row, outcome: string, to = "") => ({
      item: one.id,
      outcome,
      to,
    });
    const channel = "housekeeping.lostItem.close";
    const paper = { output: "lost-item", record: first.id };
    expect(house.issue("outputs.render", paper).code).toBe("WRONG_STATUS");
    expect(
      house.issue(channel, close(first, "returned")).fields[0]?.message
    ).toBe("Teslim alanın adını yazın.");
    house.change("housekeeping.lost-item", first, { found_by: "Ayla" });
    house.call(channel, close(first, "returned", "Zeynep Demir"));
    expect(house.get("housekeeping.lost-item", first.id)).toMatchObject({
      state: "returned",
      returned_to: "Zeynep Demir",
      closed_on: DAY,
      found_by: "Ayla",
    });
    expect(
      house.call<{ fileName: object }>("outputs.render", paper).fileName
    ).toEqual({
      of: "Zeynep Demir",
      document: "Bulunan eşya teslim tutanağı",
      detail: "KE-00001",
    });
    expect(
      house.call<{ html: string }>("outputs.render", paper).html
    ).toContain(
      "bulunan <strong>Siyah cüzdan</strong> (bulunduğu yer: Oda 101, banyo)"
    );
    expect(house.issue(channel, close(first, "disposed")).code).toBe(
      "WRONG_STATUS"
    );
    expect(
      house.issue("housekeeping.lost-item:save", {
        id: first.id,
        version: house.get("housekeeping.lost-item", first.id).version,
        description: "Başka",
      }).code
    ).toBe("WRONG_STATUS");
    expect(house.remove("housekeeping.lost-item", first)).toBe("WRONG_STATUS");
    expect(
      house.issue(channel, { ...close(first, "disposed"), item: "yok" }).code
    ).toBe("NOT_FOUND");
    house.call(channel, close(second, "disposed"));
    const third = house.add("housekeeping.lost-item", item({ place: "Bar" }));
    expect(house.remove("housekeeping.lost-item", third)).toBeUndefined();
    expect(
      house.list("housekeeping.lost-item", { filters: { state: ["stored"] } })
        .total
    ).toBe(0);
  });
});

describe("the day's lists", () => {
  type Breakfast = { rows: Values[]; total: number };
  it("count who has breakfast this morning and tomorrow", () => {
    const house = smallHotel();
    const { standard, suite, want } = house;
    const enter = (
      room: Row,
      nights: number,
      more: Values = {},
      kind = standard
    ) => {
      const booking = house.book([want(kind, 0, nights, more)]);
      return house.checkIn(booking, room);
    };
    enter(house.rooms[0], 1);
    house.call("pricing.quote", want(standard, 0, 1));
    enter(house.rooms[1], 3, { childAges: [5] });
    enter(house.rooms[2], 3, {
      board: "RO",
      manual: { total: 100_000, reason: "Kahvaltısız" },
    });
    house.days(1);
    const read = (input: Values = {}): Breakfast =>
      house.call("stays.breakfast", input);
    expect(read().rows).toMatchObject([
      { room: "101", adults: 2, children: 0, board: "BB", isComing: false },
      { room: "102", children: 1 },
    ]);
    expect(read({ search: "102" }).total).toBe(1);
    // Tomorrow: who stays over, who is expected today, an option not.
    house.book([want(suite, 1, 2)]);
    house.book([want(standard, 1, 2)], { optionUntil: `${on(1)}T20:00` });
    expect(read({ day: on(2) }).rows).toMatchObject([
      { room: "102" },
      { room: "", isComing: true },
    ]);
    const html = (output: string, record: string): string =>
      house.call<{ html: string }>("outputs.render", { output, record }).html;
    expect(html("breakfast-list", on(1))).toContain(
      "2 oda, 4 yetişkin, 1 çocuk"
    );
    expect(html("guest-list", on(1))).toContain("T.C.");
  });
});
