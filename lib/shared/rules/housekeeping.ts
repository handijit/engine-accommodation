import type { Tone } from "../types";

/** How a room stands for the next guest; one nobody wrote on is clean. */
const ROOM_STATES = Object.freeze([
  { value: "dirty", label: "Kirli" },
  { value: "inspect", label: "Kontrol bekliyor" },
  { value: "clean", label: "Temiz" },
  { value: "out_of_order", label: "Arızalı" },
] as const);
type RoomState = (typeof ROOM_STATES)[number]["value"];

const ROOM_STATE_TONES: Readonly<Record<RoomState, Tone>> = Object.freeze({
  dirty: "warning",
  inspect: "info",
  clean: "success",
  out_of_order: "danger",
});

/** What is done in a room, a day. */
const ROOM_TASKS = Object.freeze([
  { value: "departure", label: "Çıkış temizliği" },
  { value: "stayover", label: "Günlük temizlik" },
  { value: "inspect", label: "Kontrol" },
  { value: "fault", label: "Arıza" },
] as const);
type RoomTask = (typeof ROOM_TASKS)[number]["value"];

/** Whether a house has its rooms kept by staff of its own (engine document section 1.1). */
const isHousekept = (businessType: string): boolean =>
  businessType !== "guesthouse";

/** A room on the morning the day is planned. */
type MorningRoom = {
  readonly state: RoomState;
  /** The guest who slept in it, by the day they leave; null: nobody did. */
  readonly slept: { readonly departureOn: string } | null;
};

/** What a room needs that day; null when nothing. */
const taskOf = (
  { state, slept }: MorningRoom,
  today: string
): RoomTask | null => {
  if (state === "out_of_order") return null;
  if (slept !== null)
    return slept.departureOn <= today ? "departure" : "stayover";
  return state === "dirty"
    ? "departure"
    : state === "inspect"
      ? "inspect"
      : null;
};

/**
 * Shares the tasks among the staff: everybody ends with as many as the others, one more at most
 * where they do not divide, counting what each already has. The tasks come in the order of the
 * rooms and go out in runs, so that one person's rooms stand side by side.
 */
const shareTasks = (
  tasks: readonly string[],
  staff: readonly { readonly id: string; readonly has: number }[]
): ReadonlyMap<string, string> => {
  const counts = staff.map(({ has }) => has);
  // Who is asked for the next one is always the first with the least.
  for (let index = 0; index < tasks.length; index += 1) {
    const least = counts.indexOf(Math.min(...counts));
    counts[least] = (counts[least] as number) + 1;
  }
  const order = staff.flatMap(({ id, has }, index) =>
    Array.from({ length: (counts[index] as number) - has }, () => id)
  );
  return new Map(tasks.map((task, index) => [task, order[index] as string]));
};

export type { MorningRoom, RoomState, RoomTask };
export {
  isHousekept,
  ROOM_STATE_TONES,
  ROOM_STATES,
  ROOM_TASKS,
  shareTasks,
  taskOf,
};
