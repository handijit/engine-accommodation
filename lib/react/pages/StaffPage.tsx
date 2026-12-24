import { useNavigation } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
} from "@handijitcom/app-kit/program-react";
import { FORM_FIELDS } from "@handijitcom/engine-accommodation";
import { formatPhone } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { dayText } from "../kit";
import { listTab, TabbedList } from "../parts/list";
import type { Route, StaffTab } from "../routes";

type StaffRow = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly title: string | null;
  readonly phone: string | null;
  readonly hired_on: string | null;
  readonly left_on: string | null;
  readonly active: boolean;
};

const COLUMNS: readonly DataTableColumn<StaffRow>[] = [
  {
    key: "name",
    label: "Ad soyad",
    isAlwaysVisible: true,
    render: (row) => row.name,
  },
  { key: "title", label: "Görev", render: (row) => row.title ?? "–" },
  {
    key: "phone",
    label: "Telefon",
    render: (row) => (row.phone === null ? "–" : formatPhone(row.phone)),
  },
  {
    key: "hired_on",
    label: "İşe giriş",
    render: (row) => dayText(row.hired_on) ?? "–",
  },
];

/** Personel: who keeps the rooms and who stands at the desk. */
const StaffPage = ({
  tab = "active",
}: {
  readonly tab?: StaffTab;
}): ReactElement => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  /** The card in the dialog; `new` is one to be written. */
  const [open, setOpen] = useState<StaffRow | "new" | null>(null);
  const [round, setRound] = useState(0);
  const add = { label: "Yeni personel", onClick: () => setOpen("new") };
  const list = {
    channel: "staff.employee",
    noun: "personel",
    placeholder: "Ad, görev ya da telefon",
    onOpen: setOpen,
  };
  return (
    <>
      <TabbedList
        title={term("personnel.plural")}
        tab={tab}
        round={round}
        onTab={(id) =>
          navigation.replace({ view: "staff", tab: id as StaffTab })
        }
        primaryAction={add}
        tabs={[
          listTab<StaffRow>({
            ...list,
            id: "active",
            label: "Çalışanlar",
            filters: { active: true },
            columns: COLUMNS,
            empty: {
              title: "Henüz personel yok.",
              description:
                "Kat görevlilerini ekleyin; günün temizliği onlara dağıtılır.",
              action: add,
            },
          }),
          listTab<StaffRow>({
            ...list,
            id: "left",
            label: "Ayrılanlar",
            filters: { active: false },
            columns: [
              ...COLUMNS,
              {
                key: "left",
                label: "Ayrılış",
                render: (row) => dayText(row.left_on) ?? "–",
              },
            ],
            empty: {
              title: "Ayrılan personel yok.",
              description:
                "“Çalışıyor” işareti kaldırılan personel burada durur.",
            },
          }),
        ]}
        testId="staff"
      />
      {open !== null && (
        <ProgramRecordDialog
          record="employee"
          row={open === "new" ? null : open}
          fields={
            open === "new" ? FORM_FIELDS.employeeNew : FORM_FIELDS.employee
          }
          title={open === "new" ? "Yeni personel" : `Personel · ${open.name}`}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            setRound((value) => value + 1);
          }}
        />
      )}
    </>
  );
};

export { StaffPage };
