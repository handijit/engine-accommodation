import type { Task, TaskId } from "@handijitcom/domain-reminder";
import {
  accommodationError,
  ACCOMMODATION_RECORD_TYPES,
  BOOKING,
  GUEST,
} from "@handijitcom/engine-accommodation";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { day, id, version } from "../input";
import type { AccommodationWorld } from "../world";

/** Whom or what a reminder is about: a booking, or a guest's card. */
const about = z.union([
  z.strictObject({ booking: id }),
  z.strictObject({ guest: id }),
]);
type About = z.infer<typeof about>;

const targetOf = (of: About): { type: string; id: string } =>
  "booking" in of
    ? { type: ACCOMMODATION_RECORD_TYPES.booking, id: of.booking }
    : { type: "party.account", id: of.guest };

/** The most reminders of one record its page draws. */
const MOST = 100;

/** `messaging`: what the desk is to do about a booking or a guest, on its day (section 7.6). */
const messagingModule = ({
  operations,
  record,
  services: { tasks },
}: AccommodationWorld): OperationTable => {
  const shown = ({ dueDate, id: reminder, title, version: seen }: Task) => ({
    id: reminder,
    version: seen,
    title,
    dueDate,
  });
  return operationTable(operations, "messaging", {
    "messaging.task.list": operation({
      input: z.object({ of: about }),
      run: ({ of }) =>
        tasks.listTasks({ target: targetOf(of), limit: MOST }).items.map(shown),
    }),
    "messaging.task.add": operation({
      input: z.object({
        of: about,
        title: z.string().trim().min(1, "Yapılacak işi yazın.").max(200),
        dueDate: day,
      }),
      write: true,
      run: ({ of, title, dueDate }) => {
        const target = targetOf(of);
        if (
          record("booking" in of ? BOOKING.id : GUEST.id).get(target.id) ===
          null
        )
          throw accommodationError("NOT_FOUND", "Kayıt bulunamadı.");
        return shown(tasks.addTask({ title, dueDate, target }));
      },
    }),
    "messaging.task.change": operation({
      input: z.object({
        id,
        version,
        title: z.string().trim().min(1, "Yapılacak işi yazın.").max(200),
        dueDate: day,
      }),
      write: true,
      run: ({ id: reminder, version: seen, ...patch }) =>
        shown(tasks.updateTask(reminder as TaskId, seen, patch)),
    }),
    "messaging.task.complete": operation({
      input: z.object({ id, version }),
      write: true,
      run: ({ id: reminder, version: seen }) =>
        shown(tasks.completeTask(reminder as TaskId, seen)),
    }),
    "messaging.task.reopen": operation({
      input: z.object({ id, version }),
      write: true,
      run: ({ id: reminder, version: seen }) =>
        shown(tasks.reopenTask(reminder as TaskId, seen)),
    }),
  });
};

export { messagingModule };
