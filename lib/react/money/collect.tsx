import { CollectDialog, WriteFormDialog } from "@handijitcom/app-kit/react";
import type { PaymentMethod } from "@handijitcom/app-kit/react";
import { useEngine, useFormSave } from "@handijitcom/app-kit/program-react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import {
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { GuestField, METHOD_OF, MoneyField } from "../kit";
import type { Named } from "../kit";

const METHODS: readonly { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Nakit" },
  { value: "card", label: "Kart" },
  { value: "transfer", label: "Havale" },
];

/** The paper of money taken or given, as an operation answers it. */
type Paper = {
  readonly id: string;
  readonly number: string | null;
  readonly output: string;
};
/** What a message offers after money moved: its paper to print. */
const usePaper = (): ((text: string, paper: Paper | null) => void) => {
  const { print } = useEngine();
  return (text, paper) =>
    void toast.success(
      text,
      paper === null
        ? {}
        : {
            action: {
              label: "Makbuzu yazdır",
              onClick: () =>
                void print({ output: paper.output, record: paper.id }),
            },
          }
    );
};

/** How it is paid, as chips: one press. */
const MethodField = ({
  value,
  onChange,
  methods = ["cash", "card", "transfer"],
  error,
}: {
  readonly value: PaymentMethod;
  readonly onChange: (method: PaymentMethod) => void;
  readonly methods?: readonly PaymentMethod[];
  readonly error?: string | undefined;
}): ReactElement => (
  <Field label="Ödeme türü" error={error}>
    {({ id }) => (
      <ChipGroup<PaymentMethod>
        id={id}
        label="Ödeme türü"
        options={METHODS.filter(({ value: way }) => methods.includes(way))}
        value={value}
        onChange={(method) => {
          if (method !== null) onChange(method);
        }}
      />
    )}
  </Field>
);

/** Tahsil et: for an account its own debt closes first, from a card's page the oldest. */
const CollectFor = ({
  to,
  name,
  suggested,
  verb = "Tahsil et",
  onClose,
  onCollected,
}: {
  /** The account, the booking whose account is opened with it, or the card. */
  readonly to:
    | { readonly folio: string }
    | { readonly booking: string }
    | { readonly guest: string };
  readonly name: string;
  /** What is owed. */
  readonly suggested: number;
  readonly verb?: "Kapora al" | "Tahsil et";
  readonly onClose: () => void;
  readonly onCollected: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const say = usePaper();
  const accept = useAccept();
  return (
    <CollectDialog
      isOpen
      onClose={onClose}
      suggested={suggested}
      title={`${verb} · ${name}`}
      onCollect={async ({ accept: asked = [], amount, method }) => {
        const taken = { ...to, amount, method: METHOD_OF[method] };
        // The dialog has asked about more than is owed already.
        const paper = await accept(taken, (yes) =>
          call<Paper>("billing.collect", {
            ...taken,
            accept: [...asked, ...(yes.accept ?? [])],
          })
        );
        say(
          `${formatMoney(amount)} ${verb === "Kapora al" ? "kapora alındı" : "tahsil edildi"}.`,
          paper
        );
        onCollected();
      }}
      testId="collect-dialog"
    />
  );
};

/** "Tahsil et" with no record open: whose debt is asked for first. */
const CollectAny = ({
  onClose,
  onCollected,
}: {
  readonly onClose: () => void;
  readonly onCollected: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const say = usePaper();
  const [guest, setGuest] = useState<Named | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const save = useFormSave(["guest", "amount", "method"]);
  const accept = useAccept();
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Tahsil et"
      submitLabel="Tahsil et"
      isSubmitting={save.isSaving}
      isDirty={guest !== null || amount !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const taken = {
            guest: guest?.id ?? null,
            amount: amount ?? 0,
            method: METHOD_OF[method],
          };
          const paper = await accept(taken, (yes) =>
            call<Paper>("billing.collect", { ...taken, ...yes })
          );
          say(`${formatMoney(amount ?? 0)} tahsil edildi.`, paper);
        });
        if (isDone) onCollected();
      }}
      size="compact"
      testId="collect-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <GuestField
            label={term("guest")}
            isRequired
            value={guest}
            error={save.fieldError("guest")}
            onChange={(chosen) => {
              setGuest(chosen);
              if (chosen !== null)
                void call<{ balance: number }>("party.account.state", {
                  guest: chosen.id,
                }).then(
                  ({ balance }) => setAmount(balance > 0 ? balance : null),
                  () => undefined
                );
            }}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            isRequired
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MethodField
            value={method}
            onChange={setMethod}
            error={save.fieldError("method")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Ödeme yap: what we owe a card: an agency's part, money of theirs that goes back. */
const PayDialog = ({
  guest: given = null,
  suggested = null,
  onClose,
  onPaid,
}: {
  readonly guest?: Named | null;
  readonly suggested?: number | null;
  readonly onClose: () => void;
  readonly onPaid: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const say = usePaper();
  const [guest, setGuest] = useState<Named | null>(given);
  const [amount, setAmount] = useState<number | null>(suggested);
  const [method, setMethod] = useState<PaymentMethod>("transfer");
  const [note, setNote] = useState("");
  const save = useFormSave(["guest", "amount", "method", "note"]);
  const accept = useAccept();
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={given === null ? "Ödeme yap" : `Ödeme yap · ${given.name}`}
      submitLabel="Ödemeyi yaz"
      isSubmitting={save.isSaving}
      isDirty={guest !== given || amount !== suggested || note !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const paid = {
            guest: guest?.id ?? "",
            amount: amount ?? 0,
            method: METHOD_OF[method],
            note,
          };
          const paper = await accept(paid, (yes) =>
            call<Paper>("billing.pay", { ...paid, ...yes })
          );
          say(`${formatMoney(amount ?? 0)} ödeme yazıldı.`, paper);
        });
        if (isDone) onPaid();
      }}
      size="compact"
      testId="pay-dialog"
    >
      <FormGrid>
        {given === null && (
          <FormGridItem span={12}>
            <GuestField
              label="Kime"
              isRequired
              hint="Borcunuz varsa tutarı kendiliğinden gelir."
              value={guest}
              error={save.fieldError("guest")}
              onChange={(chosen) => {
                setGuest(chosen);
                if (chosen !== null)
                  void call<{ balance: number }>("party.account.state", {
                    guest: chosen.id,
                  }).then(
                    ({ balance }) => setAmount(balance < 0 ? -balance : null),
                    () => undefined
                  );
              }}
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            isRequired
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MethodField
            value={method}
            methods={["cash", "transfer"]}
            onChange={setMethod}
            error={save.fieldError("method")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Açıklama" error={save.fieldError("note")}>
            {(props) => (
              <Input
                {...props}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { Paper };
export { CollectAny, CollectFor, MethodField, PayDialog, usePaper };
