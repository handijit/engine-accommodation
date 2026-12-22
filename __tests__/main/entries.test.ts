import {
  defineAccommodationProgram,
  OUTPUT_NAMES,
  ACCOMMODATION_CHANNELS,
} from "@handijitcom/engine-accommodation";
import { accommodationProgramOptions } from "@handijitcom/engine-accommodation/main";
import { exposeAccommodationProgramBridge } from "@handijitcom/engine-accommodation/preload";
import { contextBridge } from "electron";
import { expect, it } from "vitest";

const program = defineAccommodationProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
});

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

it("posts the slept nights to the accounts every night", async () => {
  const asked: string[] = [];
  const data = {
    request: ({ channel }: { channel: string }) => {
      asked.push(channel);
      return Promise.resolve({ ok: true, value: { posted: 0 } });
    },
  };
  const [job, ...others] = accommodationProgramOptions(program).jobs(
    data as never
  );
  expect(others).toEqual([]);
  await job?.run(undefined as never);
  expect(asked).toEqual(["folio.postNights"]);
});

it("exposes one bridge, window.desktop", () => {
  exposeAccommodationProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
});
