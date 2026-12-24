import type { FilterValues, ReportDefinition } from "@handijitcom/report";

import { SOLD_UNTIL } from "./allotment";

type Range = { readonly from: string | null; readonly to: string | null };

/**
 * What each contract sold of the nights of a period: at the price agreed, the agency's share of
 * it, and how much of its allotment was used. A booking given up is not in it, nor a night a guest
 * who left early was not charged for.
 */
const agencySales = (): ReportDefinition => ({
  id: "agency-sales",
  group: "agency",
  title: "Acenta satışları",
  description:
    "Kontrat başına satılan gece, tutar, komisyon ve kontenjan kullanımı; tutarlar KDV dahil, konaklama vergisi hariçtir.",
  keywords: "acenta kontrat komisyon kontenjan voucher",
  source: (values: FilterValues) => {
    const { from, to } = (values["period"] ?? {
      from: null,
      to: null,
    }) as Range;
    const within = (day: string): string =>
      `${day} >= COALESCE(?1, '') AND ${day} <= COALESCE(?2, '9999')`;
    return {
      sql: `WITH nights AS (SELECT b.contract_id AS contract_id, b.id AS booking_id,
            json_extract(n.value, '$.amount') AS amount, b.commission_pct AS share,
            EXISTS (SELECT 1 FROM accommodation_allotment a WHERE a.contract_id = b.contract_id
              AND a.room_type_id = r.room_type_id AND a.day = json_extract(n.value, '$.on')
              AND a.deleted_at IS NULL) AS is_allotted
          FROM accommodation_booking b JOIN accommodation_booking_room r ON r.booking_id = b.id
          JOIN json_each(r.nights_json) n
          WHERE b.contract_id IS NOT NULL AND b.deleted_at IS NULL AND r.deleted_at IS NULL
            AND b.arrival_on <= COALESCE(?2, '9999') AND b.departure_on > COALESCE(?1, '')
            AND r.status IN ('active','in_house','checked_out')
            AND json_extract(n.value, '$.on') < ${SOLD_UNTIL}
            AND ${within("json_extract(n.value, '$.on')")}),
        sold AS (SELECT contract_id, COUNT(DISTINCT booking_id) AS bookings, COUNT(*) AS nights,
            SUM(amount) AS gross, SUM(CAST(ROUND(amount * share / 10000.0) AS INTEGER)) AS commission,
            SUM(is_allotted) AS used FROM nights GROUP BY contract_id),
        given AS (SELECT contract_id, SUM(rooms) AS rooms FROM accommodation_allotment
          WHERE deleted_at IS NULL AND ${within("day")} GROUP BY contract_id)
        SELECT c.id AS id, cc.name AS agency, c.name AS contract, COALESCE(s.bookings, 0) AS bookings,
          COALESCE(s.nights, 0) AS nights, COALESCE(s.gross, 0) AS gross,
          COALESCE(s.commission, 0) AS commission, COALESCE(s.gross - s.commission, 0) AS net,
          COALESCE(g.rooms, 0) AS allotted, COALESCE(s.used, 0) AS used,
          CASE WHEN COALESCE(g.rooms, 0) = 0 THEN NULL
            ELSE CAST(ROUND(COALESCE(s.used, 0) * 10000.0 / g.rooms) AS INTEGER) END AS usage
        FROM accommodation_agency_contract c JOIN party_account ca ON ca.id = c.account_id
        JOIN party_contact cc ON cc.id = ca.contact_id LEFT JOIN sold s ON s.contract_id = c.id
        LEFT JOIN given g ON g.contract_id = c.id
        WHERE c.deleted_at IS NULL AND (s.nights > 0 OR g.rooms > 0)`,
      params: [from, to],
    };
  },
  rowKey: "id",
  columns: [
    { key: "agency", label: "Acenta", kind: "text" },
    { key: "contract", label: "Kontrat", kind: "text" },
    {
      key: "bookings",
      label: "Rezervasyon",
      kind: "integer",
      total: "sum",
    },
    { key: "nights", label: "Satılan gece", kind: "integer", total: "sum" },
    { key: "gross", label: "Tutar", kind: "money", total: "sum", sort: true },
    { key: "commission", label: "Komisyon", kind: "money", total: "sum" },
    { key: "net", label: "Net", kind: "money", total: "sum" },
    {
      key: "allotted",
      label: "Kontenjan (oda gecesi)",
      kind: "integer",
      total: "sum",
    },
    {
      key: "used",
      label: "Kontenjandan satılan",
      kind: "integer",
      total: "sum",
    },
    { key: "usage", label: "Kullanım", kind: "pct" },
  ],
  filters: [
    { key: "period", label: "Geceler", type: "dateRange", default: "month" },
  ],
  sort: { key: "gross", direction: "desc" },
});

export { agencySales };
