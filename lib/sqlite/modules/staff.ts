import { staffRecord } from "@handijitcom/domain-employee/sqlite";
import { EMPLOYEE } from "@handijitcom/engine-accommodation";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { AccommodationWorld } from "../world";

/** `staff`: who keeps the rooms and who stands at the desk. */
const staffModule = ({
  bridge,
  data,
  services: { employee, party },
}: AccommodationWorld): OperationTable =>
  bridge(EMPLOYEE, staffRecord(data, employee, { contacts: party.contacts }));

export { staffModule };
