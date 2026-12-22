import {
  createOperationJobs,
  engineProgramOptions,
} from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { AccommodationProgramDefinition } from "@handijitcom/engine-accommodation";
import {
  OUTPUT_NAMES,
  ACCOMMODATION_CHANNELS,
} from "@handijitcom/engine-accommodation";

type AccommodationProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "jobs" | "outputs">>;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the outputs' names and the night's job.
 */
const accommodationProgramOptions = (
  program: AccommodationProgramDefinition
): AccommodationProgramOptions => ({
  ...engineProgramOptions({
    channels: ACCOMMODATION_CHANNELS,
    modules: program.modules,
  }),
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
