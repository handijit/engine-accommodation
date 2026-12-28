import {
  NewRecordPage,
  useNavigation,
  useOnScreen,
} from "@handijitcom/app-kit/react";
import type { FormRead, PaymentMethod } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import { CHANNELS } from "@handijitcom/engine-accommodation";
import {
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  QuantityStepper,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef, useState } from "react";

import {
  ChoiceField,
  GuestField,
  METHOD_OF,
  MoneyField,
  moneyText,
  nowWallTime,
  refusedFields,
  TextField,
  useLanding,
} from "../kit";
import type { Named } from "../kit";
import { KnownField } from "../parts/known";
import { useContracts } from "../pages/contracts";
import { MethodField, usePaper } from "../money/collect";
import type { Paper } from "../money/collect";
import type { BookingStart, Route } from "../routes";
import { useHouse } from "./house";
import type { House } from "./house";
import {
  listPrice,
  requestOf,
  RoomFields,
  RoomMoreFields,
  roomIssues,
  useRoomChoices,
  WhenRead,
} from "./room-form";
import type { RoomDraft } from "./room-form";
import { askedOf, firstStay, StayFields, stayIssues } from "./stay";
import type { Errors } from "./stay";

type Draft = RoomDraft & {
  /** How many of the same room. */
  readonly count: number;
  /** The agency's contract it is sold by. */
  readonly contract: string | null;
  readonly contactName: string;
  readonly phone: string;
  readonly email: string;
  readonly guest: Named | null;
  readonly channel: string;
  readonly voucherNo: string;
  readonly groupName: string;
  readonly isOption: boolean;
  readonly optionUntil: string;
  readonly note: string;
  /** Money taken with the booking; null: none now. */
  readonly deposit: number | null;
  readonly method: PaymentMethod;
};

/** What a guest's card fills the form with. */
type GuestFacts = {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
};

/** The fields a guest's card fills: what is typed by hand stays, the rest follows the guest. */
type Filled = Pick<Draft, "contactName" | "email" | "phone">;
const GUEST_FIELDS: ReadonlySet<string> = new Set([
  "contactName",
  "email",
  "guest",
  "phone",
]);
const NOTHING_FILLED: Filled = { contactName: "", email: "", phone: "" };
const filledBy = (card: GuestFacts | null): Filled =>
  card === null
    ? NOTHING_FILLED
    : {
        contactName: card.name,
        phone: card.phone ?? "",
        email: card.email ?? "",
      };
const refill = (draft: Draft, before: Filled, after: Filled): Filled => ({
  contactName:
    draft.contactName === before.contactName || draft.contactName === ""
      ? after.contactName
      : draft.contactName,
  phone:
    draft.phone === before.phone || draft.phone === ""
      ? after.phone
      : draft.phone,
  email:
    draft.email === before.email || draft.email === ""
      ? after.email
      : draft.email,
});

type Saved = { readonly id: string; readonly code: string };

/** The fields of the closed section: a problem of one opens it. */
const MORE_FIELDS: ReadonlySet<string> = new Set([
  "email",
  "channel",
  "voucherNo",
  "groupName",
  "optionUntil",
  "note",
  "board",
  "contract",
  "room",
]);
/** A refusal's field as the page names it: `rooms.0.manual.reason` is the reason of the price. */
const ownField = (field: string): string => {
  const name = field.replace(/^rooms\.\d+\./, "");
  return name === "manual.reason"
    ? "manualReason"
    : name === "manual.total"
      ? "total"
      : (name.split(".")[0] as string);
};

const firstDraft = (
  start: BookingStart | undefined,
  { boards, optionHours }: House,
  card: GuestFacts | null
): Draft => ({
  ...firstStay(start),
  roomType: start?.roomType ?? null,
  givenType: start?.roomType ?? null,
  room: start?.room ?? null,
  board: start?.board ?? boards[0]?.value ?? "BB",
  total: null,
  manualReason: "",
  overbookReason: "",
  count: 1,
  contract: start?.contract ?? null,
  ...filledBy(card),
  guest: card === null ? null : { id: card.id, name: card.name },
  channel: start?.contract === undefined ? "phone" : "agency",
  voucherNo: "",
  groupName: "",
  isOption: false,
  optionUntil: nowWallTime(optionHours),
  note: "",
  deposit: null,
  method: "cash",
});

const BookingForm = ({
  start,
  house,
  card,
}: {
  readonly start: BookingStart | undefined;
  readonly house: House;
  /** The guest whose page the booking was begun from. */
  readonly card: GuestFacts | null;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const isHere = useOnScreen();
  const say = usePaper();
  const [initial] = useState(() => firstDraft(start, house, card));
  const [written, setDraft] = useState(initial);
  /** What the chosen guest's card filled in, and whose card is being read. */
  const filled = useRef(filledBy(card));
  const asking = useRef<string | null>(null);
  const [isCardRead, setCardRead] = useState(true);
  // A card that could not be read holds nothing: the name and the phone are typed by hand.
  const guestCard: FormRead = {
    isLoading: !isCardRead,
    error: null,
    reload: () => undefined,
  };
  const [isBoardChosen, setBoardChosen] = useState(start?.board !== undefined);
  const [errors, setErrors] = useState<Errors>({});
  const set = (patch: Partial<Draft>): void => {
    if (patch.board !== undefined) setBoardChosen(true);
    setDraft((kept) => ({ ...kept, ...patch }));
    setErrors((kept) =>
      Object.fromEntries(
        Object.entries(kept).filter(([field]) => !Object.hasOwn(patch, field))
      )
    );
  };
  const contracts = useContracts(house.hasAgencies);
  const isByContract = written.contract !== null;
  const choices = useRoomChoices(written, { contract: written.contract });
  // Until one is chosen, the first board the price list sells.
  const priced = house.boards.find(({ value }) =>
    choices.data?.types.some(({ prices }) =>
      prices.some(({ board }) => board === value)
    )
  );
  const draft: Draft =
    isBoardChosen || priced === undefined
      ? written
      : { ...written, board: priced.value };
  const price = choices.data === null ? null : listPrice(choices.data, draft);
  const type = choices.data?.types.find(({ id }) => id === draft.roomType);
  const each = draft.total ?? price ?? 0;
  const asked = requestOf(draft, price);
  const quote = useLoad(
    () =>
      draft.roomType === null || each === 0 || askedOf(draft) === null
        ? Promise.resolve(null)
        : call<{ lodgingTax: number }>("pricing.quote", {
            arrivalOn: asked["arrivalOn"],
            departureOn: asked["departureOn"],
            adults: asked["adults"],
            childAges: asked["childAges"],
            roomType: draft.roomType,
            board: draft.board,
            total: draft.total,
            contract: draft.contract,
          }),
    [
      draft.contract,
      draft.total,
      draft.roomType,
      draft.board,
      JSON.stringify(asked),
    ]
  );
  const tax = (quote.data?.lodgingTax ?? 0) * draft.count;
  const validate = (): string | null => {
    const found: Errors = {
      ...stayIssues(draft),
      ...roomIssues(draft, house, price),
      ...(type !== undefined &&
      type.free < draft.count &&
      draft.overbookReason.trim().length < 3
        ? { overbookReason: "Nedenini yazın ya da başka oda seçin." }
        : {}),
      ...(draft.contactName.trim() === ""
        ? { contactName: "Adını yazın." }
        : {}),
      ...(draft.isOption && draft.optionUntil === ""
        ? { optionUntil: "Opsiyonun bitişini yazın." }
        : {}),
    };
    setErrors(found);
    return Object.keys(found).length === 0
      ? null
      : "İşaretli alanları doldurun.";
  };
  /** The guest was found by the name or the phone typed: another one typed is of somebody else. */
  const isFound = useRef(false);
  const pickGuest = (
    guest: Named | null,
    /** What was typed to find them, which their card takes the place of. */
    typed: Partial<Pick<Draft, "contactName" | "phone">> = {}
  ): void => {
    isFound.current = guest !== null && Object.keys(typed).length > 0;
    const before = filled.current;
    filled.current = NOTHING_FILLED;
    asking.current = guest?.id ?? null;
    setCardRead(guest === null);
    setDraft((kept) => ({
      ...kept,
      guest,
      ...refill(kept, before, NOTHING_FILLED),
      ...typed,
    }));
    setErrors((kept) =>
      Object.fromEntries(
        Object.entries(kept).filter(([field]) => !GUEST_FIELDS.has(field))
      )
    );
    if (guest === null) return;
    // Another guest may be chosen before this one's card is read.
    const isAsked = (): boolean => asking.current === guest.id;
    void call<GuestFacts>("party.account:get", guest.id)
      .then(
        (read) => {
          if (!isAsked()) return;
          const after = filledBy(read);
          filled.current = after;
          setDraft((kept) => ({
            ...kept,
            ...refill(kept, NOTHING_FILLED, after),
          }));
        },
        // The guest is chosen; only the name and the phone are typed by hand.
        () => undefined
      )
      .finally(() => {
        if (isAsked()) setCardRead(true);
      });
  };

  const typeWho = (typed: Partial<Pick<Draft, "contactName" | "phone">>) => {
    if (isFound.current) pickGuest(null);
    set(typed);
  };

  const accept = useAccept();
  const save = async (): Promise<void> => {
    const room = {
      ...requestOf(draft, price),
      ...(draft.count > 1 ? { room: null } : {}),
    };
    const deposit = isByContract ? 0 : (draft.deposit ?? 0);
    const booking = {
      contactName: draft.contactName,
      phone: draft.phone,
      email: draft.email,
      guest: draft.guest?.id ?? null,
      contract: draft.contract,
      channel: draft.channel,
      voucherNo: draft.voucherNo,
      groupName: draft.groupName,
      optionUntil: draft.isOption ? draft.optionUntil : null,
      note: draft.note,
      rooms: Array.from({ length: draft.count }, () => room),
    };
    try {
      if (deposit === 0) {
        const { id, code } = await call<Saved>("bookings.create", booking);
        toast.success(`${code} kaydedildi.`);
        land({ view: "booking", id }, "replace");
        return;
      }
      const paid = {
        ...booking,
        deposit: { amount: deposit, method: METHOD_OF[draft.method] },
      };
      const { id, code, paper } = await accept(paid, (yes) =>
        call<Saved & { paper: Paper }>("bookings.createWithDeposit", {
          ...paid,
          ...yes,
        })
      );
      say(
        `${code} kaydedildi, ${moneyText(deposit) ?? ""} kapora alındı.`,
        paper
      );
      land({ view: "booking", id }, "replace");
    } catch (cause) {
      if (isHere())
        setErrors(
          Object.fromEntries(
            Object.entries(refusedFields(cause) ?? {}).map(
              ([field, message]) => [ownField(field), message]
            )
          )
        );
      throw cause;
    }
  };

  return (
    <NewRecordPage
      title="Yeni rezervasyon"
      testId="booking-new"
      reads={[...choices.reads, quote, contracts.read, guestCard]}
      isDirty={written !== initial}
      onCancel={() => navigation.navigate({ view: "bookings" })}
      validate={validate}
      saveLabel="Rezervasyonu kaydet"
      onSave={save}
      hasMoreProblem={Object.keys(errors).some((field) =>
        MORE_FIELDS.has(field)
      )}
      summary={
        each === 0
          ? undefined
          : [
              draft.count > 1
                ? `${String(draft.count)} oda`
                : (choices.data?.rooms?.find(({ id }) => id === draft.room)
                    ?.title ?? null),
              house.boards.find(({ value }) => value === draft.board)?.label,
              isByContract
                ? `Oda ücretini ${contracts.rows.find(({ id }) => id === draft.contract)?.agency ?? "acenta"} öder`
                : null,
              tax > 0 ? `Konaklama vergisi ${moneyText(tax) ?? ""}` : null,
              `Toplam (KDV dahil) ${moneyText(each * draft.count + tax) ?? ""}`,
            ]
              .filter(Boolean)
              .join(" · ")
      }
      more={
        <>
          {choices.data !== null && (
            <RoomMoreFields
              draft={draft}
              house={house}
              choices={choices.data}
              errors={errors}
              isRoomAsked={draft.count === 1}
              onChange={set}
            />
          )}
          <FormGrid>
            {contracts.options.length > 0 && (
              <FormGridItem span={12}>
                <ChoiceField<string>
                  label="Acenta kontratı"
                  options={[
                    { value: "", label: "Kontratsız, genel fiyat" },
                    ...contracts.options,
                  ]}
                  value={draft.contract ?? ""}
                  error={errors["contract"]}
                  hint="Seçerseniz fiyat ve kontenjan kontrattan gelir; oda ücretini acenta öder."
                  onChange={(picked) =>
                    set({
                      contract: picked || null,
                      channel: picked === "" ? "phone" : "agency",
                      total: null,
                      overbookReason: "",
                    })
                  }
                />
              </FormGridItem>
            )}
            <FormGridItem span={6}>
              <Field label="Durum">
                {({ id }) => (
                  <ChipGroup<"firm" | "option">
                    id={id}
                    label="Durum"
                    options={[
                      { value: "firm", label: "Kesin" },
                      { value: "option", label: "Opsiyonlu" },
                    ]}
                    value={draft.isOption ? "option" : "firm"}
                    onChange={(next) => {
                      if (next !== null) set({ isOption: next === "option" });
                    }}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={6}>
              {draft.isOption ? (
                <Field
                  label="Opsiyon bitişi"
                  isRequired
                  error={errors["optionUntil"]}
                >
                  {(props) => (
                    <DateField
                      {...props}
                      type="datetime-local"
                      value={draft.optionUntil}
                      onChange={(event) =>
                        set({ optionUntil: event.target.value })
                      }
                    />
                  )}
                </Field>
              ) : null}
            </FormGridItem>
            <FormGridItem span={6}>
              <ChoiceField<string>
                label="Nereden geldi"
                isRequired
                options={
                  isByContract
                    ? CHANNELS.filter(({ value }) => value === "agency")
                    : CHANNELS
                }
                value={draft.channel}
                error={errors["channel"]}
                onChange={(channel) => set({ channel })}
              />
            </FormGridItem>
            <FormGridItem span={6}>
              <TextField
                label="Voucher no"
                value={draft.voucherNo}
                error={errors["voucherNo"]}
                onChange={(voucherNo) => set({ voucherNo })}
              />
            </FormGridItem>
            <FormGridItem span={6}>
              <TextField
                label="Grup adı"
                value={draft.groupName}
                error={errors["groupName"]}
                onChange={(groupName) => set({ groupName })}
              />
            </FormGridItem>
            <FormGridItem span={6}>
              <TextField
                label="E-posta"
                value={draft.email}
                error={errors["email"]}
                onChange={(email) => set({ email })}
              />
            </FormGridItem>
            <FormGridItem span={12}>
              <TextField
                label="Not"
                rows={2}
                value={draft.note}
                error={errors["note"]}
                onChange={(note) => set({ note })}
              />
            </FormGridItem>
          </FormGrid>
        </>
      }
    >
      <FormGrid>
        <StayFields stay={draft} errors={errors} onChange={set} />
      </FormGrid>
      {/* A read that failed is said by the page, with the way to try again. */}
      <WhenRead
        isReady={choices.data !== null || choices.error !== null}
        error={null}
      >
        {choices.data !== null && (
          <>
            <RoomFields
              draft={draft}
              house={house}
              choices={choices.data}
              price={price}
              priceHint={
                price === null
                  ? type === undefined
                    ? isByContract
                      ? "Oda tipini seçin; tutar kontrattan gelir."
                      : "Oda tipini seçin; tutar fiyat listesinden gelir."
                    : isByContract
                      ? "Kontratta bu geceler için fiyat yok; anlaşılan tutarı yazın."
                      : "Fiyat listesinde yok; anlaşılan tutarı yazın."
                  : draft.count > 1
                    ? "Bir odanın bütün gecelerinin toplamı."
                    : isByContract
                      ? "Bütün gecelerin toplamı, kontratın fiyatından."
                      : "Bütün gecelerin toplamı, fiyat listesinden."
              }
              errors={errors}
              isFull={type !== undefined && type.free < draft.count}
              isByContract={isByContract}
              onChange={set}
            />
            {!house.isByRoom && (
              <FormGrid>
                <FormGridItem span={6}>
                  <Field label="Oda sayısı">
                    {() => (
                      <QuantityStepper
                        label="Oda sayısı"
                        min={1}
                        max={100}
                        value={draft.count}
                        onChange={(count) => set({ count })}
                      />
                    )}
                  </Field>
                </FormGridItem>
              </FormGrid>
            )}
          </>
        )}
      </WhenRead>
      <FormGrid>
        <FormGridItem span={6}>
          <Field label="Ad soyad" isRequired error={errors["contactName"]}>
            {(control) => (
              <KnownField
                control={control}
                label="Ad soyad"
                type="text"
                value={draft.contactName}
                onChange={(contactName) => typeWho({ contactName })}
                onPick={(guest) =>
                  pickGuest(guest, { contactName: guest.name })
                }
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Telefon" error={errors["phone"]}>
            {(control) => (
              <KnownField
                control={control}
                label="Telefon"
                type="tel"
                value={draft.phone}
                onChange={(phone) => typeWho({ phone })}
                onPick={(guest) => pickGuest(guest, { phone: "" })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <GuestField
            label="Kayıtlı misafir ya da firma"
            hint="Yoksa boş bırakın; kaydı girişte açılır."
            value={draft.guest}
            error={errors["guest"]}
            onChange={pickGuest}
          />
        </FormGridItem>
      </FormGrid>
      {!isByContract && (
        <FormGrid>
          <FormGridItem span={6}>
            <MoneyField
              label="Kapora"
              hint="Şimdi alınmıyorsa boş bırakın; sonra rezervasyonun Hesap sekmesinden alınır."
              value={draft.deposit}
              error={errors["deposit"]}
              onChange={(deposit) => set({ deposit })}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <MethodField
              value={draft.method}
              onChange={(method) => set({ method })}
            />
          </FormGridItem>
        </FormGrid>
      )}
    </NewRecordPage>
  );
};

/** Yeni rezervasyon: from nothing, from a night of the calendar, from "Müsaitlik sor" or a guest. */
const BookingNewPage = ({
  start,
}: {
  readonly start?: BookingStart;
}): ReactElement => {
  const { call } = useEngine();
  const house = useHouse();
  const guest = start?.guest;
  const card = useLoad(
    async () =>
      guest === undefined
        ? null
        : await call<GuestFacts>("party.account:get", guest),
    []
  );
  return (
    <WhenRead isReady={house !== null && !card.isLoading} error={card.error}>
      {house !== null && !card.isLoading && (
        <BookingForm start={start} house={house} card={card.data} />
      )}
    </WhenRead>
  );
};

export { BookingNewPage };
