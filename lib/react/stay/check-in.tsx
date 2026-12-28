import { formatDay } from "@handijitcom/app-kit";
import {
  NewRecordPage,
  PatternState,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { Load } from "@handijitcom/app-kit/program-react";
import {
  identityIssues,
  nightCount,
  ROOM_STATES,
} from "@handijitcom/engine-accommodation";
import type {
  GuestIdentity,
  Night,
  RoomState,
} from "@handijitcom/engine-accommodation";
import {
  Alert,
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { BookingRoomRow } from "../booking/types";
import {
  ChoiceField,
  labelIn,
  moneyText,
  plusDays,
  refusedFields,
} from "../kit";
import type { Route } from "../routes";
import { guestInput, namesOf, newPerson, PersonFields } from "./person";
import type { Person } from "./person";

/** `stays.checkIn.read`. */
type CheckIn = {
  readonly bookingRoom: BookingRoomRow;
  readonly rooms: readonly { readonly id: string; readonly title: string }[];
  /** How each room stands, by its id; none where rooms are not kept here. */
  readonly states: Readonly<Record<string, RoomState>>;
  /** Who has not left a room yet, by its id. */
  readonly occupants: Readonly<Record<string, string>>;
  /** The nights the guest may enter for, the rooms free for each and what it comes to. */
  readonly nights: readonly {
    readonly night: Night;
    readonly arrivalOn: string;
    readonly departureOn: string;
    readonly rooms: readonly { readonly id: string; readonly title: string }[];
    readonly total: number | null;
    /** What stands in the way of it. */
    readonly why: string | null;
  }[];
  readonly usual: Night | null;
  /** Why the night before can not be chosen, while it might be looked for. */
  readonly whyNotPrevious: string | null;
  readonly people: number;
  readonly contactName: string;
  readonly guest: {
    readonly id: string;
    readonly name: string;
    readonly isBlacklisted: boolean;
  } | null;
  /** Without the name when the card was given another since. */
  readonly last: Partial<Omit<GuestIdentity, "isWithParent">> | null;
};

const CheckInForm = ({
  read,
  load,
}: {
  readonly read: CheckIn;
  readonly load: Load<CheckIn>;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const { bookingRoom: row, guest, last, people, states } = read;
  /** " · Kirli" beside a room that is not ready, or who has not left it. */
  const stateOf = (id: string | null): string => {
    const name = read.occupants[id ?? ""];
    if (name !== undefined) return ` · ${name} içeride`;
    const state = states[id ?? ""] ?? "clean";
    return state === "clean" ? "" : ` · ${String(labelIn(ROOM_STATES, state))}`;
  };
  /** How long a room keeps the guest waiting: not at all, for its cleaning, for who is in. */
  const waitOf = (id: string): number =>
    read.occupants[id] !== undefined ? 2 : stateOf(id) === "" ? 0 : 1;
  const insider = (id: string | null): string | undefined =>
    id === null ? undefined : read.occupants[id];
  const occupied = (id: string | null): string | null => {
    const name = insider(id);
    return name === undefined
      ? null
      : `Bu odada ${name} var; önce çıkışını yapın.`;
  };
  /** The rooms free for a night, the ready ones first. */
  const roomsFor = (night: Night | null) =>
    [
      ...(read.nights.find((each) => each.night === night)?.rooms ??
        read.rooms),
    ].sort((a, b) => waitOf(a.id) - waitOf(b.id));
  const roomFor = (night: Night | null, kept: string | null): string | null => {
    const free = roomsFor(night);
    return kept !== null &&
      (kept === row.room || free.some(({ id }) => id === kept))
      ? kept
      : (free[0]?.id ?? null);
  };
  const [first] = useState(() => ({
    night: read.usual,
    room: roomFor(read.usual, row.room),
    persons: [
      newPerson({
        ...namesOf(guest?.name ?? read.contactName),
        ...last,
      }),
    ] as readonly Person[],
  }));
  const [draft, setDraft] = useState(first);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const { night, persons, room } = draft;
  const rooms = roomsFor(night);
  const chosen = read.nights.find((each) => each.night === night);
  const departureOn = chosen?.departureOn ?? row.departure_on;
  const options = [
    // The room given beforehand is among the free ones; one that is not free any more says so.
    ...rooms.map(({ id, title }) => ({
      value: id,
      label: `${title}${stateOf(id)}`,
    })),
    ...(row.room !== null && !rooms.some(({ id }) => id === row.room)
      ? [{ value: row.room, label: `${row.room_title ?? ""} · dolu` }]
      : []),
  ];
  const validate = (): string | null => {
    const found = {
      ...(typeof chosen?.why === "string" ? { night: chosen.why } : {}),
      ...(room === null
        ? { room: "Odayı seçin." }
        : occupied(room) === null
          ? {}
          : { room: occupied(room) as string }),
      ...Object.fromEntries(
        persons.flatMap((person, at) =>
          identityIssues(person).map(({ field, message }) => [
            `guests.${String(at)}.${field}`,
            message,
          ])
        )
      ),
    };
    setErrors(found);
    return Object.keys(found).length === 0
      ? null
      : "İşaretli alanları doldurun.";
  };
  const change = (at: number, patch: Partial<Person>): void => {
    setDraft((kept) => ({
      ...kept,
      persons: kept.persons.map((person, place) =>
        place === at ? { ...person, ...patch } : person
      ),
    }));
    setErrors({});
  };
  const save = async (): Promise<void> => {
    try {
      const { elsewhere } = await call<{ elsewhere: readonly string[] }>(
        "stays.checkIn",
        {
          bookingRoom: row.id,
          room,
          night,
          guests: persons.map(guestInput),
        }
      );
      if (elsewhere.length === 0)
        toast.success("Giriş yapıldı.", {
          description: "Kimlik bildirimi bekleyenlere eklendi.",
        });
      else
        toast.warning("Giriş yapıldı; aynı kimlik başka odada da var.", {
          description: `${elsewhere.join("; ")}. Yanlışsa Odalar sekmesinden girişi geri alın.`,
        });
      navigation.replace({ view: "booking", id: row.booking });
    } catch (cause) {
      setErrors(refusedFields(cause) ?? {});
      throw cause;
    }
  };
  return (
    <NewRecordPage
      title={`Giriş yap · ${read.contactName}`}
      testId="check-in"
      reads={[load]}
      isDirty={draft !== first}
      onCancel={() => navigation.navigate({ view: "booking", id: row.booking })}
      validate={validate}
      saveLabel="Girişi tamamla"
      onSave={save}
      summary={[
        options.find(({ value }) => value === room)?.label,
        `${formatDay(chosen?.arrivalOn ?? row.arrival_on)} – ${formatDay(departureOn)}`,
        `${String(persons.length)} konaklayan`,
      ]
        .filter(Boolean)
        .join(" · ")}
    >
      <FormGrid>
        {guest?.isBlacklisted === true && (
          <FormGridItem span={12}>
            <Alert tone="danger" title="Kara listede">
              {`${guest.name} kara listede; sayfasındaki notuna bakın.`}
            </Alert>
          </FormGridItem>
        )}
        {read.nights.length > 1 && (
          <FormGridItem span={12}>
            <Field
              label="Hangi gece?"
              error={errors["night"]}
              {...(chosen === undefined
                ? {}
                : {
                    hint: `${formatDay(chosen.arrivalOn)} – ${formatDay(chosen.departureOn)}, ${String(nightCount(chosen))} gece${chosen.total === null ? "" : `, ${moneyText(chosen.total) ?? ""}`}. Giriş saati şimdi olarak yazılır.`,
                  })}
            >
              {({ id }) => (
                <ChipGroup<Night>
                  id={id}
                  label="Hangi gece?"
                  options={read.nights.map((each) => ({
                    value: each.night,
                    label:
                      each.night === "previous" ? "Önceki gece" : "Bu gece",
                  }))}
                  value={night}
                  onChange={(next) => {
                    if (next === null) return;
                    setDraft((kept) => ({
                      ...kept,
                      night: next,
                      room: roomFor(next, kept.room),
                    }));
                    setErrors({});
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        {read.nights.length === 1 &&
          (chosen?.night === "previous" ||
            (typeof read.whyNotPrevious === "string" &&
              chosen !== undefined)) && (
            <FormGridItem span={12}>
              <Alert tone="info">
                {read.whyNotPrevious ??
                  `Giriş ${formatDay(plusDays(departureOn, -1))} gecesine yazılır; misafir daha uzun kalacaksa önce çıkış tarihini değiştirin.`}
              </Alert>
            </FormGridItem>
          )}
        <FormGridItem span={6}>
          <ChoiceField<string>
            label="Oda"
            isRequired
            options={options}
            value={room}
            error={errors["room"] ?? occupied(room) ?? undefined}
            hint={
              options.length === 0
                ? "Bu tipten boş oda yok; rezervasyondan başka tipten oda verin."
                : `${row.type_name}, ${formatDay(departureOn)} gününe kadar boş olanlar.`
            }
            onChange={(next) => {
              setDraft((kept) => ({ ...kept, room: next }));
              setErrors({});
            }}
          />
        </FormGridItem>
        {insider(room) === undefined && stateOf(room) !== "" && (
          <FormGridItem span={12}>
            <Alert tone="warning">
              Bu oda henüz hazır değil; temizlendikten sonra verin ya da başka
              oda seçin.
            </Alert>
          </FormGridItem>
        )}
      </FormGrid>
      {persons.map((person, at) => (
        <PersonFields
          key={person.key}
          person={person}
          title={`${String(at + 1)}. konaklayan`}
          canBeWithParent={at > 0}
          errors={Object.fromEntries(
            Object.entries(errors).flatMap(([field, message]) =>
              field.startsWith(`guests.${String(at)}.`)
                ? [[field.split(".")[2] as string, message]]
                : []
            )
          )}
          onChange={(patch) => change(at, patch)}
          {...(at === 0
            ? {}
            : {
                onRemove: () =>
                  setDraft((kept) => ({
                    ...kept,
                    persons: kept.persons.filter(
                      ({ key }) => key !== person.key
                    ),
                  })),
              })}
        />
      ))}
      {persons.length < people ? (
        <div>
          <p>
            {`Rezervasyon ${String(people)} kişilik, ${String(persons.length)} kişi yazıldı. Sonradan gelen Konaklayanlar'dan eklenir.`}
          </p>
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() =>
              setDraft((kept) => ({
                ...kept,
                persons: [
                  ...kept.persons,
                  newPerson({
                    lastName: kept.persons[0]?.lastName ?? "",
                  }),
                ],
              }))
            }
          >
            Konaklayan ekle
          </WriteButton>
        </div>
      ) : (
        <p>
          {`Rezervasyon ${String(people)} kişilik. Daha çok kişi kalacaksa önce rezervasyonda kişi sayısını değiştirin.`}
        </p>
      )}
    </NewRecordPage>
  );
};

/** Giriş yap: the key, and who sleeps in the room. */
const CheckInPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(
    () => call<CheckIn>("stays.checkIn.read", { bookingRoom: id }),
    [id]
  );
  return (
    <PatternState
      isLoading={load.data === null && load.error === null}
      error={load.error}
      onRetry={load.reload}
    >
      {load.data !== null && <CheckInForm read={load.data} load={load} />}
    </PatternState>
  );
};

export { CheckInPage };
