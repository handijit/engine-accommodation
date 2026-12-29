import {
  defineSectorModule,
  migrateModules,
} from "@handijitcom/engine-kit/sqlite";
import {
  MODULE_LIST,
  defineAccommodationProgram,
} from "@handijitcom/engine-accommodation";
import {
  ACCOMMODATION_MIGRATION_CHAIN,
  ACCOMMODATION_TABLES,
} from "@handijitcom/engine-accommodation/sqlite";
import { createTestWorld } from "@handijitcom/engine-accommodation/testing";
import type { TestWorldOptions } from "@handijitcom/engine-accommodation/testing";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";

const open = (options: TestWorldOptions = {}) => {
  const world = createTestWorld(options);
  onTestFinished(world.close);
  return world;
};

describe("the migration chain", () => {
  it("makes every declared table and changes nothing the second time", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(db, ACCOMMODATION_MIGRATION_CHAIN);
    const made = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name GLOB 'accommodation_*'"
      )
      .all()
      .map((row) => String(row["name"]));
    expect(made.sort()).toEqual(
      [
        ...ACCOMMODATION_TABLES.map(({ name }) => name),
        "accommodation_schema",
      ].sort()
    );
    expect(
      migrateModules(db, ACCOMMODATION_MIGRATION_CHAIN).every(
        ({ from, to }) => from === to
      )
    ).toBe(true);
  });

  it("brings a file of 1.0.0 forward with its rooms", () => {
    const db = new DatabaseSync(":memory:");
    const first = ACCOMMODATION_MIGRATION_CHAIN.map((module) =>
      module.name === "accommodation"
        ? { ...module, steps: module.steps.slice(0, 1) }
        : module
    );
    migrateModules(db, first);
    const columns = (): string[] =>
      db
        .prepare("SELECT name FROM pragma_table_info('accommodation_room')")
        .all()
        .map((row) => String(row["name"]));
    expect(columns()).not.toContain("off_sale_json");
    migrateModules(db, ACCOMMODATION_MIGRATION_CHAIN);
    expect(columns()).toContain("off_sale_json");
  });

  it("brings the bookings of a file before the discount forward as they are", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(
      db,
      ACCOMMODATION_MIGRATION_CHAIN.map((module) =>
        module.name === "accommodation"
          ? { ...module, steps: module.steps.slice(0, 3) }
          : module
      )
    );
    db.exec(`INSERT INTO accommodation_booking
      (id, version, created_at, updated_at, code, code_key, status, contact_name, channel, booked_at,
       arrival_on, departure_on, room_count, total)
      VALUES ('00000000-0000-4000-8000-000000000001', 1, '2026-12-01T09:00:00.000Z', '2026-12-01T09:00:00.000Z', 'RZ-000001', 'rz-000001',
       'confirmed', 'Ayşe Yılmaz', 'phone', '2026-12-01T09:00:00.000Z', '2026-12-22', '2026-12-24', 1, 600000)`);
    const read = () =>
      db.prepare("SELECT * FROM accommodation_booking").get() as object;
    const before = read();
    migrateModules(db, ACCOMMODATION_MIGRATION_CHAIN);
    expect(read()).toEqual({
      ...before,
      discount_rate: null,
      discount_amount: null,
    });
  });
});

describe("the data process", () => {
  it("asks for the first start once and keeps its answer over a restart", () => {
    const world = open();
    expect(world.call("shell.firstRun")).toMatchObject({
      due: true,
      company: { name: "Örnek İşletme" },
    });
    world.call("shell.firstRun.done");
    world.restart();
    expect(world.call("shell.firstRun")).toMatchObject({ due: false });
  });

  it("keeps a setting under its version", () => {
    const world = open();
    world.call("core.settings.save", { key: "shell.zoom", value: 2 });
    expect(world.call("core.settings.get", { keys: ["shell.zoom"] })).toEqual({
      "shell.zoom": { value: 2, version: 1 },
    });
    expect(
      world.refusal("core.settings.save", {
        key: "shell.zoom",
        value: 3,
        version: 7,
      })
    ).toBe("VERSION_CONFLICT");
  });

  it("keeps a locked row, even from the undo", () => {
    let undo = (): unknown => undefined;
    const world = open({
      sector: {
        locks: {
          accommodation_setting: (row) =>
            row["value_json"] === '"kapandı"' ? "Bu kayıt kilitli." : null,
        },
        operations: (engine) => {
          ({ undo } = engine.undo);
          return {};
        },
      },
    });
    const save = (value: string, version?: number) =>
      world.call("core.settings.save", {
        key: "sample.note",
        value,
        ...(version === undefined ? {} : { version }),
      });
    save("açık");
    save("kapandı", 1);
    expect(() => undo()).toThrow("Bu kayıt kilitli.");
    expect(
      world.refusal("core.settings.save", {
        key: "sample.note",
        value: "başka",
        version: 2,
      })
    ).toBe("PERIOD_LOCKED");
    expect(world.call("core.settings.get", { keys: ["sample.note"] })).toEqual({
      "sample.note": { value: "kapandı", version: 2 },
    });
  });

  it("loads and removes the sector's sample", () => {
    const world = open({
      sector: {
        sample: (call) => {
          call("core.settings.save", { key: "sample.note", value: "örnek" });
        },
      },
    });
    const note = (): unknown =>
      world.call<Record<string, { value: unknown }>>("core.settings.get", {
        keys: ["sample.note"],
      })["sample.note"]?.value;
    // A setting is no record: it is not counted, and goes with the sample all the same.
    expect(world.call("sample.load")).toEqual({ rows: 0 });
    expect(note()).toBe("örnek");
    world.call("sample.clear");
    expect(note()).toBeNull();
    expect(open().call("sample.load")).toEqual({ rows: 0 });
  });

  it("answers the reports, the search and the transfer", () => {
    const world = open({ now: () => Date.parse("2026-12-22T09:00:00Z") });
    expect(world.call("dashboard.report.list")).toBeInstanceOf(Array);
    expect(world.call("shell.search", { text: "yok" })).toEqual([]);
    expect(world.call("transfer.export.tables")).toBeInstanceOf(Array);
    expect(
      world.refusal("outputs.render", { output: "yok", record: "1" })
    ).toBe("NOT_FOUND");
    expect(world.refusal("outputs.merge", { items: [] })).toBe("INVALID");
    expect(
      world.refusal("outputs.merge", {
        items: [{ output: "yok", record: "1" }],
      })
    ).toBe("NOT_FOUND");
  });

  it("throws a refusal with its fields: a test that fails says why", () => {
    const world = open();
    expect(() => world.call("outputs.merge", { items: [] })).toThrow(
      /^outputs\.merge: .+ items: .+/
    );
    const broken = open({
      sector: { sample: (call) => call("outputs.merge", { items: [] }) },
    });
    // Which step of the sample stopped it.
    expect(() => broken.call("sample.load")).toThrow(/"outputs\.merge"/);
  });

  it("refuses the operations of a module the program lacks", () => {
    const world = open({
      program: defineAccommodationProgram({
        id: "az",
        name: "Az",
        glyph: "program-frame",
        modules: MODULE_LIST.filter((module) => module !== "dashboard"),
      }),
    });
    expect(world.refusal("dashboard.report.list")).toBe("ENGINE_MODULE_OFF");
  });

  it("takes a sector's tables and operations", () => {
    const world = open({
      sector: {
        modules: [
          defineSectorModule("deneme", {
            tables: [],
            steps: ["CREATE TABLE paket_deneme_not (id TEXT PRIMARY KEY);"],
          }),
        ],
        operations: ({ clock }) => ({ "sector.today": () => clock.today() }),
      },
    });
    expect(world.call("sector.today")).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(world.read("SELECT id FROM paket_deneme_not")).toEqual([]);
  });

  it("never keeps an empty message text", () => {
    const world = open();
    const key = "messaging.text.deneme";
    expect(world.refusal("core.settings.save", { key, value: " " })).toBe(
      "INVALID"
    );
  });

  it("prints an output under the company's letterhead", () => {
    const world = open({
      company: "Demir Ticaret",
      sector: {
        operations: ({ outputs }) => {
          outputs.register({
            code: "deneme",
            layouts: {
              A5: {
                key: "deneme",
                name: "Deneme",
                kind: "receipt",
                paper: "A5",
                source: "{{> letterhead}}<p>{{note}}</p>",
              },
            },
            title: () => "Deneme",
            data: (record, company) => ({
              company,
              document: { title: "DENEME", subtitle: "" },
              note: `Kayıt ${record}`,
            }),
          });
          return {
            "sector.saved": () => ({ ok: true, row: { id: "7" } }),
            "sector.none": () => null,
            "sector.count": () => ({ ok: true, rows: 2 }),
          };
        },
      },
    });
    const { html } = world.call<{ html: string }>("outputs.render", {
      output: "deneme",
      record: "12",
    });
    expect(html).toContain("Demir Ticaret");
    expect(html).toContain("Kayıt 12");
    // A record's save answers its row, a value of its own is answered as it is.
    expect(world.call("sector.saved")).toEqual({ id: "7" });
    expect(world.call("sector.none")).toBeNull();
    expect(world.call("sector.count")).toEqual({ ok: true, rows: 2 });
    expect(world.refusal("sector.none")).toBeUndefined();
  });

  it("says why a file does not open", () => {
    const broken = defineSectorModule("deneme", {
      tables: [],
      steps: ["BU SQL DEĞİL"],
    });
    expect(() => createTestWorld({ sector: { modules: [broken] } })).toThrow();
  });

  it("works the same without its watch, as a measured run asks for", () => {
    const world = open({ isWatched: false });
    world.call("core.settings.save", { key: "a", value: 1 });
    expect(
      world.call<Record<string, { value: unknown }>>("core.settings.get", {
        keys: ["a"],
      })["a"]?.value
    ).toBe(1);
  });

  it("throws a fault with its code", () => {
    const world = open();
    expect(() => world.call("no.such.operation")).toThrow();
    world.call("core.settings.save", { key: "a", value: 1 });
    expect(() =>
      world.call("core.settings.save", { key: "a", value: 1, version: 9 })
    ).toThrow(/core\.settings\.save/);
  });
});
