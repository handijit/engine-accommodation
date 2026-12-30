// Every kind the import takes, out of a CSV and an Excel file, to its screen and back: "Geri al" is
// pressed while the screen the row stands on is open, and the row leaves that screen too.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { writeXlsx } from "@handijitcom/data/sheet";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  excelRow,
  IMPORT_FILES,
  typedRow,
} from "../../__tests__/support/imports";
import { answerDialogs, ask, button, menu, settings, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const WAYS = ["csv", "xlsx"] as const;
/** Where a kind is seen when its menu item does not open on it, and by what. */
const PLACES: Readonly<
  Record<string, { readonly tab: RegExp; readonly price?: string }>
> = {
  "pricing.extra": { tab: /^Ek hizmetler/ },
  // The grid shows one board at a time; a price is a cell with its unit.
  "pricing.price": { tab: /^Fiyatlar/, price: "3.450,50 TL" },
  "bookings.booking": { tab: /^Tümü/ },
};
const look = async (page: Page, name: string): Promise<void> => {
  const to = process.env["LOOK"];
  if (to === undefined) return;
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${to}/${name}.png` });
};

test("a file of every kind is brought in and taken back, from CSV and Excel", async () => {
  test.setTimeout(300_000);
  const folder = mkdtempSync(join(tmpdir(), "aktar-"));
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Deniz Otel", isSample: false });
  const { id } = await ask<{ id: string }>(page, "rooms.room-type:save", {
    code: "STD",
    name: "Standart",
    base_adults: 2,
    max_adults: 3,
    max_children: 1,
  });
  await ask(page, "rooms.room:save", { code: "101", room_type: id });
  await test.step("only what has a screen is offered", async () => {
    await settings(page, "İçe ve dışa aktarma");
    await button(page, "İçe aktarmayı başlat").click();
    const offered = page.getByRole("radio");
    await offered.first().waitFor();
    expect(
      (
        await offered.evaluateAll((all) =>
          all.map(
            (each) =>
              each.getAttribute("aria-label") ??
              (each.closest("label") ?? each).textContent.trim()
          )
        )
      ).sort()
    ).toEqual(IMPORT_FILES.map(({ label }) => label).sort());
    await look(page, "aktar-turler");
  });
  for (const file of IMPORT_FILES)
    for (const way of WAYS)
      await test.step(`${file.label}, ${way}`, async () => {
        const path = join(folder, `${file.channel}.${way}`);
        const row = way === "csv" ? typedRow(file) : excelRow(file);
        const columns = file.headers.map((header, index) => {
          const cell = file.row[index];
          return typeof cell === "object" && "at" in cell
            ? { header, kind: "date" as const }
            : { header };
        });
        writeFileSync(
          path,
          way === "csv"
            ? `\uFEFF${file.headers.join(";")}\r\n${row.join(";")}\r\n`
            : writeXlsx([{ name: "Liste", columns, rows: [row] }])
        );
        await answerDialogs(app, { open: path, save: path });
        const kept = () =>
          ask<{ rows: object[] }>(page, `${file.channel}:list`, {
            limit: 100,
          }).then(({ rows }) => rows);
        const before = (await kept()).length;

        await settings(page, "İçe ve dışa aktarma");
        await button(page, "İçe aktarmayı başlat").click();
        await page
          .getByRole("radio", { name: file.label, exact: true })
          .click();
        await button(page, "Dosya seç").click();
        await expect(page.getByText(/· 1 satır/)).toBeVisible();
        await button(page, "İleri").click();
        await button(page, "İleri").click();
        await expect(page.getByText(/1 yeni kayıt eklenecek/)).toBeVisible();
        await button(page, "İçe aktar").click();
        await button(page, "Geri al").first().waitFor();
        expect(await kept()).toContainEqual(expect.objectContaining(file.kept));

        const place = PLACES[file.channel];
        await menu(page, file.menu);
        if (place !== undefined) await tab(page, place.tab);
        if (place?.price !== undefined)
          await button(page, file.seen)
            .or(page.getByRole("radio", { name: file.seen }))
            .first()
            .click();
        const seen =
          place?.price === undefined
            ? page.getByRole("cell", { name: file.seen }).first()
            : page
                .getByText(place.price, { exact: true })
                .filter({ visible: true })
                .first();
        await expect(seen).toBeVisible();
        await look(page, `aktar-${file.channel}-${way}`);
        await button(page, "Geri al").first().click();
        await expect.poll(async () => (await kept()).length).toBe(before);
        // The open screen has let it go as well.
        await expect(seen).toHaveCount(0);
        await look(page, `aktar-${file.channel}-${way}-geri`);
      });
  await app.close();
});
