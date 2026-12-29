import {
  commercialDocumentLiveData,
  commercialDocumentPrintData,
  commercialDocumentTemplates,
  mergeCommercialDocumentTexts,
} from "@handijitcom/domain-commercial-document";
import type {
  CommercialDocument,
  RecordRef,
} from "@handijitcom/domain-commercial-document";
import {
  accountStatementData,
  accountStatementFile,
  accountStatementTemplate,
} from "@handijitcom/domain-party";
import type { AccountId } from "@handijitcom/domain-party";
import {
  receiptLiveData,
  receiptPrintData,
  sessionPrintData,
  treasuryTemplates,
} from "@handijitcom/domain-treasury";
import {
  accommodationError,
  BOOKING,
  CONTRACT,
  DISCOUNT_SOURCE,
  discountLabel,
  discountOf,
  discountOn,
  FOLIO_RECORD,
  GUEST,
  ID_KINDS,
  LOST_ITEM,
  nationalityName,
  nightCount,
  OUTPUT_NAMES,
  ROOM_TASKS,
  tariffLines,
  leftLabel,
  withLodgingTax,
} from "@handijitcom/engine-accommodation";
import type {
  AgreedNight,
  CancelRule,
  ChildRate,
  LodgingTaxRate,
  Season,
} from "@handijitcom/engine-accommodation";
import type { OutputName } from "@handijitcom/doc-template/sqlite";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import { formatPhone } from "@handijitcom/tr";

import { breakfastOf } from "./breakfast";
import type { Closing } from "./closing";
import type { Bookings } from "./bookings";
import { FOLIO } from "./folios";
import type { Folios } from "./folios";
import { LODGING_TAX_CODE, SALES_INVOICE } from "./invoicing";
import { money, shownDay } from "./money";
import { boardLabel } from "./quote";
import { needContract } from "./contracts";
import { priceList } from "./modules/pricing";
import { boardOf } from "./modules/housekeeping";
import { roomTitle } from "./modules/rooms";
import type { Payments } from "./payments";
import { createStatement, STATEMENT_ABOUT } from "./statement";
import {
  BREAKFAST_LIST,
  AUDIT_REPORT,
  CLEANING_LIST,
  CONFIRMATION,
  CONTRACT_SUMMARY,
  downPayment,
  FOLIO_STATEMENT,
  GUEST_LIST,
  INVOICE_PAID_PARTIAL,
  LOST_ITEM_RECORD,
  PRIVACY_NOTICE,
  REGISTRATION_CARD,
} from "./templates";
import type { AccommodationWorld } from "./world";

/** A room is sold by the night; the e-document's unit list has the day alone (DAY). */
const INVOICE_TEXTS = mergeCommercialDocumentTexts({
  print: { units: { DAY: "gece" } },
});

type Company = Parameters<typeof receiptPrintData>[1]["company"];
type Params = Readonly<Record<string, unknown>>;
const nameOf = (code: string): string => OUTPUT_NAMES[code] as string;
type Printed = Readonly<Record<string, unknown>>;
/** A paper as a file: whose it is as it was printed, the paper, its number or its days. */
const fileOf = (
  document: string,
  of: unknown,
  detail: unknown
): OutputName => ({
  of: of as string | null,
  document,
  detail: detail as string | null,
});
/** The name in a part of what is printed (`guest`, `party`, `folio`). */
const nameIn = (printed: Printed, part: string): unknown =>
  (printed[part] as Readonly<Record<string, unknown>>)["name"];
const heading = (code: string) => ({
  document: {
    title: nameOf(code).toLocaleUpperCase("tr-TR"),
    subtitle: "",
  },
});

/** The house's papers (engine document section 6.4), each with what it reads. */
const registerOutputs = (
  world: AccommodationWorld,
  bookings: Bookings,
  folios: Folios,
  closing: Pick<Closing, "figuresOf" | "need">,
  payments: Pick<Payments, "leftOf">
): void => {
  const { clock, data, outputs, services, setting } = world;
  const { documents, treasury } = services;
  const need = (
    record: string,
    id: string,
    message: string
  ): RecordServiceRow => {
    const row = world.record(record).get(id);
    if (row === null) throw accommodationError("NOT_FOUND", message);
    return row;
  };
  /** The house as a paper names it: by its legal title when it has one. */
  const firmOf = (company: unknown) => {
    const { name, legalName } = company as {
      name: string;
      legalName?: string | null;
    };
    return { firm: legalName ? legalName : name };
  };

  /** The stay the accounts are of, as a paper says what it is for. */
  const stayOf = (
    accounts: readonly string[]
  ): {
    readonly purpose?: string;
    readonly about?: readonly { label: string; value: string }[];
  } => {
    const booked = [
      ...new Set(accounts.map((folio) => folios.need(folio).booking_id)),
    ].map((booking) => need(BOOKING.id, booking, "Rezervasyon bulunamadı."));
    if (booked.length === 0) return {};
    return {
      purpose: booked
        .map(({ arrival_on: from, departure_on: to, room_codes: rooms }) =>
          [
            ...(rooms === null ? [] : [`Oda ${rooms as string}`]),
            `${shownDay(from as string)} – ${shownDay(to as string)} konaklaması`,
          ].join(", ")
        )
        .join("; "),
      about: [
        {
          label: "Rezervasyon",
          value: booked.map(({ code }) => code as string).join(", "),
        },
      ],
    };
  };
  const accountsOf = data.db.prepare(
    `SELECT DISTINCT folio_id AS folio FROM accommodation_folio_line
     WHERE source_id = ? AND about = 'money' AND reverses_id IS NULL`
  );
  /** What a receipt prints: beside its money whose phone, and the stay it was paid for. */
  const receiptOf = (movement: string, company: Company) => {
    const receipt = treasury.receiptData(movement as never);
    const { partyAccountId } = treasury.getMovement(movement as never);
    const phone =
      partyAccountId === null
        ? null
        : world.record(GUEST.id).get(partyAccountId)?.["phone"];
    const accounts = (accountsOf.all(movement) as { folio: string }[]).map(
      ({ folio }) => folios.need(folio)
    );
    // The till names the account it was taken on; the paper names who paid and the stay already.
    const isNamed = accounts.some(
      ({ code, title: name }) => receipt.description === `${code} ${name}`
    );
    return receiptPrintData(
      isNamed ? { ...receipt, description: null } : receipt,
      {
        company,
        ...(typeof phone === "string"
          ? { partyPhone: formatPhone(phone) }
          : {}),
        ...stayOf(accounts.map(({ id }) => id)),
      }
    );
  };

  // --- Money ---------------------------------------------------------------------------------
  const templates = treasuryTemplates();
  const title = (code: string) => (movement: string) =>
    `${nameOf(code)} ${treasury.receiptData(movement as never).number}`;
  const live = (movement: string) =>
    receiptLiveData(treasury.receiptData(movement as never));
  outputs.register({
    code: "payment",
    layouts: {
      "receipt-80": templates.receiptRoll,
      "A5-landscape": templates.receipt,
    },
    title: title("payment"),
    fileName: (_id, _params, printed) =>
      fileOf(nameOf("payment"), printed["party"], printed["number"]),
    data: receiptOf,
    frozen: () => true,
    live,
  });
  outputs.register({
    code: "down-payment",
    layouts: {
      "receipt-80": downPayment(true),
      "A5-landscape": downPayment(false),
    },
    title: title("down-payment"),
    fileName: (_id, _params, printed) =>
      fileOf(nameOf("down-payment"), printed["party"], printed["number"]),
    data: (movement, company) => {
      const { amount, sourceId } = treasury.getMovement(movement as never);
      const booking = bookings.need(folios.need(sourceId as string).booking_id);
      return {
        ...receiptOf(movement, company),
        subject: `${booking.code} numaralı rezervasyon (${shownDay(booking["arrival_on"] as string)} – ${shownDay(booking["departure_on"] as string)})`,
        amount,
      };
    },
    frozen: () => true,
    live,
  });
  outputs.register({
    code: "cash-close",
    layouts: { A4: templates.closing, "receipt-80": templates.closingRoll },
    fileName: (_id, _params, printed) =>
      fileOf(
        nameOf("cash-close"),
        printed["account"],
        printed["closingDate"] ?? printed["openingDate"]
      ),
    data: (session, company) =>
      sessionPrintData(treasury.sessionSummary(session as never), { company }),
    frozen: (session) =>
      treasury.sessionSummary(session as never).session.status === "closed",
  });

  // --- The invoice ---------------------------------------------------------------------------
  const documentOf = (id: string): CommercialDocument => {
    const document = documents.get(id);
    if (document === null)
      throw accommodationError("NOT_FOUND", "Fatura bulunamadı.");
    return document;
  };
  /** What was paid for an invoice and what is left of it: a paper says nothing of other debts. */
  const paidOf = ({ lines, totals, type }: CommercialDocument) => {
    if (type !== SALES_INVOICE) return { isPaidFor: false };
    const [{ origin }] = lines as [CommercialDocument["lines"][number]];
    const left = Math.min(
      totals.payable,
      Math.max(0, payments.leftOf(folios.need((origin as RecordRef).id)))
    );
    const paid = totals.payable - left;
    return { isPaidFor: paid > 0, paidFor: paid, leftOver: left };
  };
  const invoiceName = ({ type }: CommercialDocument): string =>
    type === SALES_INVOICE ? "Fatura" : "İade faturası";
  outputs.register({
    code: "invoice",
    layouts: {
      A4: commercialDocumentTemplates(undefined, {
        beforeFooter: INVOICE_PAID_PARTIAL,
      }).invoice,
    },
    title: (id) => {
      const document = documentOf(id);
      return [invoiceName(document), document.number].filter(Boolean).join(" ");
    },
    fileName: (id, _params, printed) => {
      const document = documentOf(id);
      return fileOf(
        invoiceName(document),
        nameIn(printed, "party"),
        document.number ?? "taslak"
      );
    },
    data: (id, company) => {
      const document = documentOf(id);
      const printed = commercialDocumentPrintData(document, {
        company,
        texts: INVOICE_TEXTS,
        ...stayOf(
          document.lines
            .slice(0, 1)
            .flatMap(({ origin }) =>
              origin?.type === FOLIO ? [origin.id as string] : []
            )
        ),
      });
      return {
        ...printed,
        // The law asks for the lodging tax by its own name (Gider Vergileri Kanunu md. 34).
        taxes: (
          printed as unknown as {
            taxes: readonly { code: string; label: string }[];
          }
        ).taxes.map((tax) =>
          tax.code === LODGING_TAX_CODE
            ? { ...tax, label: "Konaklama vergisi" }
            : tax
        ),
        ...paidOf(document),
      };
    },
    frozen: (id) => documentOf(id).finalizedAt !== null,
    live: (id) => commercialDocumentLiveData(documentOf(id)),
  });

  // --- The accounts --------------------------------------------------------------------------
  outputs.register({
    code: "folio-statement",
    layouts: { A4: FOLIO_STATEMENT },
    title: (id) => `${nameOf("folio-statement")} ${folios.need(id).code}`,
    fileName: (id, _params, printed) =>
      fileOf(
        nameOf("folio-statement"),
        nameIn(printed, "folio"),
        folios.need(id).code
      ),
    data: (id, company) => {
      const row = folios.need(id);
      const shown = need(FOLIO_RECORD.id, id, "Hesap bulunamadı.");
      const booking = bookings.need(row.booking_id);
      const standing = folios.standing(id);
      // The whole booking's discount is said once, under the lines.
      const isDiscount = ({ source_type }: { source_type: string }): boolean =>
        source_type === DISCOUNT_SOURCE;
      const lines = standing.filter((line) => !isDiscount(line));
      const discount = standing
        .filter(isDiscount)
        .reduce((sum, { amount }) => sum - amount, 0);
      const coming = row.status === "open" ? folios.coming(row) : 0;
      return {
        company,
        ...heading("folio-statement"),
        today: clock.today(),
        folio: {
          code: row.code,
          name: shown["party_name"],
          phone: formatPhone(
            world.record(GUEST.id).get(row.account_id)?.["phone"]
          ),
          booking: booking.code,
          rooms: shown["rooms"],
          days: `${shownDay(booking["arrival_on"] as string)} – ${shownDay(booking["departure_on"] as string)}`,
        },
        lines: lines.map(({ about, amount, business_date, description }) => ({
          date: business_date,
          description,
          hasCharge: about !== "money",
          charge: amount,
          hasPaid: about === "money",
          paid: -amount,
        })),
        hasDiscount: discount !== 0,
        subtotal: row.charged + discount,
        discountLabel: discountLabel(discountOf(booking)),
        discount: -discount,
        charged: row.charged,
        paid: row.paid,
        leftLabel: leftLabel(row.charged - row.paid, coming),
        left: Math.abs(row.charged - row.paid),
        hasComing: coming > 0,
        coming,
      };
    },
  });
  const statement = createStatement(world);
  const statementOf = (id: string, { from, to }: Params) => {
    const guest = need(GUEST.id, id, "Misafir bulunamadı.");
    return {
      aboutLabel: STATEMENT_ABOUT,
      statement: statement(id as AccountId, {
        ...(typeof from === "string" ? { from } : {}),
        ...(typeof to === "string" ? { to } : {}),
      }),
      customer: {
        name: guest["name"] as string,
        phone: guest["phone"] as string | null,
        taxNumber: guest["tax_number"] as string | null,
        address:
          [guest["address"], guest["district"], guest["city"]]
            .filter(Boolean)
            .join(", ") || null,
      },
      // The house owes a supplier: the statement says what they were paid, not what they paid.
      isSupplier: guest["kind"] === "supplier",
      today: clock.today(),
    };
  };
  outputs.register({
    code: "account-statement",
    layouts: { A4: accountStatementTemplate({ aboutLabel: STATEMENT_ABOUT }) },
    title: (id) =>
      `${nameOf("account-statement")} · ${need(GUEST.id, id, "Misafir bulunamadı.")["name"] as string}`,
    fileName: (_id, { from, to }, printed) =>
      fileOf(
        nameOf("account-statement"),
        nameIn(printed, "customer"),
        [from, to ?? clock.today()]
          .filter((day) => typeof day === "string")
          .join(" ")
      ),
    data: (id, company, params) => ({
      company,
      ...accountStatementData(statementOf(id, params)),
    }),
    // The package's own name says no guest: without it the file is named as the PDF is.
    excel: (id, params) => ({
      tables: accountStatementFile(statementOf(id, params)).tables,
    }),
  });

  // --- The booking and the stay --------------------------------------------------------------
  const typeName = data.db.prepare(
    "SELECT name FROM accommodation_room_type WHERE id = ?"
  );
  outputs.register({
    code: "confirmation",
    layouts: { A4: CONFIRMATION },
    title: (id) => `${nameOf("confirmation")} ${bookings.need(id).code}`,
    fileName: (_id, _params, printed) =>
      fileOf(nameOf("confirmation"), nameIn(printed, "guest"), printed["code"]),
    data: (id, company) => {
      const booking = need(BOOKING.id, id, "Rezervasyon bulunamadı.");
      const rates = setting<readonly LodgingTaxRate[]>("folio.lodgingTax");
      const rule = setting<CancelRule | null>("bookings.cancelRule");
      const rows = bookings
        .rowsOf(id)
        .filter(({ status }) => status !== "cancelled" && status !== "no_show");
      if (rows.length === 0)
        throw accommodationError(
          "WRONG_STATUS",
          "İptal edilen rezervasyonun teyidi basılmaz."
        );
      const rooms = rows.map((row) => {
        const children = (JSON.parse(row.child_ages_json) as unknown[]).length;
        return {
          name: (typeName.get(row.room_type_id) as { name: string }).name,
          from: row.arrival_on,
          to: row.departure_on,
          nights: nightCount({
            arrivalOn: row.arrival_on,
            departureOn: row.departure_on,
          }),
          people:
            children === 0
              ? String(row.adults)
              : `${String(row.adults)} yetişkin, ${String(children)} çocuk`,
          board: boardLabel(row.board_code),
          total: withLodgingTax(
            JSON.parse(row.nights_json) as AgreedNight[],
            rates
          ).total,
        };
      });
      const subtotal = rooms.reduce((sum, room) => sum + room.total, 0);
      const given = discountOf(bookings.need(id));
      const discount = discountOn(given, subtotal);
      const total = subtotal - discount;
      const paid = folios
        .ofBooking(id)
        .reduce((sum, folio) => sum + folio.paid, 0);
      const until = booking["option_until"] as string | null;
      // What the house agreed with the agency is not the guest's to read.
      const isPriced = !folios.isAgencyPaid(id);
      return {
        company,
        ...firmOf(company),
        ...heading("confirmation"),
        code: booking["code"],
        today: clock.today(),
        guest: {
          name: booking["contact_name"],
          phone: formatPhone(booking["phone"]),
        },
        checkIn: setting<string>("core.checkInTime"),
        checkOut: setting<string>("core.checkOutTime"),
        rooms: rooms.map((room) => ({ ...room, isPriced })),
        isPriced,
        hasDiscount: discount > 0,
        subtotal,
        discountLabel: discountLabel(given),
        discount: -discount,
        total,
        paid,
        left: total - paid,
        optionText:
          booking["state"] !== "option" || until === null
            ? ""
            : `${shownDay(until.slice(0, 10))} ${until.slice(11)}`,
        hasRule: rule !== null,
        rule: rule ?? {},
      };
    },
  });
  outputs.register({
    code: "contract-summary",
    layouts: { A4: CONTRACT_SUMMARY },
    title: (id) =>
      `${nameOf("contract-summary")} ${needContract(world, id).code}`,
    fileName: (id, _params, printed) =>
      fileOf(
        nameOf("contract-summary"),
        (printed["contract"] as RecordServiceRow)["agency"],
        needContract(world, id).code
      ),
    data: (id, company) => {
      const { childRates, commission, early, releaseDays } = needContract(
        world,
        id
      );
      const { current } = priceList(world, id);
      const lines = tariffLines(current?.rows ?? []);
      const seasons = setting<readonly Season[]>("pricing.seasons");
      const used = seasons.filter(({ code }) =>
        lines.some(({ season }) => season === code)
      );
      const price = (amount: number | null): string =>
        amount === null ? "–" : money(amount);
      const rates =
        childRates.length > 0
          ? childRates
          : setting<readonly ChildRate[]>("pricing.childRates");
      return {
        company,
        ...heading("contract-summary"),
        today: clock.today(),
        contract: need(CONTRACT.id, id, "Acenta kontratı bulunamadı."),
        rate:
          commission === 0
            ? "Net: acenta aşağıdaki fiyatı öder"
            : `Komisyonlu: fiyattan %${(commission / 100).toLocaleString("tr-TR")} düşülür`,
        release: `Satılmayan oda ${String(releaseDays)} gün önce genel satışa döner`,
        hasPrices: lines.length > 0,
        pricesFrom: current?.effectiveFrom ?? null,
        prices: lines.map((line) => ({
          type: (typeName.get(line.roomTypeId) as { name: string }).name,
          board: boardLabel(line.board),
          season:
            used.find(({ code }) => code === line.season)?.name ??
            (used.length === 0 ? "Her gün" : "Sezon dışı"),
          price: price(line.price),
          weekend: price(line.weekend),
          single: price(line.single),
          extra: price(line.extra),
          minNights: line.minNights,
        })),
        hasSeasons: used.length > 0,
        seasons: used
          .map(
            ({ from, name, to }) =>
              `${name} ${shownDay(from)} – ${shownDay(to)}`
          )
          .join(", "),
        children:
          rates.length === 0
            ? "Ek kişi gibi hesaplanır."
            : `${[...rates]
                .sort((one, other) => one.to - other.to)
                .map(({ percent, to }) =>
                  percent === 0
                    ? `${String(to)} yaşa kadar ücretsiz`
                    : `${String(to)} yaşa kadar ek kişi fiyatından %${String(percent)}`
                )
                .join(", ")}.`,
        early:
          early.length === 0
            ? "Yok."
            : `${[...early]
                .sort((one, other) => one.until.localeCompare(other.until))
                .map(
                  ({ percent, until }) =>
                    `${shownDay(until)} gününe kadar yapılan rezervasyonda %${String(percent)}`
                )
                .join(", ")}.`,
      };
    },
  });
  outputs.register({
    code: "registration-card",
    layouts: { A5: REGISTRATION_CARD },
    title: () => nameOf("registration-card"),
    fileName: (_id, _params, printed) =>
      fileOf(
        nameOf("registration-card"),
        printed["signer"],
        `oda ${printed["room"] as string} ${printed["from"] as string}`
      ),
    data: (id, company) => {
      const stay = data.db
        .prepare(
          `SELECT m.code AS room, r.arrival_on AS arrivalOn, r.departure_on AS departureOn
           FROM accommodation_stay s JOIN accommodation_booking_room r ON r.id = s.booking_room_id
           JOIN accommodation_room m ON m.id = s.room_id WHERE s.id = ? AND s.deleted_at IS NULL`
        )
        .get(id) as
        { room: string; arrivalOn: string; departureOn: string } | undefined;
      if (stay === undefined)
        throw accommodationError("NOT_FOUND", "Konaklama bulunamadı.");
      const guests = (
        data.db
          .prepare(
            `SELECT first_name || ' ' || last_name AS name, nationality, birth_on AS birthOn,
               CASE WHEN with_parent = 1 THEN 'Veli ile' ELSE id_no END AS idNo
             FROM accommodation_stay_guest WHERE stay_id = ? AND deleted_at IS NULL
             ORDER BY is_primary DESC, created_at, id`
          )
          .all(id) as {
          name: string;
          nationality: string;
          birthOn: string | null;
          idNo: string;
        }[]
      ).map((guest) => ({
        ...guest,
        nationality: nationalityName(guest.nationality),
      }));
      return {
        company,
        ...firmOf(company),
        document: { title: "KONAKLAMA KAYIT KARTI", subtitle: "" },
        room: stay.room,
        from: stay.arrivalOn,
        to: stay.departureOn,
        guests,
        signer: (guests[0] as { name: string }).name,
      };
    },
  });

  // --- The day's lists -----------------------------------------------------------------------
  outputs.register({
    code: "guest-list",
    layouts: { A4: GUEST_LIST },
    title: () => `${nameOf("guest-list")} ${shownDay(clock.today())}`,
    fileName: () => fileOf(nameOf("guest-list"), null, clock.today()),
    data: (_day, company) => ({
      company,
      ...heading("guest-list"),
      today: clock.today(),
      guests: (
        data.db
          .prepare(
            `SELECT ${roomTitle("m")} AS room, g.first_name || ' ' || g.last_name AS name,
               g.nationality AS nationality, g.id_kind AS idKind, g.id_no AS idNo,
               g.with_parent AS isWithParent, g.birth_on AS birthOn, g.father_name AS father,
               g.mother_name AS mother, s.entered_on AS enteredOn
             FROM accommodation_stay s
             JOIN accommodation_stay_guest g ON g.stay_id = s.id AND g.deleted_at IS NULL
             JOIN accommodation_room m ON m.id = s.room_id
             WHERE s.left_on IS NULL AND s.deleted_at IS NULL
             ORDER BY m.code_key, g.is_primary DESC, g.created_at, g.id`
          )
          .all() as {
          readonly nationality: string;
          readonly idKind: string;
          readonly idNo: string;
          readonly isWithParent: number;
          readonly father: string;
          readonly mother: string;
        }[]
      ).map((guest) => ({
        ...guest,
        nationality: nationalityName(guest.nationality),
        identity:
          guest.isWithParent === 1
            ? "Veli ile"
            : `${String(ID_KINDS.find(({ value }) => value === guest.idKind)?.label)} ${guest.idNo}`,
        parents: [guest.father, guest.mother].filter(Boolean).join(", "),
      })),
    }),
  });
  outputs.register({
    code: "breakfast-list",
    layouts: { A4: BREAKFAST_LIST },
    title: (on) => `${nameOf("breakfast-list")} ${shownDay(on)}`,
    fileName: (on) => fileOf(nameOf("breakfast-list"), null, on),
    data: (on, company) => {
      const rows = breakfastOf(world, on);
      const sum = (of: "adults" | "children"): number =>
        rows.reduce((total, row) => total + row[of], 0);
      return {
        company,
        ...heading("breakfast-list"),
        day: on,
        rows: rows.map((row) => ({ ...row, board: boardLabel(row.board) })),
        rooms: rows.length,
        adults: sum("adults"),
        children: sum("children"),
      };
    },
  });
  outputs.register({
    code: "hk-list",
    layouts: { A4: CLEANING_LIST },
    title: () => `${nameOf("hk-list")} ${shownDay(clock.today())}`,
    fileName: (_staff, _params, printed) =>
      fileOf(nameOf("hk-list"), printed["staff"], clock.today()),
    // One sheet for each member of the staff; `none` is what nobody was given.
    data: (staff, company) => {
      const rows = boardOf(world).filter(
        (row) => row.task !== null && (row.staff ?? "none") === staff
      );
      return {
        company,
        ...heading("hk-list"),
        today: clock.today(),
        staff: rows[0]?.staff_name ?? "Dağıtılmadı",
        count: rows.length,
        rows: rows.map((row) => ({
          room: row.title,
          floor: row.floor,
          task: ROOM_TASKS.find(({ value }) => value === row.task)?.label,
          note: [
            row.note,
            row.arrival === null ? null : "Bugün misafir geliyor",
            row.guest === null
              ? null
              : (row.departure_on as string) <= clock.today()
                ? "Bugün çıkıyor"
                : "İçeride",
          ]
            .filter(Boolean)
            .join(" · "),
        })),
      };
    },
  });
  outputs.register({
    code: "audit-report",
    layouts: { A4: AUDIT_REPORT },
    title: (id) =>
      `${nameOf("audit-report")} ${shownDay(closing.need(id).day)}`,
    fileName: (id) =>
      fileOf(nameOf("audit-report"), null, closing.need(id).day),
    data: (id, company) => {
      const { closedAt, closedBy, day, pendingNotices } = closing.need(id);
      const figures = closing.figuresOf(day);
      const [on = "", time = ""] = world.wallTime(closedAt).split("T");
      const priced = <T extends { readonly amount: number }>(
        rows: readonly T[]
      ) => rows.map((row) => ({ ...row, amount: money(row.amount) }));
      return {
        company,
        ...heading("audit-report"),
        day,
        closedAt: `${shownDay(on)} ${time}`,
        closedBy,
        pendingNotices,
        sold: figures.sold,
        rooms: figures.rooms,
        occupancy: `%${(figures.occupancy / 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`,
        average: money(figures.average),
        income: priced(figures.income),
        incomeTotal: money(figures.incomeTotal),
        money: priced(figures.money),
        moneyTotal: money(figures.moneyTotal),
        tills: figures.tills.map((till) => ({
          ...till,
          expected: money(till.expected as number),
          counted: money(till.counted as number),
          difference: money(till.difference as number),
        })),
      };
    },
    // A closed day is printed as it was closed.
    frozen: () => true,
  });
  outputs.register({
    code: "lost-item",
    layouts: { A5: LOST_ITEM_RECORD },
    title: (id) =>
      `${nameOf("lost-item")} ${String(need(LOST_ITEM.id, id, "Kayıp eşya bulunamadı.")["code"])}`,
    fileName: (_id, _params, printed) => {
      const { code, returned_to } = printed["item"] as Printed;
      return fileOf(nameOf("lost-item"), returned_to, code);
    },
    data: (id, company) => {
      const item = need(LOST_ITEM.id, id, "Kayıp eşya bulunamadı.");
      if (item["state"] !== "returned")
        throw accommodationError(
          "WRONG_STATUS",
          "Tutanak, eşya teslim edilince basılır."
        );
      return { company, ...heading("lost-item"), item };
    },
    // One closed, taken back and given to somebody else has a new paper.
    frozen: (id) =>
      String(need(LOST_ITEM.id, id, "Kayıp eşya bulunamadı.").version),
  });
  outputs.register({
    code: "privacy-notice",
    layouts: { A4: PRIVACY_NOTICE },
    title: () => nameOf("privacy-notice"),
    fileName: (_id, _params, printed) =>
      fileOf(nameOf("privacy-notice"), printed["person"], printed["today"]),
    data: (id, company) => ({
      company,
      ...firmOf(company),
      document: {
        title: "KİŞİSEL VERİLERİNİZ HAKKINDA BİLGİLENDİRME",
        subtitle: "",
      },
      person: need(GUEST.id, id, "Misafir bulunamadı.")["name"],
      today: clock.today(),
    }),
  });
};

export { registerOutputs };
