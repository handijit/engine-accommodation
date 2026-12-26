import { newId } from "@handijitcom/data";
import type { AccommodationWorld } from "@handijitcom/engine-accommodation/sqlite";

type Db = AccommodationWorld["data"]["db"];
type Values = Readonly<Record<string, unknown>>;

/** Writes copies of a row that is there already, under a new id and with other values. */
const copier = (db: Db, table: string, id: string) => {
  const base = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as
    Record<string, unknown> | undefined;
  if (base === undefined) throw new Error(`${table}: no row ${id}`);
  const columns = Object.keys(base);
  const insert = db.prepare(
    `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
  );
  return (values: Values): string => {
    const row: Record<string, unknown> = { ...base, id: newId(), ...values };
    insert.run(...(columns.map((column) => row[column]) as never[]));
    return row["id"] as string;
  };
};

export { copier };
