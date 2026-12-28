import { formatDay } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  readAll,
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import {
  Checkbox,
  ChipGroup,
  FormGrid,
  FormGridItem,
  formatMoney,
  QuantityStepper,
  Field,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  ChoiceField,
  DayField,
  GuestField,
  METHOD_OF,
  MoneyField,
  moneyText,
  plusDays,
  TextField,
} from "../kit";
import type { Named } from "../kit";
import { MethodField, usePaper } from "./collect";
import type { Paper } from "./collect";
import type { Account, AccountLine, AccountRoute } from "./types";

/** What every dialog of an account is given. */
type DialogProps = {
  readonly onClose: () => void;
  readonly onSaved: () => void;
};
/** `folio.serviceDays`. */
type ServiceDays = {
  readonly today: string;
  readonly previous: {
    readonly on: string;
    readonly isOpen: boolean;
    readonly why: string | null;
  };
};
type Extra = {
  readonly id: string;
  readonly name: string;
  /** In ten-thousandths of a lira. */
  readonly sale_price: number | null;
};

/** The choice of something that is not on the list. */
const OTHER = "other";

/** Ekle: something sold beside the room, from the list or by its own words. */
const PostDialog = ({
  to,
  name,
  onClose,
  onSaved,
}: DialogProps & {
  readonly to: { readonly folio: string } | { readonly booking: string };
  readonly name: string;
}): ReactElement => {
  const { call } = useEngine();
  const extras = useLoad(
    () =>
      readAll<Extra>(call, "pricing.extra:list", { filters: { active: true } }),
    []
  );
  const [picked, setPicked] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState<number | null>(null);
  // After midnight what was served before it goes on its own day, while that is open.
  const days = useLoad(() => call<ServiceDays>("folio.serviceDays"), []);
  const [servedOn, setServedOn] = useState<string | null>(null);
  const previous = days.data?.previous;
  const save = useFormSave([
    "product",
    "description",
    "quantity",
    "unitPrice",
    "on",
  ]);
  const rows = extras.data ?? [];
  const isOther = picked === OTHER;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Hesaba ekle · ${name}`}
      submitLabel="Ekle"
      isSubmitting={save.isSaving}
      isDirty={picked !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("folio.post", {
              ...to,
              product: isOther ? null : picked,
              description: isOther ? description : "",
              quantity: quantity * 10_000,
              unitPrice: price === null ? null : price * 100,
              on: servedOn,
            }),
          price === null && picked !== null
            ? [{ field: "unitPrice", message: "Fiyatını yazın." }]
            : []
        );
        if (!isDone) return;
        toast.success("Hesaba eklendi.");
        onSaved();
      }}
      size="compact"
      testId="post-dialog"
      reads={[extras, days]}
    >
      <FormGrid>
        <FormGridItem span={12}>
          <ChoiceField<string>
            label="Ne"
            isRequired
            options={[
              ...rows.map((row) => ({ value: row.id, label: row.name })),
              { value: OTHER, label: "Listede yok, kendim yazacağım" },
            ]}
            value={picked}
            onChange={(id) => {
              setPicked(id);
              const listed = rows.find((row) => row.id === id)?.sale_price ?? 0;
              setPrice(listed === 0 ? null : Math.round(listed / 100));
            }}
            error={
              save.fieldError("product") ??
              (isOther ? undefined : save.fieldError("description"))
            }
          />
        </FormGridItem>
        {isOther && (
          <FormGridItem span={12}>
            <TextField
              label="Açıklama"
              isRequired
              value={description}
              onChange={setDescription}
              error={save.fieldError("description")}
            />
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <Field label="Adet" error={save.fieldError("quantity")}>
            {({ id }) => (
              <QuantityStepper
                id={id}
                label="Adet"
                value={quantity}
                min={1}
                max={999}
                onChange={setQuantity}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <MoneyField
            label="Birim fiyat (KDV dahil)"
            isRequired
            value={price}
            onChange={setPrice}
            error={save.fieldError("unitPrice")}
            {...(price === null
              ? {}
              : { hint: `Toplam ${formatMoney((price * quantity) as never)}` })}
          />
        </FormGridItem>
        {days.data !== null && previous?.isOpen === true && (
          <FormGridItem span={12}>
            <Field label="Hizmet günü" error={save.fieldError("on")}>
              {({ id }) => (
                <ChipGroup<string>
                  id={id}
                  label="Hizmet günü"
                  options={[
                    {
                      value: previous.on,
                      label: `Dün (${formatDay(previous.on)})`,
                    },
                    {
                      value: days.data?.today ?? "",
                      label: `Bugün (${formatDay(days.data?.today ?? "")})`,
                    },
                  ]}
                  value={servedOn ?? days.data?.today ?? ""}
                  onChange={(next) => {
                    if (next !== null) setServedOn(next);
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        {typeof previous?.why === "string" && (
          <FormGridItem span={12}>
            <p>{previous.why}</p>
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** İndirim yap: on the room's price, or on one thing that was sold. */
const DiscountDialog = ({
  account,
  lines,
  onClose,
  onSaved,
}: DialogProps & {
  readonly account: Account;
  readonly lines: readonly AccountLine[];
}): ReactElement => {
  const { call } = useEngine();
  const ROOM = "room";
  const hasRoom = lines.some(({ about }) => about === "room");
  const extras = lines.filter(({ about }) => about === "extra");
  const options = [
    ...(hasRoom ? [{ value: ROOM, label: "Oda ücreti" }] : []),
    ...extras.map(({ id, amount, description }) => ({
      value: id,
      label: `${description} (${moneyText(amount) ?? ""})`,
    })),
  ];
  const [on, setOn] = useState<string | null>(options[0]?.value ?? null);
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const save = useFormSave(["line", "amount", "reason"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`İndirim yap · ${account.title}`}
      description="Oda ücretinden yapılan indirim, konaklama vergisini de azaltır."
      submitLabel="İndirimi yaz"
      isSubmitting={save.isSaving}
      isDirty={amount !== null || reason !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("folio.discount", {
            folio: account.id,
            line: on === ROOM ? null : on,
            amount: amount ?? 0,
            reason,
          })
        );
        if (!isDone) return;
        toast.success("İndirim yazıldı.");
        onSaved();
      }}
      size="compact"
      testId="discount-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <ChoiceField<string>
            label="Neyden"
            isRequired
            options={options}
            value={on}
            onChange={setOn}
            error={save.fieldError("line")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MoneyField
            label="İndirim tutarı"
            isRequired
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <TextField
            label="Nedeni"
            hint="İsterseniz yazın."
            value={reason}
            onChange={setReason}
            error={save.fieldError("reason")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Düzelt: a wrong line is taken back, and written again with the right amount when it has one. */
const CorrectDialog = ({
  line,
  onClose,
  onSaved,
}: DialogProps & { readonly line: AccountLine }): ReactElement => {
  const { call } = useEngine();
  const isDiscount = line.about.endsWith("_discount");
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const save = useFormSave(["amount", "reason"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={isDiscount ? "İndirimi geri al" : "Hareketi düzelt"}
      description={`${line.description}: ${moneyText(line.amount) ?? ""}. Yanlış hareket hesapta kalır, yanına geri alındığı yazılır.`}
      submitLabel={amount === null ? "Hareketi geri al" : "Doğrusunu yaz"}
      isSubmitting={save.isSaving}
      isDirty={amount !== null || reason !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("folio.correct", { line: line.id, amount: amount ?? 0, reason })
        );
        if (!isDone) return;
        toast.success(
          amount === null ? "Hareket geri alındı." : "Hareket düzeltildi."
        );
        onSaved();
      }}
      size="compact"
      testId="correct-dialog"
    >
      <FormGrid>
        {!isDiscount && (
          <FormGridItem span={12}>
            <MoneyField
              label="Doğru tutar"
              hint="Hareket hiç olmamalıysa boş bırakın."
              value={amount}
              onChange={setAmount}
              error={save.fieldError("amount")}
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <TextField
            label="Nedeni"
            hint="İsterseniz yazın."
            value={reason}
            onChange={setReason}
            error={save.fieldError("reason")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** What the chosen lines come to, said over the dialog's fields. */
const chosenText = (lines: readonly AccountLine[]): string =>
  `${String(lines.length)} hareket, ${moneyText(lines.reduce((sum, { amount }) => sum + amount, 0)) ?? ""}. Oda ücreti vergisiyle birlikte gider.`;

/** Taşı: the lines go to another open account. */
const TransferDialog = ({
  account,
  lines,
  onClose,
  onSaved,
}: DialogProps & {
  readonly account: Account;
  readonly lines: readonly AccountLine[];
}): ReactElement => {
  const { call } = useEngine();
  const [text, setText] = useState("");
  const found = useLoad(
    () =>
      call<readonly Account[]>("folio.search", { text, except: account.id }),
    [text]
  );
  const [to, setTo] = useState<string | null>(null);
  const save = useFormSave(["to"]);
  // The other accounts of the same booking are who it is moved to most of the time.
  const rows = [...(found.data ?? [])].sort(
    (one, other) =>
      Number(other.booking === account.booking) -
      Number(one.booking === account.booking)
  );
  // One the search no longer lists is not seen, so nothing is moved to it.
  const chosen = rows.find(({ id }) => id === to)?.id ?? null;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Başka hesaba taşı"
      description={chosenText(lines)}
      submitLabel="Taşı"
      isSubmitting={save.isSaving}
      isDirty={chosen !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("folio.transfer", {
              lines: lines.map(({ id }) => id),
              to: chosen,
            }),
          chosen === null
            ? [{ field: "to", message: "Taşınacak hesabı seçin." }]
            : []
        );
        if (!isDone) return;
        toast.success("Hareketler taşındı.");
        onSaved();
      }}
      size="compact"
      testId="transfer-dialog"
      reads={[found]}
    >
      <FormGrid>
        <FormGridItem span={12}>
          <TextField
            label="Hesap ara"
            placeholder="Ad, oda ya da hesap no"
            value={text}
            onChange={setText}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <ChoiceField<string>
            label="Taşınacak hesap"
            isRequired
            options={rows.map((row) => ({
              value: row.id,
              label: [row.title, row.rooms, row.code]
                .filter(Boolean)
                .join(" · "),
            }))}
            value={chosen}
            onChange={setTo}
            error={save.fieldError("to")}
            hint={
              found.data?.length === 0
                ? "Başka açık hesap yok; ayrı hesap açmak için Böl'ü kullanın."
                : undefined
            }
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Böl: the lines go to an account of their own, paid by the same guest or by somebody else. */
const SplitDialog = ({
  account,
  lines,
  onClose,
  onSaved,
}: DialogProps & {
  readonly account: Account;
  readonly lines: readonly AccountLine[];
}): ReactElement => {
  const { call } = useEngine();
  const [title, setTitle] = useState("");
  const [guest, setGuest] = useState<Named | null>(null);
  const save = useFormSave(["title", "guest"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Ayrı hesap aç"
      description={chosenText(lines)}
      submitLabel="Böl"
      isSubmitting={save.isSaving}
      isDirty={title !== "" || guest !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("folio.split", {
            folio: account.id,
            lines: lines.map(({ id }) => id),
            title,
            guest: guest?.id ?? null,
          })
        );
        if (!isDone) return;
        toast.success("Hareketler ayrı hesaba geçti.");
        onSaved();
      }}
      size="compact"
      testId="split-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <TextField
            label="Hesabın adı"
            isRequired
            placeholder="Ayşe Yılmaz, minibar"
            value={title}
            onChange={setTitle}
            error={save.fieldError("title")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <GuestField
            label="Başkası ödeyecekse kim"
            hint={`Boş bırakırsanız ${account.party_name} öder.`}
            value={guest}
            onChange={(chosen) => {
              setGuest(chosen);
              if (chosen !== null && title === "") setTitle(chosen.name);
            }}
            error={save.fieldError("guest")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Kim ödeyecek: the room to an agency or a company, the rest to the guest, or the other way. */
const RouteDialog = ({
  booking,
  routes,
  payer,
  onClose,
  onSaved,
}: DialogProps & {
  readonly booking: string;
  readonly routes: readonly AccountRoute[];
  /** Who pays what is not given to anybody else. */
  readonly payer: string;
}): ReactElement => {
  const { call } = useEngine();
  const first = (kind: AccountRoute["kind"]): Named | null => {
    const found = routes.find((route) => route.kind === kind);
    return found?.guest == null
      ? null
      : { id: found.guest, name: found.name ?? "" };
  };
  const [room, setRoom] = useState(() => first("room"));
  const [extra, setExtra] = useState(() => first("extra"));
  const save = useFormSave(["guest"]);
  const isChanged = (kind: AccountRoute["kind"], to: Named | null): boolean =>
    first(kind)?.id !== to?.id;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Kim ödeyecek"
      description="Bundan sonraki hareketler içindir; hesaptakileri Taşı ile geçirin."
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={isChanged("room", room) || isChanged("extra", extra)}
      error={save.error ?? save.fieldError("guest") ?? null}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          for (const [kind, to] of [
            ["room", room],
            ["extra", extra],
          ] as const)
            if (isChanged(kind, to))
              await call("folio.route", {
                booking,
                kind,
                guest: to?.id ?? null,
              });
        });
        if (!isDone) return;
        toast.success("Kimin ödeyeceği kaydedildi.");
        onSaved();
      }}
      size="compact"
      testId="route-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <GuestField
            label="Oda ücreti"
            hint={`Boşsa ${payer} öder.`}
            value={room}
            onChange={setRoom}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <GuestField
            label="Ek hizmetler"
            hint={`Boşsa ${payer} öder.`}
            value={extra}
            onChange={setExtra}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** İade et: what was paid too much goes back. */
const RefundDialog = ({
  account,
  onClose,
  onSaved,
}: DialogProps & { readonly account: Account }): ReactElement => {
  const { call } = useEngine();
  const say = usePaper();
  const [amount, setAmount] = useState<number | null>(-account.left);
  const [method, setMethod] = useState<"cash" | "transfer">("cash");
  const [reason, setReason] = useState("");
  const save = useFormSave(["amount", "method", "reason"]);
  const accept = useAccept();
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`İade et · ${account.title}`}
      submitLabel="İadeyi yaz"
      isSubmitting={save.isSaving}
      isDirty={reason !== "" || amount !== -account.left}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const given = {
            folio: account.id,
            amount: amount ?? 0,
            method: METHOD_OF[method],
            reason,
          };
          const paper = await accept(given, (yes) =>
            call<Paper>("billing.refund", { ...given, ...yes })
          );
          say(`${moneyText(amount) ?? ""} iade edildi.`, paper);
        });
        if (isDone) onSaved();
      }}
      size="compact"
      testId="refund-dialog"
    >
      <FormGrid>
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
            onChange={(way) => setMethod(way === "cash" ? "cash" : "transfer")}
            error={save.fieldError("method")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <TextField
            label="Nedeni"
            hint="İsterseniz yazın."
            value={reason}
            onChange={setReason}
            error={save.fieldError("reason")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Kapat ve fatura: a guest's when it is paid; a company's with its debt and a day to pay. */
const CloseDialog = ({
  account,
  today,
  dueDays,
  onClose,
  onClosed,
}: {
  readonly account: Account;
  readonly today: string;
  readonly dueDays: number;
  readonly onClose: () => void;
  /** The draft of the invoice, when one was made. */
  readonly onClosed: (invoice: string | null) => void;
}): ReactElement => {
  const { call } = useEngine();
  const isGuest = account.folio_kind === "guest";
  const firstDue = plusDays(today, dueDays);
  const [due, setDue] = useState<string | null>(isGuest ? null : firstDue);
  const [withInvoice, setWithInvoice] = useState(true);
  const owed = isGuest ? Math.max(0, account.left) : 0;
  const [asDebt, setAsDebt] = useState(false);
  const save = useFormSave(["dueOn"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Hesabı kapat · ${account.title}`}
      description={
        isGuest
          ? "Kapanan hesaba yeni hareket yazılmaz; gerekirse yeniden açılır."
          : `${moneyText(account.left) ?? ""} borç ${account.party_name} hesabında kalır.`
      }
      submitLabel="Hesabı kapat"
      isSubmitting={save.isSaving}
      isSubmitDisabled={owed > 0 && !asDebt}
      submitDisabledReason="Kalanı tahsil edin ya da borç yazın."
      isDirty={!withInvoice || asDebt || (!isGuest && due !== firstDue)}
      error={save.error}
      onSubmit={async () => {
        let invoice: string | null = null;
        const isDone = await save.run(async () => {
          const closed = await call<{ invoice: { id: string } | null }>(
            "folio.close",
            { folio: account.id, withInvoice, dueOn: due, asDebt }
          );
          invoice = closed.invoice?.id ?? null;
        });
        if (!isDone) return;
        toast.success("Hesap kapandı.");
        onClosed(invoice);
      }}
      size="compact"
      testId="close-dialog"
    >
      <FormGrid>
        {!isGuest && (
          <FormGridItem span={12}>
            <DayField
              label="Ödeme tarihi"
              isRequired={false}
              hint="Belli değilse boş bırakın."
              value={due}
              onChange={setDue}
              error={save.fieldError("dueOn")}
            />
          </FormGridItem>
        )}
        {owed > 0 && (
          <FormGridItem span={12}>
            <Checkbox
              label={`Kalan ${moneyText(owed) ?? ""} borç yazılsın`}
              checked={asDebt}
              onChange={(event) => setAsDebt(event.target.checked)}
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <Checkbox
            label="Fatura taslağını hazırla"
            checked={withInvoice}
            onChange={(event) => setWithInvoice(event.target.checked)}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export {
  CloseDialog,
  CorrectDialog,
  DiscountDialog,
  PostDialog,
  RefundDialog,
  RouteDialog,
  SplitDialog,
  TransferDialog,
};
