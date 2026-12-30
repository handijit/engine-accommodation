import { useNavigation, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  useCompanyVatRate,
  useEngine,
  useFormSave,
} from "@handijitcom/app-kit/program-react";
import { SalesInvoicePage } from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import { CARDLESS_VAT_RATES } from "@handijitcom/engine-accommodation";
import { FormGrid, FormGridItem, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/confirm";
import { act, ChoiceField, GuestField } from "../kit";
import type { Named } from "../kit";
import type { Route } from "../routes";
import { CollectFor } from "./collect";

type Invoice = SalesInvoiceRow & {
  readonly version: number;
  readonly guest: string;
  readonly reference: string | null;
  /** The account it is of. */
  readonly folio: string;
  /** The VAT rate of what was sold without a card, on a draft that has such a line. */
  readonly cardlessRate: number | null;
};

/** KDV oranı: one rate for the lines that are of no card; what the guest pays stays the same. */
const VatDialog = ({
  invoice,
  onClose,
  onSaved,
}: {
  readonly invoice: Invoice;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const company = useCompanyVatRate();
  // The company's own rate and the draft's may be none of the usual ones.
  const others = [...new Set([company, invoice.cardlessRate])]
    .filter((own) => own !== null)
    .filter((own) => CARDLESS_VAT_RATES.every(({ value }) => value !== own))
    .map((own) => ({ value: own, label: `%${String(own / 100)}` }));
  const [rate, setRate] = useState(String(invoice.cardlessRate));
  const save = useFormSave(["rate"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="KDV oranı"
      description="Listeden seçilmeden, yazılarak eklenen kalemlerin hepsine uygulanır. Fiyatlar KDV dahildir; ödenecek tutar değişmez."
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={rate !== String(invoice.cardlessRate)}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("billing.invoice.vat", {
            invoice: invoice.id,
            version: invoice.version,
            rate: Number(rate),
          })
        );
        if (!isDone) return;
        toast.success("KDV oranı kaydedildi.");
        onSaved();
      }}
      size="compact"
      testId="invoice-vat-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <ChoiceField<string>
            label="KDV oranı"
            isRequired
            options={[...CARDLESS_VAT_RATES, ...others].map(
              ({ label, value }) => ({
                value: String(value),
                label,
              })
            )}
            value={rate}
            error={save.fieldError("rate")}
            onChange={setRate}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Whether an invoice or a return stands: issued, and neither cancelled nor rejected. */
const isIssued = ({ status }: Invoice): boolean =>
  !["draft", "cancelled", "rejected"].includes(status);
const isReturn = ({ document_type: type }: Invoice): boolean =>
  type !== "sales_invoice";

/** Fatura alıcısı: another card for a draft; whose debt it is does not change. */
const RecipientDialog = ({
  invoice,
  onClose,
  onSaved,
}: {
  readonly invoice: Invoice;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [guest, setGuest] = useState<Named | null>(null);
  const save = useFormSave(["guest"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Fatura alıcısı"
      description={`Taslak ${invoice.party_name ?? ""} adına. Borç ve ödeme değişmez, yalnız faturanın kime kesileceği değişir.`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={guest !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("billing.invoice.recipient", {
              invoice: invoice.id,
              version: invoice.version,
              guest: guest?.id,
            }),
          guest === null ? [{ field: "guest", message: "Alıcıyı seçin." }] : []
        );
        if (!isDone) return;
        toast.success("Fatura alıcısı değişti.");
        onSaved();
      }}
      size="compact"
      testId="invoice-recipient-dialog"
    >
      <GuestField
        label="Yeni alıcı"
        isRequired
        value={guest}
        onChange={setGuest}
        error={save.fieldError("guest")}
      />
    </WriteFormDialog>
  );
};

/** Fatura: an account's paper, printed only; what is owed for it is the account's debt. */
const InvoicePage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  // An act of the program's own (issued) draws the page anew.
  const [round, setRound] = useState(0);
  const [vatOf, setVatOf] = useState<Invoice | null>(null);
  const [asking, setAsking] = useState<{
    readonly kind: "cancel" | "recipient";
    readonly invoice: Invoice;
  } | null>(null);
  const done = (): void => {
    setAsking(null);
    setRound((value) => value + 1);
  };
  const port = {
    get: async (invoice: string): Promise<Invoice> => {
      const [row, more] = await Promise.all([
        call<Invoice>("billing.invoice:get", invoice),
        call<
          Pick<
            Invoice,
            "cardlessRate" | "folio" | "open_amount" | "reference" | "related"
          >
        >("billing.invoice.detail", { invoice }),
      ]);
      return {
        ...row,
        related: more.related ?? [],
        open_amount: more.open_amount ?? null,
        folio: more.folio,
        reference: more.reference,
        cardlessRate: more.cardlessRate,
      };
    },
    print: (record: string) => print({ output: "invoice", record }),
    issue: (
      { id: invoice, version }: Invoice,
      exemption: string | null
    ): Promise<unknown> =>
      call("billing.invoice.issue", { invoice, version, exemption }),
    exempt: (
      { id: invoice, version }: Invoice,
      exemption: string,
      lines?: readonly string[]
    ): Promise<unknown> =>
      call("billing.invoice.exemption", { invoice, version, exemption, lines }),
  };
  return (
    <>
      <SalesInvoicePage<Invoice>
        key={round}
        id={id}
        onBack={() =>
          navigation.navigate({ view: "accounts", tab: "invoices" })
        }
        eInvoice={false}
        port={port}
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
              // Left open, the question would wait over this invoice for a second return.
              onClose();
              navigation.navigate({ view: "invoice", id: draft });
            }}
          />
        )}
        actions={(invoice) =>
          invoice.status === "draft"
            ? [
                ...(invoice.cardlessRate === null
                  ? []
                  : [
                      {
                        id: "vat",
                        label: "KDV oranını değiştir",
                        isWrite: true,
                        onSelect: () => setVatOf(invoice),
                      },
                    ]),
                ...(invoice.document_type === "sales_invoice"
                  ? [
                      {
                        id: "recipient",
                        label: "Alıcıyı değiştir",
                        isWrite: true,
                        onSelect: () =>
                          setAsking({ kind: "recipient", invoice }),
                      },
                    ]
                  : []),
                {
                  id: "remove",
                  label: "Taslağı sil",
                  isDanger: true,
                  onSelect: () =>
                    act(async () => {
                      await call("billing.invoice:remove", {
                        id,
                        version: invoice.version,
                      });
                      toast.success("Fatura taslağı silindi.");
                      navigation.replace({
                        view: "account",
                        id: invoice.folio,
                      });
                    }),
                },
              ]
            : isIssued(invoice)
              ? [
                  {
                    id: "cancel",
                    label: isReturn(invoice)
                      ? "İadeyi iptal et"
                      : "Faturayı iptal et",
                    isWrite: true,
                    isDanger: true,
                    onSelect: () => setAsking({ kind: "cancel", invoice }),
                  },
                ]
              : []
        }
      />
      {asking?.kind === "recipient" && (
        <RecipientDialog
          invoice={asking.invoice}
          onClose={() => setAsking(null)}
          onSaved={done}
        />
      )}
      {asking?.kind === "cancel" && (
        <AskFirst
          title={
            isReturn(asking.invoice)
              ? "İade faturası iptal edilsin mi?"
              : "Fatura iptal edilsin mi?"
          }
          description={`${asking.invoice.number ?? ""} listede "İptal" yazısıyla kalır. ${
            isReturn(asking.invoice)
              ? "İade edilen fatura yeniden geçerli olur."
              : "Kayıt, borç ve alınan ödeme değişmez; fatura doğru alıcıya yeniden kesilebilir."
          }${
            (asking.invoice.e_document_number ?? "") === ""
              ? ""
              : ` ${asking.invoice.e_document_number ?? ""} numaralı e-belge burada iptal edilmez, kesildiği yerde ayrıca iptal edin.`
          }`}
          confirmLabel={
            isReturn(asking.invoice) ? "İadeyi iptal et" : "Faturayı iptal et"
          }
          onClose={() => setAsking(null)}
          onConfirm={async () => {
            await call("billing.invoice.cancel", { invoice: id });
            toast.success(
              isReturn(asking.invoice)
                ? "İade faturası iptal edildi."
                : "Fatura iptal edildi."
            );
            done();
          }}
        />
      )}
      {vatOf !== null && (
        <VatDialog
          invoice={vatOf}
          onClose={() => setVatOf(null)}
          onSaved={() => {
            setVatOf(null);
            setRound(round + 1);
          }}
        />
      )}
    </>
  );
};

export { InvoicePage };
