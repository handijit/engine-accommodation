import { addDays } from "@handijitcom/date";
import {
  BOARDS,
  CHANNELS,
  MAX_NIGHTS,
  NATIONALITIES,
} from "@handijitcom/engine-accommodation";
import type {
  FilterValues,
  ReportDefinition,
  ReportGroup,
} from "@handijitcom/report";

import { SLEEPS, sleptAfter } from "./calendar";
import { nightsSql } from "./modules/bookings";
import { roomTitle } from "./modules/rooms";
import { choices, periodOf, within, words } from "./report-parts";
import { agencySales } from "./reports-agency";
import {
  collections,
  income,
  issuedInvoices,
  openAccounts,
  seasons,
} from "./reports-money";
import type { AccommodationWorld } from "./world";

/** Raporlar's headings: the modules that have reports, in order. */
const REPORT_GROUPS: readonly ReportGroup[] = Object.freeze([
  { id: "bookings", label: "Doluluk ve rezervasyon" },
  { id: "agency", label: "Acenta" },
  { id: "folio", label: "Hesaplar" },
  { id: "billing", label: "Para" },
  { id: "stays", label: "Misafir" },
]);

/**
 * How full the house was and will be: the rooms slept in, and those sold for the nights to come,
 * over the rooms that could be sold. A period without an end opens on the first and closes on the
 * last night there is.
 */
const occupancy = (today: () => string): ReportDefinition => ({
  id: "occupancy",
  group: "bookings",
  title: "Doluluk",
  description:
    "Satılan oda, doluluk, ortalama oda fiyatı ve oda başına gelir; geçmişte kalınan, gelecekte satılan geceler. Tutarlar KDV dahildir, opsiyonlar sayılır.",
  keywords: "doluluk oda gece adr revpar ortalama fiyat",
  source: (values: FilterValues) => {
    const now = today();
    const period = periodOf(values);
    const by = values["by"];
    const [key, label] =
      by === "month"
        ? ["substr(h.day, 1, 7)", "substr(h.day, 1, 7) || '-01'"]
        : by === "type"
          ? ["h.type_id", "MIN(h.day)"]
          : ["h.day", "h.day"];
    return {
      sql: `WITH RECURSIVE span (from_on, to_on) AS (SELECT
          COALESCE(?1, (SELECT MIN(arrival_on) FROM accommodation_booking_room WHERE deleted_at IS NULL), '${now}'),
          COALESCE(?2, (SELECT date(MAX(departure_on), '-1 day') FROM accommodation_booking_room
            WHERE deleted_at IS NULL AND status IN ('active','in_house','checked_out')), '${now}')),
        days (day) AS (SELECT from_on FROM span WHERE from_on <= to_on
          UNION ALL SELECT date(day, '+1 day') FROM days, span WHERE day < span.to_on),
        slept AS (${SLEEPS.replaceAll("?1", `'${now}'`)}
          AND r.arrival_on <= (SELECT to_on FROM span)
          AND ${sleptAfter("(SELECT from_on FROM span)")}
          AND r.arrival_on >= date((SELECT from_on FROM span), '-${String(2 * MAX_NIGHTS)} days')),
        nights AS MATERIALIZED (SELECT
            MAX(z.from_on, p.from_on, CASE z.is_slept WHEN 1 THEN '' ELSE '${now}' END) AS from_on,
            MIN(z.to_on, date(p.to_on, '+1 day')) AS to_on,
            COALESCE(m.room_type_id, z.room_type_id) AS type_id, z.nights_json AS nights_json
          FROM slept z CROSS JOIN span p LEFT JOIN accommodation_room m ON m.id = z.room_id),
        -- The rooms of a day are those of the day before, with who came and without who left.
        changes AS (SELECT day, type_id, SUM(change) AS change FROM (
            SELECT from_on AS day, type_id, 1 AS change FROM nights WHERE from_on < to_on
            UNION ALL SELECT to_on, type_id, -1 FROM nights WHERE from_on < to_on) GROUP BY 1, 2),
        -- A night stayed over has no price yet: it is not among the room's own.
        amounts AS (SELECT n.value ->> '$.on' AS day, r.type_id AS type_id, SUM(n.value ->> '$.amount') AS amount
          FROM nights r JOIN json_each(r.nights_json) n
          WHERE n.value ->> '$.on' >= r.from_on AND n.value ->> '$.on' < r.to_on GROUP BY 1, 2),
        sold AS MATERIALIZED (SELECT d.day AS day, y.id AS type_id,
            SUM(COALESCE(c.change, 0)) OVER (PARTITION BY y.id ORDER BY d.day) AS rooms,
            COALESCE(a.amount, 0) AS amount
          FROM days d CROSS JOIN accommodation_room_type y
          LEFT JOIN changes c ON c.day = d.day AND c.type_id = y.id
          LEFT JOIN amounts a ON a.day = d.day AND a.type_id = y.id),
        -- A room is the house's from the day it was written, the first ones from the start, to the
        -- day it was deleted, but for the days it was off sale: what changes today leaves the days
        -- behind as they were. One deleted on the day it was written never was.
        opened AS (SELECT m.id AS id, m.room_type_id AS type_id, m.off_sale_json AS off_sale,
            CASE report_day(m.created_at) WHEN MIN(report_day(m.created_at)) OVER () THEN ''
              ELSE report_day(m.created_at) END AS from_on,
            COALESCE(report_day(m.deleted_at), '9999') AS gone_on
          FROM accommodation_room m
          WHERE m.deleted_at IS NULL OR report_day(m.deleted_at) > report_day(m.created_at)),
        house AS (SELECT d.day AS day, m.type_id AS type_id, COUNT(*) AS rooms
          FROM days d CROSS JOIN opened m
          WHERE m.from_on <= d.day AND m.gone_on > d.day
            -- Most rooms were never off sale nor blocked: they are not asked about day by day.
            AND (m.off_sale = '[]' OR NOT EXISTS (
              SELECT 1 FROM json_each(m.off_sale) o WHERE o.value ->> 'from' <= d.day
                AND COALESCE(o.value ->> 'to', '9999') > d.day))
            AND (m.id NOT IN (SELECT room_id FROM accommodation_room_block WHERE deleted_at IS NULL)
              OR NOT EXISTS (
                SELECT 1 FROM accommodation_room_block b WHERE b.room_id = m.id AND b.deleted_at IS NULL
                  AND b.starts_on <= d.day AND b.ends_on > d.day)) GROUP BY 1, 2),
        -- A night sold is counted though its type has no room on sale.
        filled AS (SELECT s.day AS day, s.type_id AS type_id, s.rooms AS sold, s.amount AS amount,
            MAX(COALESCE(h.rooms, 0), s.rooms) AS rooms
          FROM sold s LEFT JOIN house h ON h.day = s.day AND h.type_id = s.type_id)
        SELECT ${key} AS id, ${label} AS day, ${by === "type" ? "y.name" : "''"} AS type_name,
          SUM(h.sold) AS sold, SUM(h.rooms) AS rooms,
          CAST(ROUND(SUM(h.sold) * 10000.0 / SUM(h.rooms)) AS INTEGER) AS occupancy,
          SUM(h.amount) AS amount,
          CASE WHEN SUM(h.sold) = 0 THEN 0
            ELSE CAST(ROUND(SUM(h.amount) * 1.0 / SUM(h.sold)) AS INTEGER) END AS average,
          CAST(ROUND(SUM(h.amount) * 1.0 / SUM(h.rooms)) AS INTEGER) AS per_room
        FROM filled h JOIN accommodation_room_type y ON y.id = h.type_id
        WHERE h.rooms > 0 GROUP BY ${key}`,
      params: [period.from, period.to],
    };
  },
  rowKey: "id",
  columns: [
    { key: "day", label: "Tarih", kind: "date", sort: true },
    { key: "type_name", label: "Oda tipi", kind: "text" },
    { key: "sold", label: "Satılan gece", kind: "integer", total: "sum" },
    { key: "rooms", label: "Satılabilir gece", kind: "integer", total: "sum" },
    { key: "occupancy", label: "Doluluk", kind: "pct", sort: true },
    { key: "amount", label: "Oda geliri", kind: "money", total: "sum" },
    { key: "average", label: "Ortalama oda fiyatı", kind: "money" },
    { key: "per_room", label: "Oda başına gelir", kind: "money" },
  ],
  filters: [
    { key: "period", label: "Tarih", type: "dateRange", default: "month" },
    {
      key: "by",
      label: "Döküm",
      type: "choice",
      options: [
        { value: "day", label: "Güne göre" },
        { value: "month", label: "Aya göre" },
        { value: "type", label: "Oda tipine göre" },
      ],
      default: "day",
    },
  ],
  sort: { key: "day", direction: "asc" },
});

/** Who is still to come: the days, the rooms and what they were sold for. */
const upcoming = (): ReportDefinition => ({
  id: "upcoming",
  group: "bookings",
  title: "Gelecek rezervasyonlar",
  description:
    "Girişi beklenen odalar, beklenen gelir ve fazla satışların nedenleri; tutarlar KDV dahildir.",
  keywords: "gelecek beklenen geliş fazla satış opsiyon",
  source: `SELECT t.id AS id, t.arrival_on AS arrival_on, t.departure_on AS departure_on,
      b.code AS code, b.contact_name AS name, y.name AS type_name,
      COALESCE(${roomTitle("m")}, 'Atanmadı') AS room, ${nightsSql("t")} AS nights,
      ${words("t.board_code", BOARDS)} AS board, t.total AS amount,
      CASE b.status WHEN 'option' THEN 'Opsiyon' ELSE 'Kesin' END AS state,
      t.overbook_reason AS overbook_reason
    FROM accommodation_booking_room t JOIN accommodation_booking b ON b.id = t.booking_id
    JOIN accommodation_room_type y ON y.id = t.room_type_id
    LEFT JOIN accommodation_room m ON m.id = t.room_id
    WHERE t.deleted_at IS NULL AND t.status = 'active'`,
  rowKey: "id",
  columns: [
    { key: "arrival_on", label: "Giriş", kind: "date", sort: true },
    { key: "departure_on", label: "Çıkış", kind: "date" },
    { key: "code", label: "No", kind: "code" },
    { key: "name", label: "Misafir", kind: "text" },
    { key: "type_name", label: "Oda tipi", kind: "text" },
    { key: "room", label: "Oda", kind: "text" },
    { key: "nights", label: "Gece", kind: "integer", total: "sum" },
    { key: "board", label: "Pansiyon tipi", kind: "text" },
    { key: "state", label: "Durum", kind: "text" },
    { key: "amount", label: "Tutar", kind: "money", total: "sum" },
    { key: "overbook_reason", label: "Fazla satış nedeni", kind: "text" },
  ],
  filters: [
    {
      key: "arrival_on",
      label: "Giriş",
      type: "dateRange",
      column: "arrival_on",
    },
    {
      key: "state",
      label: "Durum",
      type: "choice",
      column: "state",
      options: [
        { value: "Kesin", label: "Kesin" },
        { value: "Opsiyon", label: "Opsiyon" },
      ],
    },
  ],
  sort: { key: "arrival_on", direction: "asc" },
});

/**
 * What did not come: who, why and what it was sold for, with what was kept on that day. One whose
 * booking was deleted on a later day stays on its own.
 */
const cancellations = (): ReportDefinition => ({
  id: "cancellations",
  group: "bookings",
  title: "İptal ve gelmedi",
  description: "İptal edilen ve gelinmeyen rezervasyonlar, nedenleriyle.",
  keywords: "iptal gelmedi neden kanal",
  source: `SELECT b.id AS id, b.cancelled_on AS cancelled_on, b.arrival_on AS arrival_on, b.code AS code,
      b.contact_name AS name, ${words("b.channel", CHANNELS)} AS channel,
      CASE b.status WHEN 'no_show' THEN 'Gelmedi' ELSE 'İptal' END AS state,
      b.cancel_reason AS reason, ${nightsSql("b")} AS nights, b.total AS amount,
      (SELECT COALESCE(SUM(l.amount), 0) FROM accommodation_folio f JOIN accommodation_folio_line l ON l.folio_id = f.id
        WHERE f.booking_id = b.id AND l.about = 'fee' AND l.business_date = b.cancelled_on) AS fee
    FROM accommodation_booking b WHERE b.status IN ('cancelled','no_show')
      AND (b.deleted_at IS NULL OR report_day(b.deleted_at) > b.cancelled_on)`,
  rowKey: "id",
  columns: [
    { key: "cancelled_on", label: "Tarih", kind: "date", sort: true },
    { key: "code", label: "No", kind: "code" },
    { key: "name", label: "Misafir", kind: "text" },
    { key: "arrival_on", label: "Giriş", kind: "date" },
    { key: "nights", label: "Gece", kind: "integer", total: "sum" },
    { key: "channel", label: "Nereden geldi", kind: "text" },
    { key: "state", label: "Durum", kind: "text" },
    { key: "reason", label: "Neden", kind: "text" },
    { key: "amount", label: "Tutar", kind: "money", total: "sum" },
    { key: "fee", label: "Kesinti", kind: "money", total: "sum" },
  ],
  filters: [
    {
      key: "cancelled_on",
      label: "Tarih",
      type: "dateRange",
      column: "cancelled_on",
      default: "month",
    },
    {
      key: "channel",
      label: "Nereden geldi",
      type: "choice",
      column: "channel",
      options: choices(CHANNELS),
    },
  ],
  sort: { key: "cancelled_on", direction: "desc" },
});

/**
 * Where the guests come from. A guest is counted on the day they came, once whatever rooms they
 * changed; the nights are those slept in the period by everyone who was in the house. So a month
 * that is over stays as it was, and the months add up to the year.
 */
const nationalities = (today: () => string): ReportDefinition => ({
  id: "nationalities",
  group: "stays",
  title: "Ülkeye göre misafir",
  description:
    "Dönemde giriş yapan konaklayanlar ve dönemde kalınan geceler, uyruğa göre. Önceden girip dönemde kalanın geceleri de sayılır.",
  keywords: "ülke uyruk yabancı misafir sayısı",
  source: (values: FilterValues) => {
    const period = periodOf(values);
    return {
      sql: `WITH joined AS (SELECT g.id AS id, g.nationality AS nationality, s.entered_on AS entered_on,
            s.night_from AS night_from, COALESCE(s.left_on, ?3) AS to_on,
            -- Who joined a stay later came on that day; who came with it was written in its hour.
            CASE WHEN substr(g.created_at, 1, 13) > substr(s.created_at, 1, 13)
              THEN report_day(g.created_at) ELSE '' END AS joined_on
          FROM accommodation_stay s CROSS JOIN accommodation_stay_guest g ON g.stay_id = s.id
          WHERE g.deleted_at IS NULL AND s.deleted_at IS NULL AND s.night_from <= COALESCE(?2, '9999')
            AND COALESCE(s.left_on, '9999') >= COALESCE(?1, '')),
        slept AS (SELECT nationality, to_on, MAX(entered_on, joined_on) AS came_on,
            CASE WHEN joined_on > entered_on THEN joined_on ELSE night_from END AS from_on,
            EXISTS (SELECT 1 FROM accommodation_guest_notice n WHERE n.stay_guest_id = j.id
              AND n.kind = 'room_change' AND n.deleted_at IS NULL) AS is_moved
          FROM joined j),
        counted AS (SELECT nationality,
            is_moved = 0 AND ${within("came_on")} AS guests,
            MAX(0, CAST(julianday(MIN(to_on, COALESCE(date(?2, '+1 day'), '9999')))
              - julianday(MAX(from_on, COALESCE(?1, ''))) AS INTEGER)) AS nights
          FROM slept)
        SELECT nationality AS id, ${words("nationality", NATIONALITIES)} AS country,
          SUM(guests) AS guests, SUM(nights) AS nights
        FROM counted GROUP BY nationality HAVING SUM(guests) > 0 OR SUM(nights) > 0`,
      params: [period.from, period.to, addDays(today(), 1)],
    };
  },
  rowKey: "id",
  columns: [
    { key: "country", label: "Ülke", kind: "text" },
    {
      key: "guests",
      label: "Giriş yapan",
      kind: "integer",
      total: "sum",
      sort: true,
    },
    {
      key: "nights",
      label: "Dönemde kalınan gece",
      kind: "integer",
      total: "sum",
    },
  ],
  filters: [
    { key: "period", label: "Dönem", type: "dateRange", default: "month" },
  ],
  sort: { key: "guests", direction: "desc" },
});

/** The engine's reports: the screen, printout and Excel of each come from its definition. */
const accommodationReports = (
  world: AccommodationWorld
): readonly ReportDefinition[] => [
  occupancy(world.clock.today),
  upcoming(),
  cancellations(),
  agencySales(),
  income(),
  openAccounts(world.clock.today),
  collections(),
  issuedInvoices(),
  seasons(world),
  nationalities(world.clock.today),
];

export { accommodationReports, REPORT_GROUPS };
