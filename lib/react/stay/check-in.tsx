import { formatDay } from "@handijitcom/app-kit";
import {
  PatternState,
  useNavigation,
  Wizard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { identityIssues, ROOM_STATES } from "@handijitcom/engine-accommodation";
import type {
  GuestIdentity,
  RoomState,
} from "@handijitcom/engine-accommodation";
import {
  Alert,
  FormGrid,
  FormGridItem,
  toast,
  TotalsList,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { BookingRoomRow } from "../booking/types";
import { ChoiceField, labelIn, refusedFields } from "../kit";
import type { Route } from "../routes";
import { guestInput, namesOf, newPerson, PersonFields } from "./person";
import type { Person } from "./person";

/** `stays.checkIn.read`. */
type CheckIn = {
  readonly bookingRoom: BookingRoomRow;
  readonly rooms: readonly { readonly id: string; readonly title: string }[];
  /** How each room stands, by its id; none where rooms are not kept here. */
  readonly states: Readonly<Record<string, RoomState>>;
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
  // The ready rooms first.
  const rooms = [...read.rooms].sort(
    (a, b) => Number(stateOf(a.id) !== "") - Number(stateOf(b.id) !== "")
  );
  const [first] = useState(() => ({
    room: row.room ?? rooms[0]?.id ?? null,
    persons: [
      newPerson(last ?? namesOf(guest?.name ?? read.contactName)),
    ] as readonly Person[],
  }));
  const [draft, setDraft] = useState(first);
  const [index, setIndex] = useState(0);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const { persons, room } = draft;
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
          : refused["room"] !== undefined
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
      validate: () => check(room === null ? { room: "Odayı seçin." } : {}),
      render: () => (
        <FormGrid>
          {guest?.isBlacklisted === true && (
            <FormGridItem span={12}>
              <Alert tone="danger" title="Kara listede">
                {`${guest.name} kara listede; sayfasındaki notuna bakın.`}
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
                  : `${row.type_name}, ${formatDay(row.departure_on)} gününe kadar boş olanlar.`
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
              { term: "Çıkış", description: formatDay(row.departure_on) },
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
