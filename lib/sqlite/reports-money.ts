import { seasonOn } from "@handijitcom/domain-pricing";
import {
  CHANNELS,
  FOLIO_KINDS,
  MOVEMENT_KINDS,
  nightsOf,
  PAYMENT_WAYS,
} from "@handijitcom/engine-accommodation";
import type { Season } from "@handijitcom/engine-accommodation";
import type { ReportDefinition } from "@handijitcom/report";

import { FOLIO_LEFT } from "./folios";
import {
  choices,
  MOVED,
  MOVED_KIND,
  periodOf,
  wayOf,
  within,
  words,
} from "./report-parts";
import type { AccommodationWorld } from "./world";

const ABOUT = [
  { value: "room", label: "Oda ücreti" },
  { value: "extra", label: "Ek hizmet" },
  { value: "lodging_tax", label: "Konaklama vergisi" },
  { value: "fee", label: "İptal kesintisi" },
  { value: "room_discount", label: "Oda indirimi" },
  { value: "extra_discount", label: "Ek hizmet indirimi" },
] as const;

/** What was charged on the accounts, whoever pays it: a line that moved counts once. */
const income = (): ReportDefinition => ({
  id: "income",
  group: "folio",
  title: "Gelir",
  description:
    "Hesaplara yazılan oda ücreti, ek hizmet, vergi ve indirim; KDV dahildir. Geçen geceler ve hesaplara girilen hareketler sayılır.",
  keywords: "gelir ciro oda ücreti ek hizmet konaklama vergisi kanal",
  source: (values) => {
    const { from, to } = periodOf(values);
    const by = values["by"];
    const [key, label] =
      by === "day" || by === "month"
        ? [
            `substr(l.day, 1, ${by === "day" ? "10" : "7"})`,
            by === "day"
              ? "strftime('%d.%m.%Y', l.day)"
              : "substr(l.day, 6, 2) || '.' || substr(l.day, 1, 4)",
          ]
        : by === "channel"
          ? [
              "COALESCE(b.channel_id, b.channel)",
              `COALESCE(s.name, ${words("b.channel", CHANNELS)})`,
            ]
          : by === "payer"
            ? ["f.kind", words("f.kind", FOLIO_KINDS)]
            : ["l.about", words("l.about", ABOUT)];
    const sum = (about: string): string =>
      `SUM(CASE WHEN l.about IN (${about}) THEN l.amount ELSE 0 END)`;
    const sums = `${sum("'room','room_discount'")} AS room, ${sum("'extra','extra_discount'")} AS extra,
          ${sum("'lodging_tax'")} AS tax, ${sum("'fee'")} AS fee, SUM(l.amount) AS total`;
    const lines = `accommodation_folio_line l WHERE l.about <> 'money' AND ${within("l.business_date")}`;
    // The lines are added up from their index before an account or a booking is read: by the day, or
    // whole by the account where the account is asked about.
    return {
      sql:
        by === "channel" || by === "payer"
          ? `WITH added AS MATERIALIZED (SELECT l.folio_id, ${sums} FROM ${lines} GROUP BY l.folio_id)
        SELECT ${key} AS id, ${label} AS name, SUM(l.room) AS room, SUM(l.extra) AS extra,
          SUM(l.tax) AS tax, SUM(l.fee) AS fee, SUM(l.total) AS total
        FROM added l JOIN accommodation_folio f ON f.id = l.folio_id ${
          by === "payer"
            ? ""
            : `LEFT JOIN accommodation_booking b ON b.id = f.booking_id
        LEFT JOIN accommodation_channel s ON s.id = b.channel_id`
        } GROUP BY ${key}`
          : `WITH added AS MATERIALIZED (SELECT l.business_date AS day, l.about, SUM(l.amount) AS amount
          FROM ${lines} GROUP BY l.business_date, l.about)
        SELECT ${key} AS id, ${label} AS name, ${sums} FROM added l GROUP BY ${key}`,
      params: [from, to],
    };
  },
  rowKey: "id",
  columns: [
    { key: "name", label: "Ne", kind: "text", sort: "id" },
    { key: "room", label: "Oda", kind: "money", total: "sum" },
    { key: "extra", label: "Ek hizmet", kind: "money", total: "sum" },
    { key: "tax", label: "Konaklama vergisi", kind: "money", total: "sum" },
    { key: "fee", label: "İptal kesintisi", kind: "money", total: "sum" },
    { key: "total", label: "Toplam", kind: "money", total: "sum", sort: true },
  ],
  filters: [
    { key: "period", label: "Dönem", type: "dateRange", default: "month" },
    {
      key: "by",
      label: "Neye göre",
      type: "choice",
      default: "kind",
      options: [
        { value: "kind", label: "Türüne göre" },
        { value: "day", label: "Güne göre" },
        { value: "month", label: "Aya göre" },
        { value: "channel", label: "Kanala göre" },
        { value: "payer", label: "Ödeyene göre" },
      ],
    },
  ],
  sort: { key: "name", direction: "asc" },
});

/** Tahsilat ve kasa: the money that moved, by its day, its kind and how. */
const collections = (): ReportDefinition => ({
  id: "collections",
  group: "billing",
  title: "Tahsilat ve kasa",
  description:
    "Alınan ve ödenen para; gününe, türüne ve ödeme şekline göre. Aynı gün geri alınan hareket sayılmaz; sonra geri alınan, geri alındığı gün düşer.",
  keywords: "tahsilat kasa nakit kart havale ödeme gider iade",
  source: (values) => {
    const { from, to } = periodOf(values);
    return {
      sql: `SELECT date || kind || COALESCE(method, '') AS id, date,
          ${words("kind", MOVEMENT_KINDS)} AS kind, ${words("method", PAYMENT_WAYS)} AS method,
          COUNT(*) AS count, SUM(CASE way WHEN 'in' THEN amount ELSE 0 END) AS income,
          SUM(CASE way WHEN 'out' THEN -amount ELSE 0 END) AS expense, SUM(amount) AS net
        FROM (SELECT m.date AS date, ${MOVED_KIND} AS kind, m.method AS method, m.amount AS amount,
              ${wayOf(MOVED_KIND)} AS way
            FROM treasury_movement m
            WHERE ${MOVED}
              AND m.kind IN (${MOVEMENT_KINDS.map(({ value }) => `'${value}'`).join(",")})
              AND ${within("m.date")}) x
        GROUP BY x.date, x.kind, x.method`,
      params: [from, to],
    };
  },
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "kind", label: "Tür", kind: "text" },
    { key: "method", label: "Ödeme türü", kind: "text" },
    { key: "count", label: "Adet", kind: "integer", total: "sum" },
    { key: "income", label: "Giren", kind: "money", total: "sum" },
    { key: "expense", label: "Çıkan", kind: "money", total: "sum" },
    { key: "net", label: "Net", kind: "money", total: "sum" },
  ],
  filters: [
    { key: "period", label: "Dönem", type: "dateRange", default: "month" },
    {
      key: "method",
      label: "Ödeme türü",
      type: "choice",
      column: "method",
      options: choices(PAYMENT_WAYS),
    },
  ],
  sort: { key: "date", direction: "desc" },
});

/** Açık hesaplar: every account with something left on it, and how late it is. */
const openAccounts = (today: () => string): ReportDefinition => ({
  id: "open-accounts",
  group: "folio",
  title: "Açık hesaplar",
  description:
    "Kalanı ya da fazla ödemesi olan hesaplar: içeridekiler, kapanıp ödenmesi beklenen firma ve acenta hesapları.",
  keywords: "açık hesap borç kalan gecikme acenta firma",
  source: () => ({
    sql: `SELECT t.id AS id, t.code AS code, c.name AS name, ${words("t.kind", FOLIO_KINDS)} AS kind,
        CASE t.status WHEN 'open' THEN 'Açık' ELSE 'Kapalı' END AS state, t.charged AS charged,
        CASE WHEN ${FOLIO_LEFT} > 0 THEN ${FOLIO_LEFT} END AS "left",
        CASE WHEN ${FOLIO_LEFT} < 0 THEN -(${FOLIO_LEFT}) END AS over, t.due_on AS due_on,
        CASE WHEN t.due_on < ?1 THEN CAST(julianday(?1) - julianday(t.due_on) AS INTEGER) END AS late
      FROM accommodation_folio t JOIN party_account a ON a.id = t.account_id
      JOIN party_contact c ON c.id = a.contact_id
      WHERE t.deleted_at IS NULL AND (t.status = 'open' OR t.kind <> 'guest') AND ${FOLIO_LEFT} <> 0`,
    params: [today()],
  }),
  rowKey: "id",
  columns: [
    { key: "code", label: "No", kind: "text" },
    { key: "name", label: "Kimin", kind: "text" },
    { key: "kind", label: "Tür", kind: "text" },
    { key: "state", label: "Durum", kind: "text" },
    { key: "charged", label: "Borç", kind: "money", total: "sum" },
    { key: "left", label: "Kalan", kind: "money", total: "sum", sort: true },
    { key: "over", label: "Fazla ödeme", kind: "money", total: "sum" },
    { key: "due_on", label: "Ödeme tarihi", kind: "date" },
    { key: "late", label: "Gecikme (gün)", kind: "integer" },
  ],
  filters: [],
  sort: { key: "left", direction: "desc" },
});

/** The VAT rates an invoice's own column is given for, in hundredths of a percent. */
const VAT_COLUMNS = [100, 1_000, 2_000] as const;
/** Kesilen faturalar: what the accountant asks for, invoice by invoice and added up below. */
const issuedInvoices = (): ReportDefinition => ({
  id: "issued-invoices",
  group: "billing",
  title: "Kesilen faturalar",
  description:
    "Kesilen her fatura: matrah, orana göre KDV, konaklama vergisi ve toplam. İptal edilen sıfır, iade faturası eksi yazılır; taslaklar sayılmaz.",
  keywords: "fatura kdv matrah konaklama vergisi muhasebe iade iptal beyan",
  source: (values) => {
    const { from, to } = periodOf(values);
    // A cancelled one has its number and its row, and comes to nothing.
    const signed = (amount: string): string =>
      `COALESCE(CASE WHEN d.is_cancelled THEN 0 WHEN d.type = 'sales_return' THEN -${amount} ELSE ${amount} END, 0)`;
    return {
      sql: `WITH issued AS MATERIALIZED (SELECT d.id, d.date, d.number, d.party_name, d.type, d.grand_total,
            EXISTS (SELECT 1 FROM commercialdocument_event e WHERE e.document_id = d.id AND e.kind = 'cancelled') AS is_cancelled
          FROM commercialdocument_document d
          WHERE d.type IN ('sales_invoice','sales_return') AND d.deleted_at IS NULL
            AND d.status = 'final' AND ${within("d.date")}),
        taxes AS MATERIALIZED (SELECT x.document_id,
            SUM(CASE x.tax_type WHEN 'kdv' THEN x.base_amount END) AS base,
            SUM(CASE x.tax_type WHEN 'kdv' THEN x.amount END) AS vat,
            ${VAT_COLUMNS.map((rate) => `SUM(CASE WHEN x.tax_type = 'kdv' AND x.tax_rate = ${String(rate)} THEN x.amount END) AS vat_${String(rate)}`).join(", ")},
            SUM(CASE x.tax_type WHEN 'diger' THEN x.amount END) AS lodging
          FROM issued i JOIN commercialdocument_tax x ON x.document_id = i.id GROUP BY x.document_id)
        SELECT d.id AS id, d.date AS date, d.number AS number, d.party_name AS buyer,
          CASE WHEN d.is_cancelled THEN 'İptal' WHEN d.type = 'sales_return' THEN 'İade' ELSE 'Fatura' END AS kind,
          ${["base", ...VAT_COLUMNS.map((rate) => `vat_${String(rate)}`), "vat", "lodging"].map((key) => `${signed(`x.${key}`)} AS ${key}`).join(", ")},
          ${signed("d.grand_total")} AS total
        FROM issued d LEFT JOIN taxes x ON x.document_id = d.id`,
      params: [from, to],
    };
  },
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "number", label: "No", kind: "text" },
    { key: "buyer", label: "Alıcı", kind: "text" },
    { key: "kind", label: "Tür", kind: "text" },
    { key: "base", label: "Matrah", kind: "money", total: "sum" },
    ...VAT_COLUMNS.map((rate) => ({
      key: `vat_${String(rate)}`,
      label: `KDV %${String(rate / 100)}`,
      kind: "money" as const,
      total: "sum" as const,
    })),
    { key: "vat", label: "KDV toplamı", kind: "money", total: "sum" },
    { key: "lodging", label: "Konaklama vergisi", kind: "money", total: "sum" },
    { key: "total", label: "Toplam", kind: "money", total: "sum", sort: true },
  ],
  filters: [
    { key: "period", label: "Dönem", type: "dateRange", default: "month" },
  ],
  sort: { key: "date", direction: "asc" },
});

/** Sezon özeti: what each season of the price list slept, earned and cost. */
const seasons = ({
  clock,
  data: { db },
  setting,
}: AccommodationWorld): ReportDefinition => ({
  id: "seasons",
  group: "billing",
  title: "Sezon özeti",
  description:
    "Sezon başına satılan gece, gelir, gider ve net. Gelir KDV dahildir; gider, defterdeki giderlerdir.",
  keywords: "sezon yaz kış gelir gider net",
  source: (values) => {
    const { from, to } = periodOf(values);
    const [first, last] = [
      from ??
        (
          db
            .prepare(
              `SELECT MIN(day) AS day FROM (SELECT MIN(business_date) AS day FROM accommodation_folio_line
               UNION ALL SELECT MIN(date) FROM treasury_movement)`
            )
            .get() as { day: string | null }
        ).day ??
        clock.today(),
      to ?? clock.today(),
    ];
    const list = setting<readonly Season[]>("pricing.seasons");
    const ranges = list.map((one) => ({
      season: one.code,
      from: one.from,
      to: one.to,
    }));
    const nameOf = new Map(list.map(({ code, name }) => [code, name]));
    const days = [
      ...nightsOf({ arrivalOn: first, departureOn: last }),
      last,
    ].map((day) => [
      day,
      nameOf.get(seasonOn(ranges, day) ?? "") ?? "Sezon dışı",
    ]);
    return {
      // Each day is added up by itself, from the lines' index alone, and then told its season.
      sql: `WITH days AS MATERIALIZED (SELECT json_extract(value, '$[0]') AS day, json_extract(value, '$[1]') AS season
            FROM json_each(?1)),
          moved AS (
            SELECT l.business_date AS day, SUM(l.kind = 'room' AND l.reverses_id IS NULL) AS nights,
              SUM(l.amount) AS income, 0 AS expense
            FROM accommodation_folio_line l
            WHERE l.business_date >= ?2 AND l.business_date <= ?3 AND l.about <> 'money' GROUP BY l.business_date
            UNION ALL
            SELECT m.date, 0, SUM(CASE WHEN ${MOVED_KIND} = 'income' THEN m.amount ELSE 0 END),
              SUM(CASE WHEN ${MOVED_KIND} = 'expense' THEN -m.amount ELSE 0 END)
            FROM treasury_movement m WHERE m.date >= ?2 AND m.date <= ?3
              AND m.kind IN ('income','expense','adjustment') AND ${MOVED} GROUP BY m.date)
        SELECT d.season AS id, d.season AS season, SUM(x.nights) AS nights, SUM(x.income) AS income,
          SUM(x.expense) AS expense, SUM(x.income) - SUM(x.expense) AS net
        FROM moved x JOIN days d ON d.day = x.day GROUP BY d.season`,
      params: [JSON.stringify(days), first, last],
    };
  },
  rowKey: "id",
  columns: [
    { key: "season", label: "Sezon", kind: "text" },
    { key: "nights", label: "Gece", kind: "integer", total: "sum" },
    { key: "income", label: "Gelir", kind: "money", total: "sum", sort: true },
    { key: "expense", label: "Gider", kind: "money", total: "sum" },
    { key: "net", label: "Net", kind: "money", total: "sum" },
  ],
  filters: [
    { key: "period", label: "Dönem", type: "dateRange", default: "year" },
  ],
  sort: { key: "income", direction: "desc" },
});

export { collections, income, issuedInvoices, openAccounts, seasons };
