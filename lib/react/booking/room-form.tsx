import { PatternState } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { Load } from "@handijitcom/app-kit/program-react";
import { Alert, FormGrid, FormGridItem } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import { ChoiceField, MoneyField, moneyText, TextField } from "../kit";
import type { House } from "./house";
import { agesOf, askedOf } from "./stay";
import type { Errors, StayDraft } from "./stay";
import type { TypePlace } from "./types";

/** A room of a booking as it is being chosen. */
type RoomDraft = StayDraft & {
  readonly roomType: string | null;
  /** The type of the room given; another than the one sold keeps the price of the one sold. */
  readonly givenType: string | null;
  readonly room: string | null;
  readonly board: string;
  /** The price of the whole stay when it is not the list's. */
  readonly total: number | null;
  readonly manualReason: string;
  readonly overbookReason: string;
};
type Choices = {
  readonly types: readonly TypePlace[];
  /** Null while they are read for the days and the type before the last change. */
  readonly rooms:
    readonly { readonly id: string; readonly title: string }[] | null;
};

/** What a booking is sold by: an agency's contract, as of the day it was booked on. */
type SoldBy = {
  readonly contract: string | null;
  /** Left out: today. */
  readonly bookedOn?: string;
};

/** The types with their places and prices for a stay, and the rooms free of the type given. */
const useRoomChoices = (
  draft: RoomDraft,
  soldBy: SoldBy,
  except?: string
): {
  readonly data: Choices | null;
  readonly error: string | null;
  /** What a form drawn from them waits for. */
  readonly reads: readonly Load<unknown>[];
} => {
  const { call } = useEngine();
  const asked = askedOf(draft);
  const key = asked === null ? "" : JSON.stringify([asked, soldBy]);
  const types = useLoad(
    () =>
      asked === null
        ? Promise.resolve([])
        : call<readonly TypePlace[]>("rooms.availability", {
            ...asked,
            ...soldBy,
          }),
    [key]
  );
  const rooms = useLoad(
    () =>
      asked === null || draft.givenType === null
        ? Promise.resolve([])
        : call<NonNullable<Choices["rooms"]>>("rooms.free", {
            arrivalOn: asked.arrivalOn,
            departureOn: asked.departureOn,
            roomType: draft.givenType,
            ...(except === undefined ? {} : { except }),
          }),
    [asked?.arrivalOn, asked?.departureOn, draft.givenType]
  );
  return {
    data:
      types.data === null
        ? null
        : { types: types.data, rooms: rooms.isLoading ? null : rooms.data },
    error: types.error ?? rooms.error,
    reads: [types, rooms],
  };
};

/** The list's price of the type and board chosen; null when the list has none. */
const listPrice = (
  { types }: Choices,
  { board, roomType }: Pick<RoomDraft, "board" | "roomType">
): number | null =>
  types
    .find(({ id }) => id === roomType)
    ?.prices.find((price) => price.board === board)?.total ?? null;

/** What a room is saved as, once its stay is whole. */
const requestOf = (
  draft: RoomDraft,
  price: number | null
): Readonly<Record<string, unknown>> => ({
  ...askedOf(draft),
  roomType: draft.roomType,
  room: draft.room,
  board: draft.board,
  manual:
    draft.total === null || draft.total === price
      ? null
      : { total: draft.total, reason: draft.manualReason },
  overbookReason: draft.overbookReason,
});

/** What is plainly missing of the choice, on its field. */
const roomIssues = (
  draft: RoomDraft,
  { isByRoom }: Pick<House, "isByRoom">,
  price: number | null
): Errors => ({
  ...(draft.roomType === null
    ? { roomType: isByRoom ? "Odayı seçin." : "Oda tipini seçin." }
    : draft.total === null && price === null
      ? { total: "Fiyat listesinde yok; tutarı yazın." }
      : {}),
});

/** Why a type cannot be sold on the days asked. */
const fullText = ({ allotment, isHeld }: TypePlace): string =>
  isHeld ? "acenta kontenjanında" : allotment === 0 ? "kontenjan dolu" : "dolu";

/**
 * The price of the stay. Cleared, the box stays empty for what is typed next; the list's price comes
 * back only when it is left empty.
 */
const TotalField = ({
  total,
  price,
  hint,
  error,
  onChange,
}: {
  readonly total: number | null;
  readonly price: number | null;
  readonly hint: string;
  readonly error: string | undefined;
  readonly onChange: (total: number | null) => void;
}): ReactElement => {
  const [isCleared, setCleared] = useState(false);
  return (
    <MoneyField
      label="Tutar (KDV dahil)"
      isRequired
      value={total ?? (isCleared ? null : price)}
      error={error}
      hint={hint}
      onChange={(next) => {
        setCleared(next === null);
        onChange(next);
      }}
      onLeave={(isEmpty) => {
        if (isEmpty) setCleared(false);
      }}
    />
  );
};

type RoomFieldsProps = {
  readonly draft: RoomDraft;
  readonly house: House;
  readonly choices: Choices;
  readonly errors: Errors;
  readonly onChange: (patch: Partial<RoomDraft>) => void;
};

/** Pansiyon tipi ve verilecek oda: chosen seldom, so a new booking keeps them closed. */
const RoomMoreFields = ({
  draft,
  house: { boards, isByRoom },
  choices,
  errors,
  isRoomAsked = true,
  onChange,
}: RoomFieldsProps & {
  /** Several rooms at once get their numbers later. */
  readonly isRoomAsked?: boolean;
}): ReactElement => {
  const type = choices.types.find(({ id }) => id === draft.roomType);
  const rooms = choices.rooms ?? [];
  // A room chosen for other days is said, not hidden: it is what would be saved.
  const isRoomListed =
    draft.room === null || rooms.some(({ id }) => id === draft.room);
  return (
    <FormGrid>
      <FormGridItem span={6}>
        <ChoiceField<string>
          label="Pansiyon tipi"
          isRequired
          options={boards}
          value={draft.board}
          error={errors["board"]}
          onChange={(board) => onChange({ board, total: null })}
        />
      </FormGridItem>
      {!isByRoom && isRoomAsked && (
        <>
          <FormGridItem span={6}>
            <ChoiceField<string>
              label="Verilecek odanın tipi"
              options={choices.types.map(({ id, name }) => ({
                value: id,
                label: name,
              }))}
              value={draft.givenType}
              hint={
                draft.givenType === draft.roomType
                  ? "Başka tipten oda verirseniz fiyat değişmez."
                  : `${type?.name ?? ""} fiyatıyla verilir.`
              }
              onChange={(givenType) => onChange({ givenType, room: null })}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <ChoiceField<string>
              label="Oda"
              options={[
                { value: "", label: "Sonra atanacak" },
                ...rooms.map(({ id, title }) => ({
                  value: id,
                  label: title,
                })),
                ...(isRoomListed
                  ? []
                  : [
                      {
                        value: draft.room as string,
                        label:
                          choices.rooms === null
                            ? "Oda okunuyor"
                            : "Seçilen oda bu tarihlerde boş değil",
                      },
                    ]),
              ]}
              value={draft.room ?? ""}
              error={errors["room"]}
              onChange={(room) => onChange({ room: room || null })}
            />
          </FormGridItem>
        </>
      )}
    </FormGrid>
  );
};

/** Oda tipi ve tutar. */
const RoomFields = ({
  draft,
  house: { isByRoom },
  choices,
  price,
  priceHint,
  errors,
  isFull,
  isByContract = false,
  onChange,
}: RoomFieldsProps & {
  /** What it costs unless another price is agreed. */
  readonly price: number | null;
  readonly priceHint: string;
  /** The type has no place left: it is sold only with a reason. */
  readonly isFull: boolean;
  /** It is sold by an agency's contract: full may be the agency's own rooms. */
  readonly isByContract?: boolean;
}): ReactElement => {
  const type = choices.types.find(({ id }) => id === draft.roomType);
  const isAgreed = draft.total !== null && draft.total !== price;
  const people = (draft.adults ?? 0) + (agesOf(draft.ages) ?? []).length;
  const isTooMany =
    choices.types.length > 0 &&
    choices.types.every(({ issue }) => issue !== null);
  return (
    <FormGrid>
      {isTooMany && (
        <FormGridItem span={12}>
          <Alert tone="warning">
            {`Hiçbir oda ${String(people)} kişi almaz; kişileri odalara bölün.`}
          </Alert>
        </FormGridItem>
      )}
      <FormGridItem span={6}>
        <ChoiceField<string>
          label={isByRoom ? "Oda" : "Oda tipi"}
          isRequired
          options={choices.types.map((each) => {
            const { id, name, free, prices, issue } = each;
            return {
              value: id,
              label: [
                name,
                issue !== null
                  ? "kişi sayısı sığmaz"
                  : free === 0
                    ? fullText(each)
                    : isByRoom
                      ? "boş"
                      : `${String(free)} boş`,
                moneyText(
                  prices.find(({ board }) => board === draft.board)?.total
                ),
              ]
                .filter(Boolean)
                .join(" · "),
            };
          })}
          value={draft.roomType}
          error={errors["roomType"] ?? type?.issue ?? undefined}
          onChange={(roomType) =>
            onChange({ roomType, givenType: roomType, room: null, total: null })
          }
        />
      </FormGridItem>
      <FormGridItem span={6}>
        <TotalField
          // Another room or board starts from its own price.
          key={`${draft.roomType ?? ""} ${draft.board}`}
          total={draft.total}
          price={price}
          error={errors["total"]}
          hint={priceHint}
          onChange={(total) => onChange({ total })}
        />
      </FormGridItem>
      <FormGridItem span={6}>
        {isAgreed ? (
          <TextField
            label="Fiyat neden değişti?"
            hint="İsterseniz yazın."
            value={draft.manualReason}
            error={errors["manualReason"]}
            onChange={(manualReason) => onChange({ manualReason })}
          />
        ) : null}
      </FormGridItem>
      {(isFull ||
        draft.overbookReason !== "" ||
        errors["overbookReason"] !== undefined) && (
        <>
          <FormGridItem span={12}>
            <Alert tone="warning">
              {`${
                type?.isHeld === true
                  ? "Kalan odalar başka acentaların kontenjanında."
                  : isByContract && type?.allotment === 0
                    ? "Acentanın bu tarihlerdeki kontenjanı dolu."
                    : "Bu tarihlerde boş oda yok."
              } Yine de satarsanız rezervasyon fazla satış olarak işaretlenir ve Bugün ekranında bekler.`}
            </Alert>
          </FormGridItem>
          <FormGridItem span={12}>
            <TextField
              label="Neden yine de satılıyor?"
              isRequired
              value={draft.overbookReason}
              error={errors["overbookReason"]}
              placeholder="Bir rezervasyonun iptali bekleniyor"
              onChange={(overbookReason) => onChange({ overbookReason })}
            />
          </FormGridItem>
        </>
      )}
    </FormGrid>
  );
};

/** What a form of a room waits for before it can be drawn. */
const WhenRead = ({
  isReady,
  error,
  children,
}: {
  readonly isReady: boolean;
  readonly error: string | null;
  readonly children: ReactNode;
}): ReactElement => (
  <PatternState isLoading={!isReady && error === null} error={error}>
    {isReady ? children : null}
  </PatternState>
);

export type { Choices, RoomDraft, SoldBy };
export {
  fullText,
  listPrice,
  requestOf,
  RoomFields,
  RoomMoreFields,
  roomIssues,
  useRoomChoices,
  WhenRead,
};
