// A paper only looked at follows its record; printed or saved as a PDF it is kept as it was given
// (ORTAK section 15), in the built host.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { qaFolder } from "@handijitcom/qa";
import { expect, test } from "@playwright/test";

import { answerDialogs, button, dialog, menu, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** How many papers of an output the company's file keeps. */
const keptIn = (folder: string, output: string): number => {
  const name = readdirSync(folder, {
    recursive: true,
    encoding: "utf8",
  }).find((path) => path.endsWith("data.sqlite")) as string;
  const db = new DatabaseSync(join(folder, name), { readOnly: true });
  try {
    const { many } = db
      .prepare(
        "SELECT count(*) AS many FROM doctemplate_print WHERE output = ?"
      )
      .get(output) as { many: number };
    return many;
  } finally {
    db.close();
  }
};
test("a look keeps nothing of a lost item's record, its PDF does", async () => {
  test.setTimeout(120_000);
  const output = "lost-item";
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Demir Otel", isSample: true });
  await menu(page, "Kat hizmetleri");
  await tab(page, /^Kapananlar/);
  const print = button(page, /tutanağı yazdır$/).first();

  await print.click();
  await expect(button(dialog(page), /PDF/)).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(keptIn(folder, output)).toBe(0);

  const save = join(qaFolder("qa-papers-"), `${output}.pdf`);
  await answerDialogs(app, { open: save, save });
  await print.click();
  await button(dialog(page), /PDF/).click();
  await expect.poll(() => existsSync(save)).toBe(true);
  await expect.poll(() => keptIn(folder, output)).toBe(1);
  await app.close();
});
