import { todayIso } from "@handijitcom/app-kit";
import { useNavigation, WriteFormDialog } from "@handijitcom/app-kit/react";
import type { PaymentMethod } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  Alert,
  Button,
  Checkbox,
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { BookingRoom } from "../booking/types";
import { METHOD_OF, moneyText, useLanding } from "../kit";
import { usePaper } from "../money/collect";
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
type Way = PaymentMethod | "later";

const WAYS: readonly { readonly value: Way; readonly label: string }[] = [
  { value: "cash", label: "Nakit" },
  { value: "card", label: "Kart" },
  { value: "transfer", label: "Havale" },
];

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
  const landing = useLanding();
  const navigation = useNavigation<Route>();
  const say = usePaper();
  const save = useFormSave();
  const [picked, setPicked] = useState<readonly string[]>(
    rooms.map(({ id }) => id)
  );
  const [ways, setWays] = useState<Readonly<Record<string, Way>>>({});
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
  const wayOf = (id: string | null): Way =>
    ways[id ?? ""] ?? (seen?.isLast === true ? "cash" : "later");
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
      submitLabel={
        owing.some(({ id }) => wayOf(id) !== "later")
          ? "Tahsil et ve çıkış yap"
          : "Çıkış yap"
      }
      isSubmitting={save.isSaving}
      isSubmitDisabled={seen === null || over.length > 0}
      submitDisabledReason={
        over.length > 0
          ? "Önce fazla ödemeyi iade edin."
          : stays.length === 0
            ? "En az bir oda işaretleyin."
            : "Hesap okunuyor."
      }
      isDirty={Object.keys(ways).length > 0}
      error={save.error ?? preview.error}
      onSubmit={async () => {
        const isDone = await save.run(async () => {
          const { invoices, papers } = await call<{
            invoices: readonly { readonly id: string }[];
            papers: readonly Paper[];
          }>("stays.checkOut", {
            stays,
            withInvoice: seen?.isOver === true && withInvoice,
            payments: owing.flatMap(({ id, left }) => {
              const way = wayOf(id);
              return way === "later"
                ? []
                : [{ folio: id, amount: left, method: METHOD_OF[way] }];
            }),
          });
          const [invoice] = invoices;
          if (invoice === undefined) say("Çıkış yapıldı.", papers[0] ?? null);
          // The guest waits for the invoice; the receipt is printed from the till's list too.
          else
            toast.success("Çıkış yapıldı.", {
              action: {
                label: "Faturayı aç",
                onClick: () =>
                  navigation.navigate({ view: "invoice", id: invoice.id }),
              },
            });
        });
        if (isDone) onSaved();
      }}
      size="compact"
      testId="check-out-dialog"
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
        {owing.map(({ id, left, title }) => (
          <FormGridItem key={id ?? ""} span={12}>
            <Field label={`${title}: ${moneyText(left) ?? ""} kalan`}>
              {({ id: control }) => (
                <ChipGroup<Way>
                  id={control}
                  label={`${title}: ödeme türü`}
                  options={
                    seen?.isLast === true
                      ? [...WAYS]
                      : [
                          ...WAYS,
                          { value: "later", label: "Son odayla ödenecek" },
                        ]
                  }
                  value={wayOf(id)}
                  onChange={(way) => {
                    if (way !== null) setWays({ ...ways, [id ?? ""]: way });
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        ))}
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
                onClick={() =>
                  landing.navigate({ view: "account", id: id as string })
                }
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
