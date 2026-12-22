import { STAFF_FIELDS } from "@handijitcom/domain-employee";
import { defineRecord } from "@handijitcom/engine-kit";

/** What a member of the staff does; kept as it is read. */
const STAFF_DUTIES = Object.freeze([
  { value: "Kat görevlisi", label: "Kat görevlisi" },
  { value: "Resepsiyon görevlisi", label: "Resepsiyon görevlisi" },
] as const);
/** Who the rooms are given to. */
const ROOM_KEEPER = STAFF_DUTIES[0].value;

/** Personel (`staff.employee`): domain-employee's card. */
const EMPLOYEE = defineRecord({
  id: "employee",
  module: "staff",
  class: "main",
  channel: "staff.employee",
  terms: { one: "personnel", many: "personnel.plural" },
  fields: {
    name: STAFF_FIELDS.name,
    title: {
      kind: "choice",
      label: "Görev",
      required: true,
      default: ROOM_KEEPER,
      options: STAFF_DUTIES,
    },
    phone: STAFF_FIELDS.phone,
    hired_on: STAFF_FIELDS.hired_on,
    left_on: STAFF_FIELDS.left_on,
    active: STAFF_FIELDS.active,
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "title", sortable: false },
      { field: "phone", sortable: false, priority: 1 },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Çalışıyor", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: {
    columns: ["name", "title", "phone", "hired_on", "left_on", "active"],
  },
  print: false,
});

export { EMPLOYEE, ROOM_KEEPER, STAFF_DUTIES };
