import { seasonOn } from "@handijitcom/domain-pricing";
import {
  CHANNELS,
  FOLIO_KINDS,
  MOVEMENT_KINDS,
  nightsOf,
  PAYMENT_WAYS,
} from "@handijitcom/engine-accommodation";
import type { Season } from "@handijitcom/engine-accommodation";
import type { FilterValues, ReportDefinition } from "@handijitcom/report";

import { LEFT } from "./modules/folio";
import { choices, MOVED, MOVED_KIND, wayOf, words } from "./report-parts";
import type { AccommodationWorld } from "./world";

type Range = { readonly from: string | null; readonly to: string | null };
const periodOf = (values: FilterValues): Range =>
  (values["period"] ?? { from: null, to: null }) as Range;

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
    // The lines are added up from their index before an account or a booking is read: by the day,
    // or by the account where the account is asked about.
    const isByAccount = by === "channel" || by === "payer";
    const unit = isByAccount ? "folio_id" : "business_date";
    const sum = (about: string): string =>
      `SUM(CASE WHEN l.about IN (${about}) THEN l.amount ELSE 0 END)`;
    return {
      sql: `WITH added AS MATERIALIZED (SELECT ${unit} AS ${isByAccount ? "folio_id" : "day"}, about, SUM(amount) AS amount
          FROM accommodation_folio_line WHERE about <> 'money'
            AND business_date >= COALESCE(?1, '') AND business_date <= COALESCE(?2, '9999')
          GROUP BY ${unit}, about)
        SELECT ${key} AS id, ${label} AS name, ${sum("'room','room_discount'")} AS room,
          ${sum("'extra','extra_discount'")} AS extra, ${sum("'lodging_tax'")} AS tax,
          ${sum("'fee'")} AS fee, SUM(l.amount) AS total
        FROM added l ${
          isByAccount
            ? `JOIN accommodation_folio f ON f.id = l.folio_id
        LEFT JOIN accommodation_booking b ON b.id = f.booking_id
        LEFT JOIN accommodation_channel s ON s.id = b.channel_id`
            : ""
        } GROUP BY ${key}`,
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
              AND m.date >= COALESCE(?1, '') AND m.date <= COALESCE(?2, '9999')) x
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
        CASE WHEN ${LEFT} > 0 THEN ${LEFT} END AS "left",
        CASE WHEN ${LEFT} < 0 THEN -(${LEFT}) END AS over, t.due_on AS due_on,
        CASE WHEN t.due_on < ?1 THEN CAST(julianday(?1) - julianday(t.due_on) AS INTEGER) END AS late
      FROM accommodation_folio t JOIN party_account a ON a.id = t.account_id
      JOIN party_contact c ON c.id = a.contact_id
      WHERE t.deleted_at IS NULL AND (t.status = 'open' OR t.kind <> 'guest') AND ${LEFT} <> 0`,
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
      sql: `WITH days AS (SELECT json_extract(value, '$[0]') AS day, json_extract(value, '$[1]') AS season
            FROM json_each(?1)),
          moved AS (
            SELECT d.season AS season, SUM(l.kind = 'room' AND l.reverses_id IS NULL) AS nights,
              SUM(l.amount) AS income, 0 AS expense
            FROM days d CROSS JOIN accommodation_folio_line l
            WHERE l.business_date = d.day AND l.about <> 'money' GROUP BY d.day
            UNION ALL
            SELECT d.season, 0, CASE WHEN ${MOVED_KIND} = 'income' THEN m.amount ELSE 0 END,
              CASE WHEN ${MOVED_KIND} = 'expense' THEN -m.amount ELSE 0 END
            FROM days d CROSS JOIN treasury_movement m WHERE m.date = d.day
              AND m.kind IN ('income','expense','adjustment') AND ${MOVED})
        SELECT season AS id, season, SUM(nights) AS nights, SUM(income) AS income,
          SUM(expense) AS expense, SUM(income) - SUM(expense) AS net FROM moved GROUP BY season`,
      params: [JSON.stringify(days)],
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

export { collections, income, openAccounts, seasons };
