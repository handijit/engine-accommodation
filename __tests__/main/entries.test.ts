import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ATTACHMENTS_CHANNEL,
  MODULE_LIST,
  defineAccommodationProgram,
  OUTPUT_NAMES,
  ACCOMMODATION_CHANNELS,
} from "@handijitcom/engine-accommodation";
import { accommodationProgramOptions } from "@handijitcom/engine-accommodation/main";
import {
  ACCOMMODATION_PRELOAD_CHANNELS,
  exposeAccommodationProgramBridge,
} from "@handijitcom/engine-accommodation/preload";
import { contextBridge } from "electron";
import { describe, expect, it } from "vitest";

import { smallHotel } from "../support/house";

const identity = {
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
} as const;
const program = defineAccommodationProgram(identity);

it("gives startProgram the page's channels, the guarded writes and the outputs' names", () => {
  const options = accommodationProgramOptions(program);
  expect(options.channels).toEqual(ACCOMMODATION_CHANNELS.all);
  expect(options.writeChannels).toEqual(
    expect.arrayContaining([...ACCOMMODATION_CHANNELS.writes])
  );
  const { titleOf } = options.outputs(undefined as never);
  for (const [output, name] of Object.entries(OUTPUT_NAMES))
    expect(titleOf?.(output)).toBe(name);
  expect(titleOf?.("unknown")).toBeUndefined();
});

it("posts the slept nights every night, and lists the rooms every morning", async () => {
  const asked: string[] = [];
  const data = {
    request: ({ channel }: { channel: string }) => {
      asked.push(channel);
      return Promise.resolve({ ok: true, value: { posted: 0 } });
    },
  };
  for (const job of accommodationProgramOptions(program).jobs(data as never))
    await job.run(undefined as never);
  expect(asked).toEqual(["folio.postNights", "housekeeping.plan"]);
});

describe("the files kept beside a booking", () => {
  it("are kept by main, their records by the data process; a read-only program only opens them", async () => {
    const house = smallHotel();
    const booking = house.book([house.want(house.standard, 0, 2)]);
    const folder = mkdtempSync(join(tmpdir(), "files-"));
    const paper = join(folder, "dekont.pdf");
    writeFileSync(paper, "%PDF-1.4\n%%EOF\n");
    let isReadOnly = false;
    const options = accommodationProgramOptions(program);
    const handlers = options.extension?.handlers({
      data: {
        request: ({ channel, input }: { channel: string; input: unknown }) =>
          Promise.resolve(house.answer(channel, input)),
      },
      dialog: {
        showOpenDialog: () =>
          Promise.resolve({ canceled: false, filePaths: [paper] }),
      },
      folders: { folder, attachments: folder, backups: folder },
      guard: {
        check: (channel: string) =>
          isReadOnly && [...options.writeChannels].includes(channel)
            ? { ok: false, code: "READ_ONLY", message: "Salt okunur" }
            : null,
      },
      window: () => null,
    } as never) as unknown as Record<
      string,
      (input: object) => Promise<{ ok: boolean; value?: unknown[] }>
    >;
    const call = handlers[ATTACHMENTS_CHANNEL] as (
      input: object
    ) => Promise<{ ok: boolean; value?: unknown[] }>;
    const entity = { type: "accommodation.booking", id: booking.id };
    const pick = {
      method: "pick",
      args: [{ entity, category: "Dekont" }],
    };
    expect(await call(pick)).toMatchObject({ ok: true });
    const list = { method: "list", args: [entity] };
    expect((await call(list)).value).toHaveLength(1);
    const [stored] = readdirSync(folder).filter(
      (name) => name.endsWith(".pdf") && name !== "dekont.pdf"
    );
    expect(readFileSync(join(folder, stored as string), "utf8")).toContain(
      "PDF"
    );
    isReadOnly = true;
    expect((await call(list)).value).toHaveLength(1);
    expect(await call(pick)).toMatchObject({
      ok: false,
      error: { code: "READ_ONLY" },
    });
  });

  it("are not there in a program without the module", () => {
    const options = accommodationProgramOptions(
      defineAccommodationProgram({
        ...identity,
        modules: MODULE_LIST.filter((module) => module !== "attachments"),
      })
    );
    expect(options.extension).toBeUndefined();
  });
});

it("exposes one bridge, window.desktop, with main's channel for the files", () => {
  exposeAccommodationProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
  expect(Object.keys(ACCOMMODATION_PRELOAD_CHANNELS.invoke)).toEqual([
    ATTACHMENTS_CHANNEL,
  ]);
});
