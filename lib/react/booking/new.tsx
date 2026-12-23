import { useNavigation, Wizard, useOnScreen } from "@handijitcom/app-kit/react";
import type { PaymentMethod } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { CHANNELS, SEGMENTS } from "@handijitcom/engine-accommodation";
import {
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  QuantityStepper,
  toast,
  TotalsList,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  act,
  ChoiceField,
  dayText,
  GuestField,
  labelIn,
  METHOD_OF,
  MoneyField,
  moneyText,
  nowWallTime,
  refusedFields,
  TextField,
  useLanding,
  wallText,
} from "../kit";
import type { Named } from "../kit";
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
  roomIssues,
  useRoomChoices,
  WhenRead,
} from "./room-form";
import type { RoomDraft } from "./room-form";
import { firstStay, partyText, agesOf, StayFields, stayIssues } from "./stay";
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
  readonly segment: string;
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

/** The last step, where the whole price is told. */
const SUMMARY = 3;
/** The step each refused field is on. */
const STEP_OF: Readonly<Record<string, number>> = {
  arrivalOn: 0,
  departureOn: 0,
  adults: 0,
  childAges: 0,
  contract: 0,
  roomType: 1,
  room: 1,
  board: 1,
  total: 1,
  manualReason: 1,
  overbookReason: 1,
  contactName: 2,
  phone: 2,
  email: 2,
  guest: 2,
  channel: 2,
  voucherNo: 2,
  segment: 2,
  groupName: 2,
  optionUntil: 2,
  note: 2,
};
/** A refusal's field as the wizard names it: `rooms.0.manual.reason` is the reason of the price. */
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
  contactName: card?.name ?? "",
  phone: card?.phone ?? "",
  email: card?.email ?? "",
  guest: card === null ? null : { id: card.id, name: card.name },
  channel: start?.contract === undefined ? "phone" : "agency",
  voucherNo: "",
  segment: "",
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
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const land = useLanding();
  const isHere = useOnScreen();
  const say = usePaper();
  const [initial] = useState(() => firstDraft(start, house, card));
  const [written, setDraft] = useState(initial);
  const [isBoardChosen, setBoardChosen] = useState(start?.board !== undefined);
  // What "Müsaitlik sor" answered is not asked again: the wizard goes on with the guest.
  const [index, setIndex] = useState(
    start?.roomType !== undefined && start.adults !== undefined ? 2 : 0
  );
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
      draft.roomType === null || each === 0 || index !== SUMMARY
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
      index,
      draft.contract,
      draft.total,
      draft.roomType,
      draft.board,
      JSON.stringify(asked),
    ]
  );
  const tax = (quote.data?.lodgingTax ?? 0) * draft.count;
  const ages = agesOf(draft.ages) ?? [];
  const check = (found: Errors): string | null => {
    setErrors(found);
    return Object.keys(found).length === 0
      ? null
      : "İşaretli alanları doldurun.";
  };
  const pickGuest = (guest: Named | null): void => {
    set({ guest });
    if (guest === null) return;
    void call<GuestFacts>("party.account:get", guest.id).then(
      (card) =>
        setDraft((kept) => ({
          ...kept,
          contactName: kept.contactName || card.name,
          phone: kept.phone || (card.phone ?? ""),
          email: kept.email || (card.email ?? ""),
        })),
      // The guest is chosen; only the name and the phone are typed by hand.
      () => undefined
    );
  };

  const save = async (): Promise<void> => {
    const room = {
      ...requestOf(draft, price),
      ...(draft.count > 1 ? { room: null } : {}),
    };
    try {
      const { id, code } = await call<{ id: string; code: string }>(
        "bookings.create",
        {
          contactName: draft.contactName,
          phone: draft.phone,
          email: draft.email,
          guest: draft.guest?.id ?? null,
          contract: draft.contract,
          channel: draft.channel,
          voucherNo: draft.voucherNo,
          segment: draft.segment,
          groupName: draft.groupName,
          optionUntil: draft.isOption ? draft.optionUntil : null,
          note: draft.note,
          rooms: Array.from({ length: draft.count }, () => room),
        }
      );
      toast.success(`${code} kaydedildi.`);
      // The booking stands whatever becomes of the money: a refused deposit is taken on its page.
      if (!isByContract && draft.deposit !== null && draft.deposit > 0)
        await act(async () =>
          say(
            `${moneyText(draft.deposit) ?? ""} kapora alındı.`,
            await call<Paper>("billing.collect", {
              booking: id,
              amount: draft.deposit,
              method: METHOD_OF[draft.method],
            })
          )
        );
      land({ view: "booking", id }, "replace");
    } catch (cause) {
      const refused = Object.fromEntries(
        Object.entries(refusedFields(cause) ?? {}).map(([field, message]) => [
          ownField(field),
          message,
        ])
      );
      const at = Object.keys(refused)
        .map((field) => STEP_OF[field])
        .find((step) => step !== undefined);
      if (at === undefined || !isHere()) throw cause;
      setErrors(refused);
      setIndex(at);
    }
  };

  const steps = [
    {
      id: "stay",
      label: "Tarih ve kişi",
      validate: () => check(stayIssues(draft)),
      render: () => (
        <FormGrid>
          <StayFields stay={draft} errors={errors} onChange={set} />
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
        </FormGrid>
      ),
    },
    {
      id: "room",
      label: "Oda ve fiyat",
      validate: () =>
        check({
          ...roomIssues(draft, house, price),
          ...(type !== undefined &&
          type.free < draft.count &&
          draft.overbookReason.trim().length < 3
            ? { overbookReason: "Nedenini yazın ya da başka oda seçin." }
            : {}),
        }),
      render: () => (
        <WhenRead isReady={choices.data !== null} error={choices.error}>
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
                isRoomAsked={draft.count === 1}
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
      ),
    },
    {
      id: "guest",
      label: term("guest"),
      validate: () =>
        check({
          ...(draft.contactName.trim() === ""
            ? { contactName: "Adını yazın." }
            : {}),
          ...(draft.isOption && draft.optionUntil === ""
            ? { optionUntil: "Opsiyonun bitişini yazın." }
            : {}),
        }),
      render: () => (
        <FormGrid>
          <FormGridItem span={6}>
            <TextField
              label="Ad soyad"
              isRequired
              value={draft.contactName}
              error={errors["contactName"]}
              onChange={(contactName) => set({ contactName })}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <TextField
              label="Telefon"
              value={draft.phone}
              placeholder="0532 000 00 00"
              error={errors["phone"]}
              onChange={(phone) => set({ phone })}
            />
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
          <FormGridItem span={6}>
            <TextField
              label="E-posta"
              value={draft.email}
              error={errors["email"]}
              onChange={(email) => set({ email })}
            />
          </FormGridItem>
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
          <FormGridItem span={4}>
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
          <FormGridItem span={4}>
            <ChoiceField<string>
              label="Segment"
              options={[{ value: "", label: "Seçilmedi" }, ...SEGMENTS]}
              value={draft.segment}
              error={errors["segment"]}
              onChange={(segment) => set({ segment })}
            />
          </FormGridItem>
          <FormGridItem span={4}>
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
      ),
    },
    {
      id: "summary",
      label: "Özet",
      render: () => (
        <>
          <TotalsList
            testId="booking-summary"
            items={[
              { term: term("guest"), description: draft.contactName },
              ...(isByContract
                ? [
                    {
                      term: "Oda ücretini öder",
                      description:
                        contracts.rows.find(({ id }) => id === draft.contract)
                          ?.agency ?? "Acenta",
                    },
                  ]
                : []),
              {
                term: "Tarih",
                description: `${dayText(draft.arrivalOn) as string} – ${dayText(draft.departureOn) as string}`,
              },
              {
                term: term("room"),
                description: [
                  draft.count > 1 ? `${String(draft.count)} oda` : null,
                  type?.name,
                  choices.data?.rooms.find(({ id }) => id === draft.room)
                    ?.title,
                  labelIn(house.boards, draft.board),
                ]
                  .filter(Boolean)
                  .join(" · "),
              },
              {
                term: "Kişi",
                description: partyText(draft.adults ?? 0, ages.length),
              },
              {
                term: "Durum",
                description: draft.isOption
                  ? `Opsiyonlu, ${wallText(draft.optionUntil)} saatine kadar`
                  : "Kesin",
              },
              ...(tax > 0
                ? [
                    {
                      term: "Oda ücreti (KDV dahil)",
                      description: moneyText(each * draft.count),
                    },
                    { term: "Konaklama vergisi", description: moneyText(tax) },
                  ]
                : []),
              {
                term: "Toplam (KDV dahil)",
                description: moneyText(each * draft.count + tax),
                isTotal: true,
              },
            ]}
          />
          {!isByContract && (
            <FormGrid>
              <FormGridItem span={6}>
                <MoneyField
                  label="Kapora"
                  hint="Şimdi alınmıyorsa boş bırakın; sonra rezervasyonun Hesap sekmesinden alınır."
                  value={draft.deposit}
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
        </>
      ),
    },
  ];
  return (
    <Wizard
      title="Yeni rezervasyon"
      steps={steps}
      stepIndex={index}
      onStepChange={setIndex}
      finishLabel="Rezervasyonu kaydet"
      isDirty={written !== initial}
      onFinish={save}
      onCancel={() => navigation.navigate({ view: "bookings" })}
      testId="booking-new"
    />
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
