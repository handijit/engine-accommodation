import { useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { SalesInvoicePage } from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import { toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { act } from "../kit";
import type { Route } from "../routes";
import { CollectFor } from "./collect";

type Invoice = SalesInvoiceRow & {
  readonly version: number;
  readonly guest: string;
  readonly reference: string | null;
  /** The account it is of. */
  readonly folio: string;
};

/** Fatura: an account's paper, printed only; what is owed for it is the account's debt. */
const InvoicePage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  // An act of the program's own (issued) draws the page anew.
  const [round, setRound] = useState(0);
  const read = {
    get: async (invoice: string): Promise<Invoice> => {
      const [row, more] = await Promise.all([
        call<Invoice>("billing.invoice:get", invoice),
        call<Pick<Invoice, "folio" | "open_amount" | "reference" | "related">>(
          "billing.invoice.detail",
          { invoice }
        ),
      ]);
      return {
        ...row,
        related: more.related ?? [],
        open_amount: more.open_amount ?? null,
        folio: more.folio,
        reference: more.reference,
      };
    },
    print: (record: string) => print({ output: "invoice", record }),
  };
  return (
    <SalesInvoicePage<Invoice>
      key={round}
      id={id}
      onBack={() => navigation.navigate({ view: "accounts", tab: "invoices" })}
      eInvoice={false}
      port={read}
      origin={({ folio, reference }) => ({
        label: term("folio"),
        value: reference ?? "",
        onOpen: () => navigation.navigate({ view: "account", id: folio }),
      })}
      onOpenParty={(account) =>
        navigation.navigate({ view: "guest", id: account })
      }
      onOpenInvoice={(invoice) =>
        navigation.navigate({ view: "invoice", id: invoice })
      }
      renderCollect={({ invoice, onClose, onDone }) => (
        <CollectFor
          to={{ folio: invoice.folio }}
          name={invoice.party_name ?? ""}
          suggested={invoice.open_amount ?? 0}
          onClose={onClose}
          onCollected={onDone}
        />
      )}
      renderReturn={({ invoice, onClose }) => (
        <AskFirst
          title="İade faturası hazırlansın mı?"
          description={`${invoice.number ?? "Fatura"} bütün kalemleriyle iade edilir. Önce taslak açılır; Faturayı kes'e basınca numara alır.`}
          confirmLabel="Taslağı hazırla"
          isDanger={false}
          onClose={onClose}
          onConfirm={async () => {
            const { id: draft } = await call<{ id: string }>(
              "billing.invoice.return",
              { invoice: invoice.id }
            );
            navigation.navigate({ view: "invoice", id: draft });
          }}
        />
      )}
      nextStep={(invoice) =>
        invoice.status === "draft"
          ? {
              label: "Faturayı kes",
              isWrite: true,
              onClick: () =>
                void act(async () => {
                  await call("billing.invoice.issue", {
                    invoice: id,
                    version: invoice.version,
                  });
                  toast.success("Fatura kesildi.");
                  setRound(round + 1);
                }),
            }
          : null
      }
      actions={(invoice) =>
        invoice.status === "draft"
          ? [
              {
                id: "remove",
                label: "Taslağı sil",
                isDanger: true,
                onSelect: () =>
                  void act(async () => {
                    await call("billing.invoice:remove", {
                      id,
                      version: invoice.version,
                    });
                    toast.success("Fatura taslağı silindi.");
                    navigation.navigate({
                      view: "account",
                      id: invoice.folio,
                    });
                  }),
              },
            ]
          : []
      }
    />
  );
};

export { InvoicePage };
