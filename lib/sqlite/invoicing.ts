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
import type { AccommodationWorld } from "./world";

const [SALES_INVOICE] = SALES_INVOICE_TYPES;
/** GİB's code of the lodging tax, which the paper names by its own word. */
const LODGING_TAX_CODE = "0059";
const ONE = 10_000;
const PRICE_OF_KURUS = 100;

type Drafted = { readonly id: string; readonly version: number };
type Invoicing = {
  /** The invoices of an account that stand, drafts among them. */
  readonly liveOf: (folio: string) => readonly {
    readonly id: string;
    readonly finalizedAt: string | null;
  }[];
  /** A draft of what is on an account; null when nothing of it is invoiced. */
  readonly draft: (folio: string) => Drafted | null;
  /** Refuses an account whose invoice was issued: that one is put right by a return. */
  readonly refuseIssued: (folio: string) => void;
  /** Takes the draft of an account that is opened again; an issued invoice stops it. */
  readonly dropDraft: (folio: string) => void;
};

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
        "Hesabın faturası kesilmiş; önce iade faturasını kesin.",
        undefined,
        { invoice: issued.id }
      );
  };
  return {
    liveOf,
    draft: (folio) => {
      const { account_id: account } = folios.need(folio);
      const lines = folios.invoiced(folio);
      if (lines.length === 0) return null;
      const { id, version } = documents.createDraft({
        type: SALES_INVOICE,
        date: clock.today(),
        accountId: account,
        pricesIncludeVat: true,
        lines: lines.map(
          ({ discount, tax, ...line }) =>
            ({
              ...line,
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
            }) as unknown as LineInput
        ),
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
