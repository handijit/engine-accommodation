import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  TableCard,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  DataTable,
  FormGrid,
  FormGridItem,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { act, DayField, TextField } from "../kit";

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

/** Hatırlatma ekle, or one already written: what is to be done, and on which day. */
const ReminderDialog = ({
  of,
  row,
  onClose,
  onSaved,
}: {
  readonly of: About;
  readonly row: Reminder | null;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [title, setTitle] = useState(row?.title ?? "");
  const [dueDate, setDueDate] = useState<string | null>(
    row?.dueDate ?? todayIso()
  );
  const save = useFormSave(["title", "dueDate"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={row === null ? "Hatırlatma ekle" : "Hatırlatmayı düzenle"}
      description="Günü gelince Bugün ekranında görünür."
      submitLabel={row === null ? "Ekle" : "Kaydet"}
      isSubmitting={save.isSaving}
      isDirty={
        title !== (row?.title ?? "") || dueDate !== (row?.dueDate ?? todayIso())
      }
      error={save.error}
      onSubmit={async () => {
        const values = { title, dueDate: dueDate ?? "" };
        const isDone = await save.run(() =>
          row === null
            ? call("messaging.task.add", { of, ...values })
            : call("messaging.task.change", {
                id: row.id,
                version: row.version,
                ...values,
              })
        );
        if (!isDone) return;
        toast.success(
          row === null ? "Hatırlatma eklendi." : "Hatırlatma kaydedildi."
        );
        onSaved();
      }}
      size="compact"
      testId="reminder-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <TextField
            label="Yapılacak iş"
            isRequired
            placeholder="Kapora dekontunu iste"
            value={title}
            onChange={setTitle}
            error={save.fieldError("title")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <DayField
            label="Günü"
            value={dueDate}
            onChange={setDueDate}
            error={save.fieldError("dueDate")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Hatırlatmalar: what is still to be done about a booking or a guest, the nearest day first. */
const RemindersCard = ({ of }: { readonly of: About }): ReactElement => {
  const { call } = useEngine();
  const [asked, setAsked] = useState<Reminder | "new" | null>(null);
  const load = useLoad(
    () => call<readonly Reminder[]>("messaging.task.list", { of }),
    [JSON.stringify(of)]
  );
  const today = todayIso();
  return (
    <>
      <TableCard
        title="Hatırlatmalar"
        testId="reminders"
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => setAsked("new")}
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
          emptyMessage="Bekleyen hatırlatma yok."
          columns={[
            {
              key: "title",
              label: "Yapılacak iş",
              isAlwaysVisible: true,
              render: (row) => row.title,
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
                  <WriteButton
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.XSMALL}
                    aria-label={`${row.title}: Düzenle`}
                    onClick={() => setAsked(row)}
                  >
                    Düzenle
                  </WriteButton>
                </span>
              ),
            },
          ]}
        />
      </TableCard>
      {asked !== null && (
        <ReminderDialog
          of={of}
          row={asked === "new" ? null : asked}
          onClose={() => setAsked(null)}
          onSaved={() => {
            setAsked(null);
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { finishReminder, RemindersCard };
