import { VAT_RATE_MAX, VAT_RATE_SETTING } from "@handijitcom/app-kit";
import { documentChoiceOps } from "@handijitcom/doc-template/sqlite";
import {
  operation,
  operationTable,
  settingsOps,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { checkSeasons } from "@handijitcom/domain-pricing";
import type { JsonValue } from "@handijitcom/data";
import {
  accommodationError,
  BUSINESS_PRESETS,
  BUSINESS_TYPES,
} from "@handijitcom/engine-accommodation";
import type { BusinessType } from "@handijitcom/engine-accommodation";

import { board, day } from "../input";
import type { AccommodationWorld } from "../world";

/** A message text of Ayarlar › Mesaj metinleri: never empty. */
const messageText = z
  .string()
  .trim()
  .min(1, "Mesaj metni boş kalmaz.")
  .max(4000);

const seasons = z
  .array(
    z.object({
      code: z.string().min(1).max(40),
      name: z.string().trim().max(60),
      from: z.string(),
      to: z.string(),
    })
  )
  .max(20)
  .superRefine((list, context) => {
    // The package names a season by its name; the code stays what the prices know it by.
    const issues = checkSeasons(
      list.map(({ name, from, to }) => ({ season: name, from, to }))
    );
    for (const { field, message } of issues)
      context.addIssue({
        code: "custom",
        path: field
          .replace(/^seasons\./, "")
          .replace(/season$/, "name")
          .split("."),
        message,
      });
  });

/** A setting that only the first start writes. */
const once = z.never({ error: "İşletme türü ilk kurulumda bir kez seçilir." });
const clockTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Saati 14:00 gibi yazın.");

const childRates = z
  .array(
    z.object({
      to: z.number().int().min(0).max(17),
      percent: z
        .number()
        .int()
        .min(0, "Oran 0 ile 100 arasında olmalı.")
        .max(100, "Oran 0 ile 100 arasında olmalı."),
    })
  )
  .max(10)
  .superRefine((list, context) => {
    list.forEach(({ to }, index) => {
      if (list.findIndex((other) => other.to === to) !== index)
        context.addIssue({
          code: "custom",
          path: [index, "to"],
          message: "Bu yaş iki kez yazılmış.",
        });
    });
  });

const lodgingTax = z
  .array(
    z.object({
      from: day,
      to: day.nullable(),
      rate: z
        .number({ error: "Oranı yazın." })
        .int()
        .min(1, "Oranı yazın.")
        .max(10_000, "Oran en çok %100 olabilir."),
    })
  )
  .max(20)
  .superRefine((list, context) => {
    list.forEach(({ from, to }, index) => {
      const issue = (path: string, message: string): void =>
        context.addIssue({ code: "custom", path: [index, path], message });
      if (to !== null && to < from)
        issue("to", "Bitiş başlangıçtan önce olamaz.");
      if (
        list.some(
          (other, at) =>
            at < index &&
            (other.to === null || other.to >= from) &&
            (to === null || to >= other.from)
        )
      )
        issue("from", "Bu günlerin oranı iki kez yazılmış.");
    });
  });

/** The rule of a setting's value, by its key; the defaults keep to theirs. */
const SCHEMAS: Readonly<Partial<Record<string, z.ZodType>>> = {
  [VAT_RATE_SETTING]: z
    .number()
    .int()
    .min(0, "Oran 0 ile 100 arasında olmalı.")
    .max(VAT_RATE_MAX, "Oran 0 ile 100 arasında olmalı."),
  "core.businessType": once,
  "core.sellBy": once,
  "core.checkInTime": clockTime,
  "core.checkOutTime": clockTime,
  "bookings.optionHours": z
    .number()
    .int()
    .min(1, "En az 1 saat olmalı.")
    .max(720, "En çok 720 saat olabilir."),
  "bookings.cancelRule": z
    .object({
      freeDays: z
        .number({ error: "Kaç gün öncesine kadar, yazın." })
        .int()
        .min(0)
        .max(365),
      nights: z
        .number({ error: "Kaç gecelik bedel kesileceğini yazın." })
        .int()
        .min(1, "En az 1 gece yazın.")
        .max(30, "En çok 30 gece yazılır."),
    })
    .nullable(),
  "folio.companyDueDays": z
    .number()
    .int()
    .min(0, "Gün sayısını yazın.")
    .max(365, "En çok 365 gün olabilir."),
  "folio.lodgingTax": lodgingTax,
  "pricing.seasons": seasons,
  "pricing.boards": z.array(board).min(1, "En az bir pansiyon tipi seçin."),
  "pricing.weekendNights": z.array(z.number().int().min(0).max(6)).max(7),
  "pricing.childRates": childRates,
};
const schemaOf = (key: string): z.ZodType | undefined =>
  key.startsWith("messaging.text.") ? messageText : SCHEMAS[key];

const outputItem = z.object({
  output: z.string(),
  record: z.string(),
  layout: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/** `core`: the settings, the program's words and the outputs main asks for. */
const coreModule = ({
  data,
  operations,
  outputs,
  program,
  settings,
}: AccommodationWorld): OperationTable => ({
  ...settingsOps(operations, {
    settings,
    schemaOf,
    terms: program.terms,
  }),
  ...operationTable(operations, "core", {
    // The first start's one choice: what the house is, and so how its rooms are sold.
    "core.businessType.apply": operation({
      input: z.object({
        businessType: z.enum(
          BUSINESS_TYPES.map(({ value }) => value) as [
            BusinessType,
            ...BusinessType[],
          ],
          { error: "İşletme türünü seçin." }
        ),
      }),
      undo: "İşletme türü seçildi",
      run: ({ businessType }) => {
        if (
          data.db.prepare("SELECT 1 FROM accommodation_room LIMIT 1").get() !==
          undefined
        )
          throw accommodationError(
            "WRONG_STATUS",
            "Oda yazıldıktan sonra işletme türü değişmez."
          );
        const chosen: Readonly<Record<string, JsonValue>> = {
          "core.businessType": businessType,
          "core.sellBy": "room_type",
          ...BUSINESS_PRESETS[businessType],
        };
        for (const [key, value] of Object.entries(chosen)) {
          const { version } = settings.entry(key);
          settings.save(key, value, version ?? undefined);
        }
      },
    }),
    // app-kit's `DOCUMENT_CHOICE_CHANNELS`: Ayarlar › Belge seçenekleri asks by these names.
    "core.document.choices": operation({
      input: z.unknown(),
      run: documentChoiceOps(outputs).get,
    }),
    "core.document.choices.save": operation({
      input: z.unknown(),
      undo: "Belge seçenekleri değişti",
      run: documentChoiceOps(outputs).save,
    }),
    // A paper only looked at follows its record; `outputs.keep` keeps the one handed out.
    "outputs.render": operation({
      input: outputItem,
      run: (item) => outputs.render(item, { keep: false }),
    }),
    "outputs.keep": operation({
      input: z.object({ items: z.array(outputItem).min(1).max(500) }),
      write: true,
      run: ({ items }) => {
        outputs.merge(items);
      },
    }),
    "outputs.merge": operation({
      input: z.object({ items: z.array(outputItem).min(1) }),
      run: ({ items }) => outputs.merge(items, { keep: false }),
    }),
    "outputs.excel": operation({ input: outputItem, run: outputs.excel }),
  }),
});

export { coreModule };
