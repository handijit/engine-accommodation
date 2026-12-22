import { suggestMapping, wireRows } from "@handijitcom/data";
import { recordImportFields } from "@handijitcom/engine-kit";
import { describe, expect, it } from "vitest";

import { ALL_RECORDS, isImported } from "../../lib/shared/records";
import { ENGINE_TERMS } from "../../lib/shared/terms";
import { smallHotel } from "../support/house";
import { excelRow, IMPORT_FILES, typedRow } from "../support/imports";
import type { ImportFile } from "../support/imports";

/** The file as the import screen sends it: the columns found by their headers. */
const requestOf = (
  file: ImportFile,
  row: readonly (string | number | Date)[]
) => {
  const definition = ALL_RECORDS.find(
    ({ channel }) => channel === file.channel
  );
  if (definition === undefined) throw new Error(file.channel);
  const fields = recordImportFields(definition, (label) =>
    typeof label === "string"
      ? label
      : (ENGINE_TERMS.words[label.term] ?? label.term)
  );
  return {
    fileName: "liste.xlsx",
    rows: wireRows([row], { withTime: true }),
    mapping: suggestMapping(file.headers, fields),
  };
};

it("has a file of every kind the import offers", () => {
  expect(IMPORT_FILES.map(({ channel }) => channel).sort()).toEqual(
    ALL_RECORDS.filter(isImported)
      .map(({ channel }) => channel)
      .sort()
  );
});

describe.each(IMPORT_FILES)("a file of $label", (file) => {
  const bring = (row: readonly (string | number | Date)[]): void => {
    const house = smallHotel();
    const before = house.list(file.channel).total;
    const request = requestOf(file, row);
    expect(
      house.answer(`${file.channel}:import-preview`, request)
    ).toMatchObject({ errorCount: 0 });
    const { batchId } = house.answer<{ batchId: number }>(
      `${file.channel}:import-commit`,
      request
    );
    expect(house.list(file.channel).rows).toContainEqual(
      expect.objectContaining(file.kept)
    );
    expect(house.answer(`${file.channel}:import-undo`, batchId)).toMatchObject({
      ok: true,
      skipped: [],
    });
    expect(house.list(file.channel).total).toBe(before);
  };
  it("is brought in and taken back as typed text (CSV)", () => {
    bring(typedRow(file));
  });
  it("is brought in and taken back in Excel's dates and numbers", () => {
    bring(excelRow(file));
  });
});
