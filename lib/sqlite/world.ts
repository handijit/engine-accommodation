import { companyVatRate, VAT_RATE_SETTING } from "@handijitcom/app-kit";
import { definePermissions } from "@handijitcom/access";
import { createAccessStore } from "@handijitcom/access/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import { instantToZonedTime } from "@handijitcom/date";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import type {
  AccommodationProgramDefinition,
  SettingKey,
} from "@handijitcom/engine-accommodation";
import { SETTING_DEFAULTS } from "@handijitcom/engine-accommodation";
import {
  BANK_ACCOUNTS_SETTING,
  serviceRecordOps,
} from "@handijitcom/engine-kit";
import type {
  FieldMap,
  RecordDefinition,
  RecordService,
} from "@handijitcom/engine-kit";
import {
  companyLetterhead,
  createCompanyClock,
  createSettingStore,
} from "@handijitcom/engine-kit/sqlite";
import type {
  CompanyClock,
  EngineWorld,
  OperationTable,
  OperationWorld,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";

import { createDays } from "./days";
import type { Days } from "./days";
import { DOCUMENT_RULES } from "./document-rules";
import { createHouse } from "./house";
import type { House } from "./house";
import { SETTING_TABLE } from "./schema";
import { createServices } from "./services";
import type { AccommodationServices } from "./services";

/** What a world is made with. */
type WorldOptions = {
  readonly program: AccommodationProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()`). */
  readonly stylesheet: string;
};

/** One open file's services (`createWorld`). */
type AccommodationWorld = EngineWorld & {
  readonly program: AccommodationProgramDefinition;
  readonly data: DataContext;
  readonly operations: OperationWorld;
  readonly clock: CompanyClock;
  /** Now on the company's wall clock (`YYYY-MM-DDTHH:MM`). */
  readonly wallNow: () => string;
  /** An instant on the company's wall clock. */
  readonly wallTime: (at: number | string) => string;
  readonly days: Days;
  readonly settings: SettingStore;
  /** A setting's value, its default until the user changes it. */
  readonly setting: <T>(key: SettingKey) => T;
  /** The company's VAT rate now, for a line whose card has none; the line keeps it. */
  readonly vatRate: () => number;
  readonly outputs: Outputs;
  /** The domain packages' services. */
  readonly services: AccommodationServices;
  /** The rooms and what takes them. */
  readonly house: House;
  /**
   * A record's channels over the service that keeps it, known from then on to the records that
   * refer to it.
   */
  readonly bridge: <F extends FieldMap>(
    definition: RecordDefinition<F>,
    service: RecordService
  ) => OperationTable;
  /** The service of a record a module bridged. */
  readonly record: (id: string) => RecordService;
};

const TIME_ZONE = "Europe/Istanbul";

/**
 * One open file's services, made once and handed to every module: engine-kit's world, the
 * company's clock, the settings, the outputs and the domain packages.
 */
const createWorld = (
  engine: EngineWorld,
  { program, stylesheet }: WorldOptions
): AccommodationWorld => {
  const { context, undo } = engine;
  const { data, transaction } = context;
  const records = new Map<string, RecordService>();
  const operations: OperationWorld = {
    isModuleOn: program.isModuleOn,
    track: undo.track,
    transaction,
  };
  const clock = createCompanyClock(data);
  const settings = createSettingStore(data, {
    table: SETTING_TABLE,
    defaults: {
      ...SETTING_DEFAULTS,
      [VAT_RATE_SETTING]: program.vatRate,
      [BANK_ACCOUNTS_SETTING]: [],
    },
  });
  const setting = <T>(key: SettingKey): T => settings.read(key) as T;
  const vatRate = (): number => companyVatRate(settings) as number;
  const wallTime = (at: number | string): string => {
    const { date, time } = instantToZonedTime(new Date(at), {
      timeZone: TIME_ZONE,
    });
    return `${date}T${time.slice(0, 5)}`;
  };
  const wallNow = (): string => wallTime(clock.now());
  const outputs = createOutputs({
    data,
    store: createDocTemplateStore(data),
    company: () => companyLetterhead(data, settings),
    stylesheet,
  });
  return {
    ...engine,
    program,
    data,
    operations,
    clock,
    wallNow,
    wallTime,
    days: createDays({
      businessType: () => setting("core.businessType"),
      checkOutTime: () => setting("core.checkOutTime"),
      isModuleOn: () => program.isModuleOn("nightaudit"),
      periods: createAccessStore(data, { permissions: definePermissions([]) })
        .periods,
      time: () => wallNow().slice(11),
      today: clock.today,
    }),
    settings,
    setting,
    outputs: {
      ...outputs,
      register: (provider) =>
        outputs.register({
          ...provider,
          choices: DOCUMENT_RULES[provider.code] ?? {},
        }),
    },
    vatRate,
    services: createServices(context, clock, vatRate),
    house: createHouse(data, clock),
    bridge: (definition, service) => {
      records.set(definition.id, service);
      return serviceRecordOps(definition, service, {
        track: undo.track,
        isModuleOn: program.isModuleOn,
        text: program.text,
        transaction,
        batches: engine.serviceImports,
        refs: (record) => records.get(record),
      });
    },
    record: (id) => records.get(id) as RecordService,
  };
};

export type { AccommodationWorld, WorldOptions };
export { createWorld };
