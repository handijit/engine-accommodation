import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { PARTY_MODULE } from "@handijitcom/domain-party/sqlite";
import { PRICING_MODULE } from "@handijitcom/domain-pricing/sqlite";
import { PRODUCT_MODULE } from "@handijitcom/domain-product/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";

import {
  ENGINE,
  ACCOMMODATION_SCHEMA_V1_SQL,
  ACCOMMODATION_TABLES,
} from "./schema";

/** The packages' tables, in the engine document's order (section 3.3). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
  PARTY_MODULE,
  PRODUCT_MODULE,
  PRICING_MODULE,
];

/** The engine's own module. */
const ACCOMMODATION_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: ACCOMMODATION_TABLES,
  steps: [ACCOMMODATION_SCHEMA_V1_SQL],
});

/** The migration chain (engine document section 3.3): it only ever grows. */
const ACCOMMODATION_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  ACCOMMODATION_MODULE,
]);

export { ACCOMMODATION_MIGRATION_CHAIN, ACCOMMODATION_MODULE };
