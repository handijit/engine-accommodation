// The host's data process (Electron's utility process).
import { serveDataProcess } from "@handijitcom/data/electron";
import {
  ACCOMMODATION_SAMPLE,
  createAccommodationDataHost,
} from "@handijitcom/engine-accommodation/sqlite";

import { PROGRAM } from "../../program";

declare const __DOCUMENT_CSS__: string;

serveDataProcess(
  process.parentPort,
  createAccommodationDataHost({
    sector: { sample: ACCOMMODATION_SAMPLE },
    program: PROGRAM,
    stylesheet: __DOCUMENT_CSS__,
  })
);
