import { ACCESS_MODULE } from "@handijitcom/access/sqlite";
import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { ATTACHMENT_MODULE } from "@handijitcom/domain-attachment/sqlite";
import { COMMERCIAL_DOCUMENT_MODULE } from "@handijitcom/domain-commercial-document/sqlite";
import { EMPLOYEE_MODULE } from "@handijitcom/domain-employee/sqlite";
import { PARTY_MODULE } from "@handijitcom/domain-party/sqlite";
import { PRICING_MODULE } from "@handijitcom/domain-pricing/sqlite";
import { PRODUCT_MODULE } from "@handijitcom/domain-product/sqlite";
import { REMINDER_MODULE } from "@handijitcom/domain-reminder/sqlite";
import { TAX_MODULE } from "@handijitcom/domain-tax/sqlite";
import { TREASURY_MODULE } from "@handijitcom/domain-treasury/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";

import { followRenamedCards } from "./names";
import { forgetWrittenReasons } from "./reasons";
import {
  ENGINE,
  ACCOMMODATION_SCHEMA_V1_SQL,
  ACCOMMODATION_SCHEMA_V2_SQL,
  ACCOMMODATION_SCHEMA_V4_SQL,
  ACCOMMODATION_TABLES,
} from "./schema";

/** The packages' tables, in the engine document's order (section 3.3). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
  PARTY_MODULE,
  TAX_MODULE,
  ATTACHMENT_MODULE,
  REMINDER_MODULE,
  PRODUCT_MODULE,
  PRICING_MODULE,
  COMMERCIAL_DOCUMENT_MODULE,
  TREASURY_MODULE,
  EMPLOYEE_MODULE,
  ACCESS_MODULE,
];

/** The engine's own module. */
const ACCOMMODATION_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: ACCOMMODATION_TABLES,
  steps: [
    ACCOMMODATION_SCHEMA_V1_SQL,
    ACCOMMODATION_SCHEMA_V2_SQL,
    (db) => {
      followRenamedCards(db);
      forgetWrittenReasons(db);
    },
    ACCOMMODATION_SCHEMA_V4_SQL,
  ],
});

/** The migration chain (engine document section 3.3): it only ever grows. */
const ACCOMMODATION_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  ACCOMMODATION_MODULE,
]);

export { ACCOMMODATION_MIGRATION_CHAIN, ACCOMMODATION_MODULE };
