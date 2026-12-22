import {
  defineAccommodationProgram,
  isExported,
  isImported,
  MENU_ITEMS,
  MESSAGE_TEXTS,
  MODULE_LIST,
  OUTPUT_NAMES,
  RECORDS,
  SERVICE_RECORDS,
  SETTING_DEFAULTS,
  ACCOMMODATION_CHANNELS,
} from "@handijitcom/engine-accommodation";
import { describe, expect, it } from "vitest";

const SPEC = { id: "deneme", name: "Deneme", glyph: "program-frame" };

describe("a program on the engine", () => {
  it("has the engine's whole menu and every module unless its sector names fewer", () => {
    const program = defineAccommodationProgram(SPEC);
    expect(program.menu).toEqual(MENU_ITEMS);
    expect(program.modules).toEqual(MODULE_LIST);
    expect(program.isModuleOn("core")).toBe(true);
    expect(program.isModuleOn("unknown")).toBe(false);
  });

  it("refuses a module set that lacks what one of its modules needs", () => {
    expect(() =>
      defineAccommodationProgram({
        ...SPEC,
        modules: MODULE_LIST.filter((module) => module !== "core"),
      })
    ).toThrow(TypeError);
  });

  it("says the engine's words the sector's way", () => {
    const program = defineAccommodationProgram({
      ...SPEC,
      terms: {
        guest: "Konuk",
        "guest.plural": "Konuklar",
        "guest.acc": "konuğu",
      },
    });
    expect(program.term("guest")).toBe("Konuk");
    expect(program.lookup("guest.plural")).toBe("Konuklar");
    expect(program.lookup("unknown")).toBeUndefined();
    expect(program.text({ term: "guest" })).toBe("Konuk");
    expect(program.text("Ad")).toBe("Ad");
    expect(program.terms["guest.acc"]).toBe("konuğu");
  });
});

describe("the engine's lists", () => {
  it("keeps the outputs to main and guards every write", () => {
    expect(ACCOMMODATION_CHANNELS.all).toContain("core.settings.get");
    expect(ACCOMMODATION_CHANNELS.all).not.toContain("outputs.render");
    expect(ACCOMMODATION_CHANNELS.internal).toContain("outputs.render");
    expect(ACCOMMODATION_CHANNELS.writes).toContain("core.settings.save");
    expect(ACCOMMODATION_CHANNELS.writes).not.toContain(
      "dashboard.report.page"
    );
  });

  it("puts every record and report in a module of the engine", () => {
    for (const { module } of [...RECORDS, ...SERVICE_RECORDS])
      expect(MODULE_LIST).toContain(module);
  });

  it("has a default for every message text, with only the marks the text fills", () => {
    for (const { setting, marks } of MESSAGE_TEXTS) {
      const known = new Set([...marks, "misafir", "firma", "telefon"]);
      const used = [
        ...String(
          SETTING_DEFAULTS[setting as keyof typeof SETTING_DEFAULTS]
        ).matchAll(/\{([^}]+)\}/gu),
      ].map((match) => match[1] as string);
      expect(used.filter((mark) => !known.has(mark))).toEqual([]);
    }
  });

  it("exports and imports the records that say how", () => {
    expect(isExported({ export: { columns: ["name"] } })).toBe(true);
    expect(isExported({})).toBe(false);
    expect(isExported({ export: false })).toBe(false);
    expect(isImported({ import: {} })).toBe(true);
    expect(isImported({})).toBe(false);
    expect(isImported({ import: false })).toBe(false);
  });

  it("names every output", () => {
    for (const name of Object.values(OUTPUT_NAMES)) expect(name).not.toBe("");
  });
});
