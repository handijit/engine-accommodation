import type { Kurus } from "@handijitcom/decimal";
import {
  isCommercialDocumentError,
  SALES_INVOICE_TYPES,
} from "@handijitcom/domain-commercial-document";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import { documentRecordService } from "@handijitcom/domain-commercial-document/sqlite";
import type {
  CashSession,
  MovementId,
  MovementListRow,
  TreasuryApi,
} from "@handijitcom/domain-treasury";
import {
  accommodationError,
  BOOK_CATEGORIES,
  CARDLESS_VAT_RATES,
  GUEST,
  INVOICE,
  MOVEMENT_KINDS,
  omit,
  PAYMENT,
} from "@handijitcom/engine-accommodation";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Folios } from "../folios";
import { accept, amount, day, id, method, nothing, reason } from "../input";
import { SALES_INVOICE } from "../invoicing";
import type { Invoicing } from "../invoicing";
import type { Payments } from "../payments";
import { MOVED, MOVED_KIND, wayOf } from "../report-parts";
import { closedSessions, closeTills, tillCounts } from "../till-days";
import type { AccommodationWorld } from "../world";

/** Money that goes out: from the till or the bank. */
const wayOut = z.enum(["cash", "wire_transfer"]);

/** The money's rows as a list: the till's, the POS's and the bank's, transfers left out. */
const paymentRecord = ({
  services: { treasury },
}: AccommodationWorld): RecordService => {
  const kinds = MOVEMENT_KINDS.map(({ value }) => value);
  const asRow = (row: MovementListRow): RecordServiceRow => ({
    id: row.id,
    version: 1,
    created_at: row.createdAt,
    updated_at: row.createdAt,
    deleted_at: null,
    number: row.number ?? "",
    date: row.date,
    guest: row.partyAccountId,
    party_name: row.partyName,
    movement_kind: row.kind,
    method: row.method,
    account_name: row.accountName,
    description: row.description,
    amount: row.amount,
    is_taken_back: row.takenBackBy !== null || row.reversedBy !== null,
  });
  const write = (): never => {
    throw accommodationError(
      "WRONG_STATUS",
      "Yazılan tahsilat ve ödeme değişmez; yanlışsa geri alın."
    );
  };
  return {
    list: ({ search, filters, offset, limit }) => {
      const { from, to } = (filters["date"] ?? {}) as {
        from?: string;
        to?: string;
      };
      const page = treasury.movements({
        search,
        kinds: (filters["kind"] ?? kinds) as string[],
        from: from ?? null,
        to: to ?? null,
        partyAccountId: ((filters["guest"] as string[] | undefined)?.[0] ??
          null) as never,
        onlyStanding: true,
        offset,
        limit,
      });
      return { rows: page.rows.map(asRow), total: page.total };
    },
    get: (movement) => {
      const [row] = treasury.movements({ ids: [movement as MovementId] }).rows;
      return row === undefined ? null : asRow(row);
    },
    save: write,
    remove: write,
  };
};

/** The till's own questions said yes to: it reads its own words only. */
type Accepted = Parameters<TreasuryApi["recordMovement"]>[0]["accept"];

/** What a list's row and an open invoice both say of the document. */
type Invoiced = Pick<
  CommercialDocument,
  | "accountId"
  | "finalizedAt"
  | "id"
  | "returnState"
  | "status"
  | "totals"
  | "type"
>;

/** `billing`: what is collected and paid, the invoices, the book, the till and its day end. */
const billingModule = (
  world: AccommodationWorld,
  {
    folios,
    invoicing,
    payments,
  }: {
    readonly folios: Folios;
    readonly invoicing: Invoicing;
    readonly payments: Payments;
  }
): OperationTable => {
  const { bridge, clock, data, operations, outputs, services } = world;
  const { documents, invoices, treasury } = services;

  // --- Invoices --------------------------------------------------------------------------------
  const needInvoice = (documentId: string): CommercialDocument => {
    const document = documents.get(documentId);
    if (
      document === null ||
      !(SALES_INVOICE_TYPES as readonly string[]).includes(document.type)
    )
      throw accommodationError("NOT_FOUND", "Fatura bulunamadı.");
    return document;
  };
  /** What an invoice still asks for: a part given back is not asked for, whatever its account owes. */
  const stillAsked = (
    { id: invoice, returnState, totals }: Invoiced,
    left: number
  ): number => {
    if (returnState === "full") return 0;
    const returned =
      returnState === "partial"
        ? invoices
            .related(invoice)
            .reduce(
              (sum, { id: back }) => sum + needInvoice(back).totals.payable,
              0
            )
        : 0;
    return Math.max(0, Math.min(left, totals.payable - returned));
  };
  /** The account an invoice, or the return of one, is of: every line of it says so. */
  const folioOf = (documentId: string): string =>
    (
      data.db
        .prepare(
          "SELECT origin_id AS id FROM commercialdocument_line WHERE document_id = ? AND deleted_at IS NULL LIMIT 1"
        )
        .get(documentId) as { id: string }
    ).id;
  const invoiceRow = (document: Invoiced) => {
    const folio = folios.need(folioOf(document.id));
    return {
      guest: document.accountId,
      reference: `${folio.code} ${folio.title}`,
      open_amount:
        document.type === SALES_INVOICE &&
        document.finalizedAt !== null &&
        // A cancelled invoice asks for nothing.
        document.status !== "cancelled"
          ? stillAsked(document, payments.leftOf(folio))
          : null,
    };
  };
  // Without a restore: a removed draft is prepared again from its account, which may have
  // another invoice by then.
  const invoiceRecord = omit(
    documentRecordService(documents, {
      types: [...SALES_INVOICE_TYPES],
      row: invoiceRow,
    }),
    "restore"
  );

  /** Makes a return; one of an invoice that was given back whole names the returns there are. */
  const whatIsLeft = <Made>(invoice: string, make: () => Made): Made => {
    try {
      return make();
    } catch (error) {
      if (
        isCommercialDocumentError(error) &&
        error.details["reason"] === "NOTHING_REMAINING"
      )
        throw accommodationError(
          "CONFLICT",
          `Bu faturanın tamamı iade edilmiş: ${invoices
            .related(invoice)
            .map(({ number }) => number)
            .join(", ")}. Yanlışsa önce o iadeyi iptal edin.`
        );
      throw error;
    }
  };

  /** An account's invoice while it is a draft; a return says what its invoice said. */
  const hasOpenVat = ({ finalizedAt, type }: CommercialDocument): boolean =>
    type === SALES_INVOICE && finalizedAt === null;

  // --- The book --------------------------------------------------------------------------------
  const categoriesOf = (kind: "income" | "expense") => {
    const kept = treasury.listCategories({ kind });
    return kept.length > 0
      ? kept.map(({ name }) => name)
      : [...BOOK_CATEGORIES[kind]];
  };
  /** A kind of the book by its name, made the first time it is used. */
  const categoryOf = (kind: "income" | "expense", name: string) => {
    if (treasury.listCategories({ kind }).length === 0)
      for (const ready of BOOK_CATEGORIES[kind])
        treasury.createCategory({ kind, name: ready });
    const found = treasury
      .listCategories({ kind })
      .find(
        (one) =>
          one.name.toLocaleLowerCase("tr") === name.toLocaleLowerCase("tr")
      );
    return (found ?? treasury.createCategory({ kind, name })).id;
  };

  // --- The day end -----------------------------------------------------------------------------
  /**
   * What the POS took since the till was last counted: a day left open overnight is counted with
   * its evening, one opened again without what was counted already. While the till was never
   * counted that is all the POS ever took: what its accounts hold, and no movement is read.
   */
  const cardSince = (till: string): number => {
    const { day, last } = data.db
      .prepare(
        `SELECT MAX(closed_at) AS last, COALESCE(MAX(closing_date), '') AS day
          FROM treasury_session WHERE account_id = ? AND deleted_at IS NULL`
      )
      .get(till) as { last: string | null; day: string };
    const taken = (
      last === null
        ? data.db
            .prepare(
              `SELECT COALESCE(SUM(b.balance), 0) AS total FROM treasury_account a
                JOIN treasury_balance b ON b.account_id = a.id WHERE a.kind = 'pos'`
            )
            .get()
        : data.db
            .prepare(
              `SELECT COALESCE(SUM(m.amount), 0) AS total
                FROM treasury_account a JOIN treasury_movement m ON m.account_id = a.id
                WHERE a.kind = 'pos' AND m.date >= ? AND m.created_at > ?`
            )
            .get(day, last)
    ) as { total: number };
    return taken.total;
  };

  return {
    ...bridge(PAYMENT, paymentRecord(world)),
    ...bridge(INVOICE, invoiceRecord as unknown as RecordService),
    ...operationTable(operations, "billing", {
      "billing.collect": operation({
        input: z
          .object({
            folio: id.nullable().default(null),
            booking: id.nullable().default(null),
            guest: id.nullable().default(null),
            amount,
            method,
            accept,
          })
          .refine(({ folio, booking, guest }) => folio ?? booking ?? guest, {
            path: ["guest"],
            message: "Kimden alındığını seçin.",
          }),
        write: true,
        run: ({
          folio,
          booking,
          guest,
          amount: taken,
          method: how,
          accept: yes,
        }) => {
          if (folio === null && booking === null)
            return payments.collectFrom(guest as string, taken, how, yes);
          return payments.collect(
            folio ?? folios.ensure(booking as string).id,
            taken,
            how,
            yes
          );
        },
      }),
      "billing.refund": operation({
        input: z.object({ folio: id, amount, method: wayOut, reason, accept }),
        write: true,
        run: ({
          folio,
          amount: given,
          method: how,
          reason: why,
          accept: yes,
        }) => payments.refund(folio, given, how, why, yes),
      }),
      // What we owe: an agency's part, a supplier, a guest's money that goes back.
      "billing.pay": operation({
        input: z.object({
          guest: id,
          amount,
          method: wayOut,
          note: z.string().trim().max(200).default(""),
          accept,
        }),
        write: true,
        run: ({ guest, amount: paid, method: how, note, accept: yes }) =>
          payments.pay(guest, paid, how, note, yes),
      }),
      "billing.payment.detail": operation({
        input: z.object({ movement: id }),
        run: ({ movement }) => {
          const [row] = treasury.movements({
            ids: [movement as MovementId],
          }).rows;
          if (row === undefined)
            throw accommodationError("NOT_FOUND", "Tahsilat bulunamadı.");
          const closedAccount = payments.closedOf(row.id);
          return {
            id: row.id,
            number: row.number,
            kind: row.kind,
            method: row.method,
            amount: row.amount,
            currency: row.currency,
            date: row.date,
            partyName: row.partyName,
            description: row.description,
            accountName: row.accountName,
            // Offered only while it can be done: a closed account takes no line.
            undo: closedAccount === null ? row.undo : null,
            closedAccount,
            isTakenBack: row.reversedBy !== null || row.takenBackBy !== null,
          };
        },
      }),
      "billing.collect.reverse": operation({
        input: z.object({ movement: id, reason }),
        write: true,
        run: ({ movement, reason: why }) => ({
          movements: payments.reverse(movement, why),
        }),
      }),

      "billing.book.categories": operation({
        input: nothing,
        run: () => ({
          expense: categoriesOf("expense"),
          income: categoriesOf("income"),
        }),
      }),
      "billing.book.add": operation({
        input: z.object({
          kind: z.enum(["income", "expense"]),
          category: z.string().trim().min(1, "Türünü seçin.").max(60),
          amount,
          method: wayOut,
          note: z.string().trim().max(200).default(""),
          /** The day of the receipt; left out: today. */
          date: day.optional(),
          accept,
        }),
        write: true,
        run: ({
          kind,
          category,
          amount: sum,
          method: how,
          note,
          date,
          accept: yes,
        }) => {
          if (date !== undefined && date > clock.today())
            throw accommodationError(
              "INVALID",
              "İleri tarihli kayıt yazılmaz.",
              "date"
            );
          const { id: movement, number } = treasury.recordMovement({
            kind,
            accountId: treasury.accountFor({ method: how }).id,
            amount: sum as Kurus,
            date: date ?? clock.today(),
            method: how,
            categoryId: categoryOf(kind, category),
            description: note === "" ? category : `${category}: ${note}`,
            accept: yes as Accepted,
          });
          return { id: movement, number };
        },
      }),
      /** What is in the till and at the bank now. */
      "billing.balances": operation({
        input: nothing,
        run: () => {
          const all = treasury.balances().rows;
          const of = (kind: string): number =>
            all
              .filter(({ account }) => account.kind === kind)
              .reduce((sum, { balance }) => sum + balance, 0);
          return { cash: of("cash"), bank: of("bank") };
        },
      }),
      /** Gelir-gider defteri: what came in and went out between two days, by its kind. */
      "billing.book.read": operation({
        input: z.object({ from: day, to: day }),
        run: ({ from, to }) => {
          const rows = data.db
            .prepare(
              `SELECT ${wayOf(MOVED_KIND)} AS way,
                 CASE WHEN m.kind IN ('collection','down_payment') AND m.amount > 0 THEN 'Tahsilat'
                   WHEN m.kind IN ('collection','down_payment','refund') THEN 'Tahsilat iadesi' WHEN ${MOVED_KIND} = 'payment' THEN 'Ödeme'
                   ELSE COALESCE(c.name, 'Diğer') END AS name,
                 SUM(m.amount) AS total, COUNT(*) AS count
               FROM treasury_movement m LEFT JOIN treasury_category c ON c.id = m.category_id
               WHERE m.date BETWEEN ? AND ? AND ${MOVED}
                 AND m.kind IN (${MOVEMENT_KINDS.map(() => "?").join(",")})
               GROUP BY way, name ORDER BY way, ABS(SUM(m.amount)) DESC`
            )
            .all(from, to, ...MOVEMENT_KINDS.map(({ value }) => value)) as {
            way: "in" | "out";
            name: string;
            total: number;
            count: number;
          }[];
          const sum = (way: "in" | "out"): number =>
            rows
              .filter((row) => row.way === way)
              .reduce((total, row) => total + row.total, 0);
          return {
            rows,
            income: sum("in"),
            expense: -sum("out"),
            net: sum("in") + sum("out"),
          };
        },
      }),

      "billing.invoice.draft": operation({
        input: z.object({ folio: id }),
        undo: "Fatura taslağı hazırlandı",
        run: ({ folio }) => {
          if (folios.need(folio).status !== "closed")
            throw accommodationError(
              "WRONG_STATUS",
              "Fatura, hesap kapanınca hazırlanır."
            );
          const drafted =
            invoicing.liveOf(folio).length > 0 ? null : invoicing.draft(folio);
          if (drafted === null)
            throw accommodationError(
              "CONFLICT",
              "Faturalanacak hareket yok; faturası zaten var."
            );
          return drafted;
        },
      }),
      "billing.invoice.return": operation({
        input: z.object({
          invoice: id,
          lines: z
            .array(z.object({ line: id, quantity: z.number().int().min(1) }))
            .min(1)
            .optional(),
        }),
        undo: "İade faturası taslağı hazırlandı",
        run: ({ invoice, lines }) => {
          const { finalizedAt, type } = needInvoice(invoice);
          if (type !== SALES_INVOICE || finalizedAt === null)
            throw accommodationError(
              "WRONG_STATUS",
              "İade faturası yalnız kesilmiş satış faturasından hazırlanır."
            );
          const document = whatIsLeft(invoice, () =>
            invoices.returnDraft(invoice, {
              date: clock.today(),
              ...(lines === undefined ? {} : { lines: lines as never }),
            })
          );
          return { id: document.id, version: document.version };
        },
      }),
      "billing.invoice.vat": operation({
        input: z.object({
          invoice: id,
          version: z.number().int().min(1),
          rate: z
            .number()
            .refine(
              (rate) =>
                rate === world.vatRate() ||
                CARDLESS_VAT_RATES.some(({ value }) => value === rate),
              { error: "KDV oranını seçin." }
            ),
        }),
        undo: "Faturanın KDV oranı değişti",
        run: ({ invoice, rate, version }) => {
          const document = needInvoice(invoice);
          if (!hasOpenVat(document))
            throw accommodationError(
              "WRONG_STATUS",
              "KDV oranı yalnız fatura taslağında değişir."
            );
          return invoicing.setCardlessRate(document, version, rate);
        },
      }),
      /** Why lines of a draft have no VAT; without `lines`, those that say no reason yet. */
      "billing.invoice.exemption": operation({
        input: z.object({
          invoice: id,
          version: z.number().int().min(1),
          exemption: z.string(),
          lines: z.array(id).min(1).optional(),
        }),
        undo: "Faturanın istisna kodu değişti",
        run: ({ invoice, version, exemption, lines }) => {
          needInvoice(invoice);
          const draft = invoices.exempt(invoice, version, exemption, lines);
          return { id: draft.id, version: draft.version };
        },
      }),
      "billing.invoice.issue": operation({
        input: z.object({
          invoice: id,
          version: z.number().int().min(1),
          /** GİB's code of the lines without VAT that have none; null: it was not asked. */
          exemption: z.string().nullable().default(null),
        }),
        write: true,
        run: ({ invoice, version, exemption }) => {
          needInvoice(invoice);
          const issued = invoices.issue(invoice, version, { exemption });
          outputs.render({ output: "invoice", record: issued.id });
          return { id: issued.id, number: issued.number };
        },
      }),
      // The invoice, or the return of one, alone is taken back (its number is never given again): the record, its debt and
      // the money taken for it stay as they are, and it can be invoiced again.
      "billing.invoice.cancel": operation({
        input: z.object({ invoice: id }),
        write: true,
        run: ({ invoice }) => {
          if (needInvoice(invoice).finalizedAt === null)
            throw accommodationError(
              "WRONG_STATUS",
              "Yalnız kesilmiş fatura iptal edilir; taslağı silin."
            );
          const { number } = documents.cancel(invoice, {
            reason: "Yanlış kesildi",
            // Never before the invoice: a draft is of its day, and the file's clock never goes back.
            date: clock.today(),
          });
          return { id: invoice, number };
        },
      }),
      // Who the draft is made out to; the debt stays with whom the record is of.
      "billing.invoice.recipient": operation({
        input: z.object({
          invoice: id,
          version: z.number().int().min(1),
          guest: id,
        }),
        undo: "Faturanın alıcısı değişti",
        run: ({ invoice, version, guest }) => {
          const { finalizedAt, type } = needInvoice(invoice);
          if (type !== SALES_INVOICE || finalizedAt !== null)
            throw accommodationError(
              "WRONG_STATUS",
              "Alıcı yalnız fatura taslağında değişir."
            );
          if (world.record(GUEST.id).get(guest) === null)
            throw accommodationError("NOT_FOUND", "Alıcı bulunamadı.", "guest");
          const draft = documents.updateDraft(invoice, version, {
            accountId: guest,
          });
          return { id: draft.id, version: draft.version };
        },
      }),
      "billing.invoice.detail": operation({
        input: z.object({ invoice: id }),
        run: ({ invoice }) => {
          const document = needInvoice(invoice);
          return {
            document,
            ...invoiceRow(document),
            folio: folioOf(invoice),
            related: invoices.related(invoice),
            /** The rate of the lines that are of no card; null: it is not asked. */
            cardlessRate: hasOpenVat(document)
              ? invoicing.cardlessRate(document)
              : null,
          };
        },
      }),

      "treasury.session.read": operation({
        input: nothing,
        write: true,
        run: () => {
          const till = treasury.accountFor({ method: "cash" });
          const card = cardSince(till.id);
          // Asking for the till opened its day.
          const { id: session } = treasury.currentSession(
            till.id
          ) as CashSession;
          return {
            tills: [
              {
                accountId: till.id,
                summary: treasury.sessionSummary(session),
                comparisons:
                  card === 0 ? [] : [{ label: "Kart", expected: card }],
                lines: [],
              },
            ],
            blockers: [],
          };
        },
      }),
      "treasury.session.close": operation({
        input: z.object({ counts: tillCounts.min(1), accept }),
        write: true,
        run: ({ accept: yes, counts }) => closeTills(world, counts, yes),
      }),
      "treasury.session.list": operation({
        input: z.object({
          /** Any part of the closing day, as the screens write it. */
          search: z.string().trim().default(""),
          /** Only the days counted. */
          closed: z.boolean().default(false),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(200).default(50),
        }),
        run: ({ search, closed, ...page }) =>
          search === "" && !closed
            ? treasury.listSessions(page)
            : closedSessions(treasury, search, page),
      }),
    }),
  };
};

export { billingModule };
