import { formatDay } from "@handijitcom/app-kit";
import {
  PatternState,
  useNavigation,
  Wizard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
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
  TotalsList,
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
  readonly last: Omit<GuestIdentity, "isWithParent"> | null;
};

const CheckInForm = ({ read }: { readonly read: CheckIn }): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const { bookingRoom: row, guest, last, people, states } = read;
  /** " · Kirli" beside a room that is not ready. */
  const stateOf = (id: string | null): string => {
    const state = states[id ?? ""] ?? "clean";
    return state === "clean" ? "" : ` · ${String(labelIn(ROOM_STATES, state))}`;
  };
  /** The rooms free for a night, the ready ones first. */
  const roomsFor = (night: Night | null) =>
    [
      ...(read.nights.find((each) => each.night === night)?.rooms ??
        read.rooms),
    ].sort(
      (a, b) => Number(stateOf(a.id) !== "") - Number(stateOf(b.id) !== "")
    );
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
      newPerson(last ?? namesOf(guest?.name ?? read.contactName)),
    ] as readonly Person[],
  }));
  const [draft, setDraft] = useState(first);
  const [index, setIndex] = useState(0);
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
  const check = (found: Readonly<Record<string, string>>): string | null => {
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
      await call("stays.checkIn", {
        bookingRoom: row.id,
        room,
        night,
        guests: persons.map(guestInput),
      });
      toast.success("Giriş yapıldı.", {
        description: "Kimlik bildirimi bekleyenlere eklendi.",
      });
      navigation.replace({ view: "booking", id: row.booking });
    } catch (cause) {
      const refused = refusedFields(cause);
      const step =
        refused === null
          ? undefined
          : refused["room"] !== undefined || refused["night"] !== undefined
            ? 0
            : Object.keys(refused).some((field) => /^guests\.\d/.test(field))
              ? 1
              : undefined;
      if (refused === null || step === undefined) throw cause;
      setErrors(refused);
      setIndex(step);
    }
  };
  const steps = [
    {
      id: "room",
      label: "Oda",
      validate: () =>
        check({
          ...(typeof chosen?.why === "string" ? { night: chosen.why } : {}),
          ...(room === null ? { room: "Odayı seçin." } : {}),
        }),
      render: () => (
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
              error={errors["room"]}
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
          {stateOf(room) !== "" && (
            <FormGridItem span={12}>
              <Alert tone="warning">
                Bu oda henüz hazır değil; temizlendikten sonra verin ya da başka
                oda seçin.
              </Alert>
            </FormGridItem>
          )}
        </FormGrid>
      ),
    },
    {
      id: "guests",
      label: "Konaklayanlar",
      validate: () =>
        check(
          Object.fromEntries(
            persons.flatMap((person, at) =>
              identityIssues(person).map(({ field, message }) => [
                `guests.${String(at)}.${field}`,
                message,
              ])
            )
          )
        ),
      render: () => (
        <>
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
        </>
      ),
    },
    {
      id: "summary",
      label: "Özet",
      render: () => (
        <>
          {persons.length < people && (
            <Alert tone="warning">
              {`Rezervasyon ${String(people)} kişilik, ${String(persons.length)} kişi yazıldı. Sonradan gelen Konaklayanlar'dan eklenir.`}
            </Alert>
          )}
          <TotalsList
            testId="check-in-summary"
            items={[
              {
                term: "Oda",
                description:
                  options.find(({ value }) => value === room)?.label ?? "–",
              },
              {
                term: "Geceler",
                description: `${formatDay(chosen?.arrivalOn ?? row.arrival_on)} – ${formatDay(departureOn)}`,
              },
              {
                term: "Konaklayanlar",
                description: persons
                  .map(({ firstName, lastName }) => `${firstName} ${lastName}`)
                  .join(", "),
              },
            ]}
          />
        </>
      ),
    },
  ];
  return (
    <Wizard
      title={`Giriş yap · ${read.contactName}`}
      steps={steps}
      stepIndex={index}
      onStepChange={setIndex}
      finishLabel="Girişi tamamla"
      isDirty={draft !== first}
      onFinish={save}
      onCancel={() => navigation.navigate({ view: "booking", id: row.booking })}
      testId="check-in"
    />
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
      {load.data !== null && <CheckInForm read={load.data} />}
    </PatternState>
  );
};

export { CheckInPage };
