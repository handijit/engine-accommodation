// What every host test does: go to a menu item or a settings section, answer the file dialogs.
import { expect } from "@playwright/test";
import type { ElectronApplication, Locator, Page } from "@playwright/test";

/** Answers the system's file dialogs, which no test can click. */
export const answerDialogs = (
  app: ElectronApplication,
  paths: { open: string; save: string }
) =>
  app.evaluate(({ dialog }, { open, save }) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: false, filePaths: [open] });
    dialog.showSaveDialog = () =>
      Promise.resolve({ canceled: false, filePath: save });
  }, paths);

export const menu = (page: Page, name: string) =>
  page.getByRole("link", { name, exact: true }).first().click();

export const settings = async (page: Page, section: string): Promise<void> => {
  await menu(page, "Ayarlar");
  await page
    .getByRole("navigation", { name: "Ayar bölümleri" })
    .getByRole("button", { name: section, exact: true })
    .click();
};

/** Opens the record of the row with `text`, by its first cell: a link in another opens its own. */
export const openRow = (page: Page, text: RegExp): Promise<void> =>
  page
    .getByRole("row", { name: text })
    .first()
    .getByRole("cell")
    .first()
    .click();

export const button = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
export const dialog = (page: Page) => page.getByRole("dialog").last();
const escaped = (text: string): string => text.replace(/[()?.]/g, "\\$&");
export const field = (scope: Page | Locator, name: string) =>
  scope
    .getByLabel(name, { exact: true })
    .or(
      scope.getByLabel(
        new RegExp(`^${escaped(name)}\\s*\\*?\\s*(\\(zorunlu\\))?$`)
      )
    )
    .first();

/** Fills a dialog's text fields by label and submits it. */
export const fillDialog = async (
  page: Page,
  fields: Readonly<Record<string, string>>,
  submit = "Kaydet"
): Promise<void> => {
  const box = dialog(page);
  for (const [label, value] of Object.entries(fields))
    await field(box, label).fill(value);
  await button(box, submit).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
};

/** Picks an option of a choice or a searched list. */
export const choose = async (
  scope: Page | Locator,
  label: string,
  option: RegExp
): Promise<void> => {
  await field(scope, label).click();
  const page = "page" in scope ? scope.page() : scope;
  await page.getByRole("option", { name: option }).first().click();
};

export const tab = (page: Page, name: RegExp) =>
  page.getByRole("tab", { name }).first().click();
/** The question before a draft is dropped; answered with staying. */
export const stays = async (page: Page): Promise<void> => {
  const question = page
    .getByRole("dialog")
    .or(page.getByRole("alertdialog"))
    .filter({ hasText: "Kaydedilmemiş değişiklikler var" });
  await button(question, "Vazgeç").click();
  await expect(question).toHaveCount(0);
};
export const row = (page: Page, text: string | RegExp) =>
  page.getByRole("row", { name: text }).first();
export const more = async (page: Page, name: string): Promise<void> => {
  await button(page, "Diğer işlemler").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};

type Answer = {
  readonly ok?: boolean;
  readonly value?: unknown;
  readonly row?: unknown;
};

/**
 * Asks for an operation over the page's own bridge, as a screen does: the cards a scenario needs
 * before the steps it is about. A refusal fails the test.
 */
export const ask = async <T>(
  page: Page,
  channel: string,
  input: object = {}
): Promise<T> => {
  const sent = (await page.evaluate(
    (message) =>
      (
        globalThis as unknown as {
          desktop: { invoke: Record<string, (message: unknown) => unknown> };
        }
      ).desktop.invoke["program:invoke"]?.(message),
    { channel, input }
  )) as Answer;
  // The bridge's own envelope holds the operation's answer.
  const answer = (sent.value ?? sent) as Answer;
  if (sent.ok === false || answer.ok === false)
    throw new Error(`${channel}: ${JSON.stringify(sent)}`);
  return (answer.ok === true ? (answer.row ?? answer.value) : answer) as T;
};

/** Holds the program's answer to one operation back, as a busy disk does. */
export const slow = (
  app: ElectronApplication,
  channel: string,
  milliseconds: number
): Promise<void> =>
  app.evaluate(
    ({ ipcMain }, { channel: held, milliseconds: wait }) => {
      type Handler = (event: unknown, ...args: unknown[]) => unknown;
      const handlers = (
        ipcMain as unknown as { _invokeHandlers: Map<string, Handler> }
      )._invokeHandlers;
      const answer = handlers.get("program:invoke") as Handler;
      handlers.set("program:invoke", async (event, ...args) => {
        const result = await answer(event, ...args);
        if (JSON.stringify(args).includes(`"${held}"`))
          await new Promise((done) => setTimeout(done, wait));
        return result;
      });
    },
    { channel, milliseconds }
  );
