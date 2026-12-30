import { todayIso } from "@handijitcom/app-kit";
import { useShellNavigate, WriteFormDialog } from "@handijitcom/app-kit/react";
import type { PaymentMethod } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import {
  Alert,
  Button,
  Checkbox,
  FormGrid,
  FormGridItem,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { Fragment, useState } from "react";

import type { BookingRoom } from "../booking/types";
import { METHOD_OF, MoneyField, moneyText, useLanding } from "../kit";
import { MethodField, usePaper } from "../money/collect";
import type { Paper } from "../money/collect";
import type { Route } from "../routes";

/** `stays.checkOut.preview`: the accounts as they stand once the last nights are written. */
type Preview = {
  /** The last room that is in. */
  readonly isLast: boolean;
  /** No room of the booking is in or still to come. */
  readonly isOver: boolean;
  readonly accounts: readonly {
    readonly id: string | null;
    readonly title: string;
    readonly kind: string;
    readonly left: number;
  }[];
};
type Owing = Preview["accounts"][number];
/** One of the payments an account is paid with as its guest leaves. */
type Part = { readonly amount: number | null; readonly method: PaymentMethod };
/** Half in cash, half by card, a part by the bank: no more is asked for at once. */
const MOST_PARTS = 3;

/** Çıkış yap: the rooms that leave together, paid for as they do. */
const CheckOutDialog = ({
  rooms,
  onClose,
  onSaved,
}: {
  readonly rooms: readonly Pick<
    BookingRoom,
    "contact_name" | "departure_on" | "id" | "room_title" | "stay"
  >[];
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const land = useLanding();
  const openFromNotice = useShellNavigate<Route>();
  const say = usePaper();
  const save = useFormSave();
  const accept = useAccept();
  const [picked, setPicked] = useState<readonly string[]>(
    rooms.map(({ id }) => id)
  );
  const [parts, setParts] = useState<Readonly<Record<string, readonly Part[]>>>(
    {}
  );
  const [asDebt, setAsDebt] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [withInvoice, setWithInvoice] = useState(true);
  const stays = rooms
    .filter(({ id }) => picked.includes(id))
    .flatMap(({ stay }) => (stay === null ? [] : [stay]));
  const preview = useLoad(
    () =>
      stays.length === 0
        ? Promise.resolve(null)
        : call<Preview>("stays.checkOut.preview", { stays }),
    [stays.join()]
  );
  const seen = preview.isLoading ? null : preview.data;
  const own = (seen?.accounts ?? []).filter(({ kind }) => kind === "guest");
  const others = (seen?.accounts ?? []).filter(
    ({ kind, left }) => kind !== "guest" && left > 0
  );
  const owing = own.filter(({ left }) => left > 0);
  const over = seen?.isOver === true ? own.filter(({ left }) => left < 0) : [];
  // The last room pays as it leaves; one that leaves others behind may pay with them.
  const isLast = seen?.isLast === true;
  /** What is typed belongs to the rooms ticked and to what they owe. */
  const keyOf = ({ id, left }: Owing): string =>
    [id ?? "", left, stays.join()].join("~");
  const partsOf = (account: Owing): readonly Part[] =>
    parts[keyOf(account)] ?? [
      { amount: isLast ? account.left : null, method: "cash" },
    ];
  const restOf = (account: Owing): number =>
    partsOf(account).reduce(
      (left, { amount }) => left - (amount ?? 0),
      account.left
    );
  const change = (account: Owing, next: readonly Part[]): void => {
    setParts({ ...parts, [keyOf(account)]: next });
    setProblem(null);
  };
  const isPaying = owing.some((account) =>
    partsOf(account).some(({ amount }) => (amount ?? 0) > 0)
  );
  const debt = isLast
    ? owing.reduce((sum, account) => sum + Math.max(0, restOf(account)), 0)
    : 0;
  const isEarly = rooms.some(
    ({ departure_on: day, id }) => picked.includes(id) && day > todayIso()
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Çıkış yap · ${rooms[0]?.contact_name ?? ""}`}
      description={
        rooms.length === 1
          ? `Oda ${rooms[0]?.room_title ?? ""} boşalır; çıkış için kimlik bildirimi beklemeye başlar.`
          : "Çıkan odaları işaretleyin; her biri boşalır ve çıkış için kimlik bildirimi beklemeye başlar."
      }
      submitLabel={isPaying ? "Tahsil et ve çıkış yap" : "Çıkış yap"}
      isSubmitting={save.isSaving}
      isSubmitDisabled={seen === null || over.length > 0}
      submitDisabledReason={
        over.length > 0
          ? "Önce fazla ödemeyi iade edin."
          : "En az bir oda işaretleyin."
      }
      isDirty={Object.keys(parts).length > 0 || asDebt}
      error={problem ?? save.error}
      onSubmit={async () => {
        // An account closes with nothing over; while rooms are left, the operation asks.
        const wrong =
          seen?.isOver === true && owing.some((account) => restOf(account) < 0)
            ? "Alınan tutar kalandan çok; tutarı düzeltin."
            : debt > 0 && !asDebt
              ? `Kalan ${moneyText(debt) ?? ""} için ödeme alın ya da “borç yaz”ı işaretleyin.`
              : null;
        setProblem(wrong);
        if (wrong !== null) return;
        const isDone = await save.run(async () => {
          const left = {
            stays,
            withInvoice: seen?.isOver === true && withInvoice,
            asDebt: debt > 0 && asDebt,
            payments: owing.flatMap((account) =>
              partsOf(account).flatMap(({ amount, method }) =>
                (amount ?? 0) > 0
                  ? [{ folio: account.id, amount, method: METHOD_OF[method] }]
                  : []
              )
            ),
          };
          const { invoices, papers } = await accept(left, (yes) =>
            call<{
              invoices: readonly { readonly id: string }[];
              papers: readonly Paper[];
            }>("stays.checkOut", { ...left, ...yes })
          );
          const [invoice] = invoices;
          if (invoice === undefined) say("Çıkış yapıldı.", papers[0] ?? null);
          // The guest waits for the invoice; the receipt is printed from the till's list too.
          else
            toast.success("Çıkış yapıldı.", {
              action: {
                label: "Faturayı aç",
                onClick: () =>
                  openFromNotice({ view: "invoice", id: invoice.id }),
              },
            });
        });
        if (isDone) onSaved();
      }}
      size="compact"
      testId="check-out-dialog"
      reads={[preview]}
    >
      <FormGrid>
        {rooms.length > 1 &&
          rooms.map(({ id, room_title: title }) => (
            <FormGridItem key={id} span={6}>
              <Checkbox
                label={`Oda ${title ?? ""}`}
                checked={picked.includes(id)}
                onChange={(event) =>
                  setPicked(
                    event.target.checked
                      ? [...picked, id]
                      : picked.filter((each) => each !== id)
                  )
                }
              />
            </FormGridItem>
          ))}
        {isEarly && (
          <FormGridItem span={12}>
            <Alert tone="info">
              Çıkış günü gelmedi; hesaba yalnız kalınan geceler yazılır.
            </Alert>
          </FormGridItem>
        )}
        {owing.map((account) => {
          const own = partsOf(account);
          const rest = restOf(account);
          return (
            <FormGridItem key={account.id ?? ""} span={12}>
              <p>{`${account.title}: ${moneyText(account.left) ?? ""} kalan`}</p>
              <FormGrid>
                {own.map((part, at) => {
                  const put = (patch: Partial<Part>): void => {
                    change(
                      account,
                      own.map((each, place) =>
                        place === at ? { ...each, ...patch } : each
                      )
                    );
                  };
                  return (
                    <Fragment key={at}>
                      <FormGridItem span={6}>
                        <MoneyField
                          label={
                            at === 0 ? "Alınan" : `Alınan (${String(at + 1)})`
                          }
                          value={part.amount}
                          error={
                            rest < 0 && at === own.length - 1
                              ? `Kalandan ${moneyText(-rest) ?? ""} fazla.`
                              : undefined
                          }
                          {...(isLast
                            ? {}
                            : {
                                hint: "Boş bırakırsanız son odayla ödenir.",
                              })}
                          onChange={(amount) => put({ amount })}
                        />
                      </FormGridItem>
                      <FormGridItem span={6}>
                        <MethodField
                          value={part.method}
                          onChange={(method) => put({ method })}
                        />
                      </FormGridItem>
                    </Fragment>
                  );
                })}
              </FormGrid>
              {rest > 0 &&
                own.length < MOST_PARTS &&
                own.every(({ amount }) => (amount ?? 0) > 0) && (
                  <Button
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.SMALL}
                    onClick={() =>
                      change(account, [
                        ...own,
                        { amount: rest, method: "card" },
                      ])
                    }
                  >
                    Kalanı başka türle al
                  </Button>
                )}
            </FormGridItem>
          );
        })}
        {debt > 0 && (
          <FormGridItem span={12}>
            <Checkbox
              label={`Kalan ${moneyText(debt) ?? ""} borç yaz`}
              checked={asDebt}
              onChange={(event) => {
                setAsDebt(event.target.checked);
                setProblem(null);
              }}
            />
          </FormGridItem>
        )}
        {seen !== null && owing.length === 0 && over.length === 0 && (
          <FormGridItem span={12}>
            <p>Misafirin ödeyeceği bir şey kalmadı.</p>
          </FormGridItem>
        )}
        {over.map(({ id, left, title }) => (
          <FormGridItem key={id ?? ""} span={12}>
            <Alert tone="warning">
              {`${title}: ${moneyText(-left) ?? ""} fazla ödemiş. Önce iade edin. `}
              <Button
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.XSMALL}
                onClick={() => {
                  // The booking stays in its tab: come back to, it is asked again from the start.
                  onClose();
                  land({ view: "account", id: id as string });
                }}
              >
                Hesabı aç
              </Button>
            </Alert>
          </FormGridItem>
        ))}
        {others.map(({ id, left, title }) => (
          <FormGridItem key={id ?? ""} span={12}>
            <Alert tone="info">
              {`${moneyText(left) ?? ""} ${title} hesabında kalır; misafirden istenmez.`}
            </Alert>
          </FormGridItem>
        ))}
        {seen?.isOver === true && own.length > 0 && (
          <FormGridItem span={12}>
            <Checkbox
              label="Misafirin fatura taslağını hazırla"
              checked={withInvoice}
              onChange={(event) => setWithInvoice(event.target.checked)}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export { CheckOutDialog };
