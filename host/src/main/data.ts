// The host's data process (Electron's utility process).
import { serveDataProcess } from "@handijitcom/data/electron";
import { createAccommodationDataHost } from "@handijitcom/engine-accommodation/sqlite";

import { PROGRAM } from "../../program";

declare const __DOCUMENT_CSS__: string;

serveDataProcess(
  process.parentPort,
  createAccommodationDataHost({
    program: PROGRAM,
    stylesheet: __DOCUMENT_CSS__,
  })
);
