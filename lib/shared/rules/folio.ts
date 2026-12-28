import { addDays } from "@handijitcom/date";
import { nightCount } from "./nights";

/** A night's agreed price, in kuruş. */
type AgreedNight = { readonly on: string; readonly amount: number };

/** The VAT of a night and of what is sold in its price (YASAL.md, II-B/25), in hundredths of a percent. */
const ROOM_VAT = 1_000;
/** The rates one of which the lines without a card take on an invoice, all together. */
const CARDLESS_VAT_RATES = Object.freeze([
  { value: 2_000, label: "%20" },
  { value: 1_000, label: "%10" },
  { value: 100, label: "%1" },
  { value: 0, label: "KDV yok" },
] as const);

/** The lodging tax's rate over some days (Gider Vergileri Kanunu md. 34), in hundredths of a percent. */
type LodgingTaxRate = {
  readonly from: string;
  /** The last day of the rate; null: until another one starts. */
  readonly to: string | null;
  readonly rate: number;
};

/** The rate of a night's own day; 0 where no rate is written. */
const lodgingTaxRate = (rates: readonly LodgingTaxRate[], on: string): number =>
  rates.find(({ from, to }) => from <= on && (to === null || on <= to))?.rate ??
  0;

/** The lodging tax of an amount whose VAT is inside: taken on the price without VAT. */
const lodgingTax = (amount: number, rate: number): number =>
  Math.round((amount * rate) / (10_000 + ROOM_VAT));

/** A price with the tax added to it, night by night as the account will be written. */
const withLodgingTax = (
  nights: readonly AgreedNight[],
  rates: readonly LodgingTaxRate[]
): { readonly tax: number; readonly total: number } => {
  const tax = nights.reduce(
    (sum, { amount, on }) =>
      sum + lodgingTax(amount, lodgingTaxRate(rates, on)),
    0
  );
  return {
    tax,
    total: nights.reduce((sum, { amount }) => sum + amount, 0) + tax,
  };
};

/**
 * The nights of a room that are over and not on the account yet. A guest who leaves on the day
 * they came has used the room: their first night is charged.
 */
const nightsDue = (
  nights: readonly AgreedNight[],
  {
    postedUntil,
    today,
    isLeaving = false,
  }: {
    /** The first night not written yet; null: none is. */
    readonly postedUntil: string | null;
    readonly today: string;
    readonly isLeaving?: boolean;
  }
): readonly AgreedNight[] => {
  const left = nights.filter(({ on }) => on >= (postedUntil ?? ""));
  const over = left.filter(({ on }) => on < today);
  return over.length === 0 && isLeaving && postedUntil === null
    ? left.slice(0, 1)
    : over;
};

/** What the house keeps when a booking is given up: its own rule, empty until it is written. */
type CancelRule = {
  /** Given up this many days before the arrival or earlier, all the money goes back. */
  readonly freeDays: number;
  /** The nights whose price is kept when it is later than that. */
  readonly nights: number;
};

/** What a rule keeps of the rooms still to come, on the day they are given up. */
const cancelFee = (
  rule: CancelRule | null,
  rooms: readonly {
    readonly arrivalOn: string;
    readonly nights: readonly AgreedNight[];
  }[],
  today: string
): number =>
  rule === null
    ? 0
    : rooms
        .filter(
          ({ arrivalOn }) =>
            nightCount({ arrivalOn: today, departureOn: arrivalOn }) <
            rule.freeDays
        )
        .flatMap(({ nights }) => nights.slice(0, rule.nights))
        .reduce((sum, { amount }) => sum + amount, 0);

/** What a line of an account is about, whatever moved or corrected it. */
type LineAbout =
  | "room"
  | "extra"
  | "lodging_tax"
  | "fee"
  | "room_discount"
  | "extra_discount"
  | "money";

/** A standing line of an account, as an invoice is made of them. */
type ChargedLine = {
  readonly id: string;
  readonly about: LineAbout;
  readonly description: string;
  readonly quantity: number;
  /** In ten-thousandths of a lira; null: the amount was written whole. */
  readonly unitPrice: number | null;
  readonly amount: number;
  readonly vatRate: number;
  /** It is of no card: its rate is chosen on the invoice, for all such lines together. */
  readonly isCardless: boolean;
  /** The room of a night, or the line a tax or a discount is of. */
  readonly sourceId: string | null;
  readonly nightOn: string | null;
};
/** What the difference of an account is called: money paid before its nights came is no overpayment. */
const leftLabel = (left: number, coming: number): string =>
  left >= 0 ? "Kalan" : coming > 0 ? "Önden ödenen" : "Fazla ödeme";

/** A line of the invoice, its VAT inside the price and the lodging tax beside it. */
type InvoicedLine = {
  readonly description: string;
  readonly quantity: number;
  readonly unitCode: "DAY" | "C62";
  readonly unitPrice: number;
  readonly discount: number;
  readonly vatRate: number;
  readonly isCardless: boolean;
  /** The whole line's lodging tax, in kuruş. */
  readonly tax: number;
};

/** One, as a document's quantity. */
const ONE = 10_000;
/** A kuruş in a unit price's ten-thousandths. */
const PRICE_OF_KURUS = 100;

const sumOf = (lines: readonly { readonly amount: number }[]): number =>
  lines.reduce((sum, { amount }) => sum + amount, 0);
const shownDay = (day: string): string => day.split("-").reverse().join(".");

/** The nights of a room as one line; by the day when each cost the same. */
const roomLine = (
  nights: readonly ChargedLine[],
  tax: number,
  discount: number,
  roomName: string
): InvoicedLine => {
  const count = nights.length;
  const [first] = nights as readonly [ChargedLine];
  const last = nights[count - 1] as ChargedLine;
  const total = sumOf(nights);
  const isDaily =
    discount === 0 &&
    nights.every(({ amount }) => amount === first.amount) &&
    (tax * PRICE_OF_KURUS) % count === 0;
  const days =
    count === 1
      ? shownDay(first.nightOn as string)
      : // In and out, as the confirmation and the registration card write a stay.
        `${shownDay(first.nightOn as string)} – ${shownDay(addDays(last.nightOn as string, 1))}`;
  return {
    description: `Geceleme, ${roomName}, ${days} (${String(count)} gece)`,
    quantity: isDaily ? count * ONE : ONE,
    unitCode: isDaily ? "DAY" : "C62",
    unitPrice: (isDaily ? first.amount : total) * PRICE_OF_KURUS,
    discount,
    vatRate: ROOM_VAT,
    isCardless: false,
    tax,
  };
};

/**
 * The lines of the invoice of an account: the nights of each room together with their lodging
 * tax, each extra with its own VAT. What is kept of a cancelled booking is no service and is not
 * on it.
 */
const invoicedLines = (
  lines: readonly ChargedLine[],
  roomName: (sourceId: string) => string
): readonly InvoicedLine[] => {
  const about = (one: LineAbout): ChargedLine[] =>
    lines.filter((line) => line.about === one);
  const taxes = about("lodging_tax");
  const rooms = new Map<string, ChargedLine[]>();
  for (const night of about("room")) {
    const room = night.sourceId as string;
    rooms.set(room, [...(rooms.get(room) ?? []), night]);
  }
  const discounts = about("room_discount");
  let discount = -sumOf(discounts);
  // The tax a discount took back goes with the discount, room by room.
  let taxBack = -sumOf(
    taxes.filter(
      ({ sourceId }) =>
        sourceId === null || discounts.some(({ id }) => id === sourceId)
    )
  );
  const nights = [...rooms].map(([room, unsorted]) => {
    const own = [...unsorted].sort((one, other) =>
      (one.nightOn as string).localeCompare(other.nightOn as string)
    );
    const tax = sumOf(
      taxes.filter(({ sourceId }) => own.some(({ id }) => id === sourceId))
    );
    const off = Math.min(discount, sumOf(own));
    const taxOff = Math.min(taxBack, tax);
    discount -= off;
    taxBack -= taxOff;
    return roomLine(own, tax - taxOff, off, roomName(room));
  });
  const extras = about("extra").map((line): InvoicedLine => {
    const off =
      0 -
      sumOf(
        about("extra_discount").filter(({ sourceId }) => sourceId === line.id)
      );
    const isPriced =
      line.unitPrice !== null &&
      Math.round((line.unitPrice * line.quantity) / (ONE * PRICE_OF_KURUS)) ===
        line.amount;
    return {
      description: line.description,
      quantity: isPriced ? line.quantity : ONE,
      unitCode: "C62",
      unitPrice: isPriced
        ? (line.unitPrice as number)
        : line.amount * PRICE_OF_KURUS,
      discount: off,
      vatRate: line.vatRate,
      isCardless: line.isCardless,
      tax: 0,
    };
  });
  return [...nights, ...extras].filter(
    ({ quantity, unitPrice }) => quantity * unitPrice > 0
  );
};

export type {
  AgreedNight,
  CancelRule,
  ChargedLine,
  InvoicedLine,
  LineAbout,
  LodgingTaxRate,
};
export {
  CARDLESS_VAT_RATES,
  cancelFee,
  invoicedLines,
  leftLabel,
  lodgingTax,
  lodgingTaxRate,
  nightsDue,
  ROOM_VAT,
  withLodgingTax,
};
