import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type {
  CommercialDocument,
  LineInput,
  RecordRef,
} from "@handijitcom/domain-commercial-document";
import { accommodationError, INVOICE } from "@handijitcom/engine-accommodation";

import type { RecordServiceRow } from "@handijitcom/engine-kit";

import { FOLIO } from "./folios";
import type { Folios } from "./folios";
import { ONE, PRICE_OF_KURUS } from "./money";
import type { AccommodationWorld } from "./world";

const [SALES_INVOICE] = SALES_INVOICE_TYPES;
/** GİB's code of the lodging tax, which the paper names by its own word. */
const LODGING_TAX_CODE = "0059";

type Drafted = { readonly id: string; readonly version: number };
type Invoicing = {
  /** The invoices of an account that stand, drafts among them. */
  readonly liveOf: (folio: string) => readonly {
    readonly id: string;
    readonly finalizedAt: string | null;
  }[];
  /** A draft of what is on an account; null when nothing of it is invoiced. */
  readonly draft: (folio: string) => Drafted | null;
  /** The rate of the lines that are of no card, on a draft; null when it has none. */
  readonly cardlessRate: (document: CommercialDocument) => number | null;
  /** Puts those lines of a draft at one rate; what the guest pays stays, its VAT is inside. */
  readonly setCardlessRate: (
    document: CommercialDocument,
    version: number,
    rate: number
  ) => Drafted;
  /** Refuses an account whose invoice was issued: that one is cancelled first. */
  readonly refuseIssued: (folio: string) => void;
  /** Takes the draft of an account that is opened again; an issued invoice stops it. */
  readonly dropDraft: (folio: string) => void;
};

type Line = CommercialDocument["lines"][number];

/** The invoices of the accounts: the account's paper, which writes no debt of its own. */
const createInvoicing = (
  { clock, record, services: { documents, invoices } }: AccommodationWorld,
  folios: Folios
): Invoicing => {
  const liveOf: Invoicing["liveOf"] = (folio) =>
    invoices.liveInvoices({
      origin: { type: FOLIO, id: folio } as RecordRef,
    });
  const refuseIssued: Invoicing["refuseIssued"] = (folio) => {
    const issued = liveOf(folio).find(
      ({ finalizedAt }) => finalizedAt !== null
    );
    if (issued !== undefined)
      throw accommodationError(
        "CONFLICT",
        "Hesabın faturası kesilmiş; önce faturayı iptal edin.",
        undefined,
        { invoice: issued.id }
      );
  };
  /** The invoice's lines of an account; those of a draft keep the reason chosen for no VAT. */
  const linesOf = (
    folio: string,
    chosen?: { readonly document: CommercialDocument; readonly rate: number }
  ): LineInput[] =>
    folios.invoiced(folio).map(({ discount, isCardless, tax, ...line }, at) => {
      const vatRate =
        isCardless && chosen !== undefined ? chosen.rate : line.vatRate;
      return {
        ...line,
        vatRate,
        ...(vatRate === 0 && chosen !== undefined
          ? { exemptionCode: (chosen.document.lines[at] as Line).exemptionCode }
          : {}),
        ...(discount === 0 ? {} : { discountAmount: discount }),
        ...(tax === 0
          ? {}
          : {
              otherTaxes: [
                {
                  kind: "fixed",
                  code: LODGING_TAX_CODE,
                  perUnit: (tax * PRICE_OF_KURUS * ONE) / line.quantity,
                },
              ],
            }),
        origin: { type: FOLIO, id: folio },
      } as unknown as LineInput;
    });
  /** The account an invoice is of. */
  const folioOf = ({ lines }: CommercialDocument): string =>
    lines[0]?.origin?.id as string;

  return {
    liveOf,
    draft: (folio) => {
      const { account_id: account } = folios.need(folio);
      const lines = linesOf(folio);
      if (lines.length === 0) return null;
      const { id, version } = documents.createDraft({
        type: SALES_INVOICE,
        date: clock.today(),
        accountId: account,
        pricesIncludeVat: true,
        lines,
      });
      return { id, version };
    },
    cardlessRate: (document) => {
      const at = folios
        .invoiced(folioOf(document))
        .findIndex(({ isCardless }) => isCardless);
      // A draft has the account's lines, in their order: a reopened account drops its draft.
      return at === -1 ? null : (document.lines[at] as Line).vatRate;
    },
    setCardlessRate: (document, seen, rate) => {
      const { id, version } = documents.updateDraft(document.id, seen, {
        lines: linesOf(folioOf(document), { document, rate }),
      });
      return { id, version };
    },
    refuseIssued,
    dropDraft: (folio) => {
      refuseIssued(folio);
      for (const { id } of liveOf(folio)) {
        const { version } = documents.get(id) as CommercialDocument;
        const service = record(INVOICE.id);
        service.remove({ id, version }, service.get(id) as RecordServiceRow);
      }
    },
  };
};

export type { Drafted, Invoicing };
export { createInvoicing, LODGING_TAX_CODE, SALES_INVOICE };
