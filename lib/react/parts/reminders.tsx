import { formatDay, todayIso } from "@handijitcom/app-kit";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  LeaveQuestion,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  DataTable,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { dateCell, textCell, useDraftRows } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";

import { act, saveCell } from "../kit";

/** What a reminder is about. */
type About = { readonly booking: string } | { readonly guest: string };
type Reminder = {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly dueDate: string;
};
type Call = ReturnType<typeof useEngine>["call"];

/** Ticks a reminder off; the notice takes it back. */
const finishReminder = (
  call: Call,
  { id, version }: Pick<Reminder, "id" | "version">,
  onChanged: () => void
): Promise<void> =>
  act(async () => {
    const done = await call<Reminder>("messaging.task.complete", {
      id,
      version,
    });
    onChanged();
    toast.success("Hatırlatma kapatıldı.", {
      action: {
        label: "Geri al",
        onClick: () =>
          void act(async () => {
            await call("messaging.task.reopen", { id, version: done.version });
            onChanged();
          }),
      },
    });
  });

const NEW_REMINDER = { id: "", version: 0, title: "" };

/** Hatırlatmalar: what is still to be done about a booking or a guest, the nearest day first. */
const RemindersCard = ({ of }: { readonly of: About }): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(
    () => call<readonly Reminder[]>("messaging.task.list", { of }),
    [JSON.stringify(of)]
  );
  const today = todayIso();
  const change = (
    { id, version, title, dueDate }: Reminder,
    patch: Partial<Pick<Reminder, "dueDate" | "title">>
  ): Promise<string | null> =>
    saveCell(async () => {
      await call("messaging.task.change", {
        id,
        version,
        title,
        dueDate,
        ...patch,
      });
      load.reload();
    });
  const drafts = useDraftRows<Reminder>({
    blank: () => ({ ...NEW_REMINDER, dueDate: today }),
    missing: ({ title }) => (title === "" ? "Yapılacak işi yazın." : null),
    onSave: ({ title, dueDate }) =>
      saveCell(async () => {
        await call("messaging.task.add", { of, title, dueDate });
        load.reload();
      }),
  });
  return (
    <>
      <LeaveQuestion isDirty={drafts.hasUnsaved} />
      <TableCard
        title="Hatırlatmalar"
        testId="reminders"
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={drafts.add}
          >
            Hatırlatma ekle
          </WriteButton>
        }
      >
        <DataTable<Reminder>
          label="Hatırlatmalar"
          rows={load.data ?? []}
          getRowKey={(row) => row.id}
          isLoading={load.isLoading && load.data === null}
          error={load.error}
          draftRows={drafts}
          emptyMessage="Bekleyen hatırlatma yok."
          columns={[
            {
              key: "title",
              label: "Yapılacak iş",
              isAlwaysVisible: true,
              render: (row) => row.title,
              edit: textCell<Reminder>({
                maxLength: 200,
                placeholder: "Kapora dekontunu iste",
                value: (row) => row.title,
                onSave: (row, title) => change(row, { title }),
                set: (row, title) => ({ ...row, title }),
              }),
            },
            {
              key: "due",
              label: "Günü",
              isAlwaysVisible: true,
              render: (row) =>
                row.dueDate < today ? (
                  <StatusBadge tone="danger">
                    {formatDay(row.dueDate)}
                  </StatusBadge>
                ) : (
                  formatDay(row.dueDate)
                ),
              edit: dateCell<Reminder>({
                value: (row) => row.dueDate,
                onSave: (row, dueDate) =>
                  dueDate === null ? "Gününü yazın." : change(row, { dueDate }),
                set: (row, dueDate) => ({
                  ...row,
                  dueDate: dueDate ?? row.dueDate,
                }),
              }),
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              isAlwaysVisible: true,
              isPrintHidden: true,
              render: (row) => (
                <span className="accommodation-row-actions">
                  <WriteButton
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.XSMALL}
                    aria-label={`${row.title}: Yapıldı`}
                    onClick={() => void finishReminder(call, row, load.reload)}
                  >
                    Yapıldı
                  </WriteButton>
                </span>
              ),
            },
          ]}
        />
      </TableCard>
    </>
  );
};

export { finishReminder, RemindersCard };
