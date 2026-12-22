import {
  createOperationJobs,
  engineProgramOptions,
} from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import { createAttachmentExtension } from "@handijitcom/domain-attachment/electron";
import type { AccommodationProgramDefinition } from "@handijitcom/engine-accommodation";
import {
  ACCOMMODATION_CHANNELS,
  ATTACHMENTS_CHANNEL,
  OUTPUT_NAMES,
} from "@handijitcom/engine-accommodation";
import { app, nativeImage, shell } from "electron";

type AccommodationProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "jobs" | "outputs">> &
  Pick<ProgramOptions, "extension">;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the files kept beside a record, the outputs' names and the night's
 * job.
 */
const accommodationProgramOptions = (
  program: AccommodationProgramDefinition
): AccommodationProgramOptions => ({
  ...engineProgramOptions({
    channels: ACCOMMODATION_CHANNELS,
    mainWrites: [ATTACHMENTS_CHANNEL],
    modules: program.modules,
  }),
  ...(program.isModuleOn("attachments")
    ? {
        extension: createAttachmentExtension({
          channel: ATTACHMENTS_CHANNEL,
          electron: { app, nativeImage, shell },
        }),
      }
    : {}),
  jobs: (data) =>
    createOperationJobs(
      data,
      [
        {
          channel: "folio.postNights",
          label: "Oda ücretleri",
          schedule: { kind: "daily", at: "00:05" },
          module: "folio",
        },
        {
          channel: "housekeeping.plan",
          label: "Günlük temizlik görevleri",
          schedule: { kind: "daily", at: "06:00" },
          module: "housekeeping",
        },
      ],
      program.modules
    ),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { AccommodationProgramOptions };
export { accommodationProgramOptions };
