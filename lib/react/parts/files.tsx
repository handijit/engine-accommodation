import { todayIso } from "@handijitcom/app-kit";
import type { RecordTab } from "@handijitcom/app-kit/react";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import { ACCOMMODATION_RECORD_TYPES } from "@handijitcom/engine-accommodation";
import { Alert } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { useAttachments } from "../kit";

const named = (names: readonly string[]) =>
  names.map((value) => ({ value, label: value }));
const OTHER = "Diğer";

/**
 * The kinds of papers each record's files are named by. None is an identity card: a house writes
 * who sleeps in it down, and keeps no copy of the card (KVKK 2025/2120).
 */
const CATEGORIES: Readonly<Record<string, ReturnType<typeof named>>> = {
  "party.account": named(["Vergi levhası", "Sözleşme", "Yazışma", OTHER]),
  [ACCOMMODATION_RECORD_TYPES.booking]: named([
    "Dekont",
    "Voucher",
    "İmzalı kayıt formu",
    "Yazışma",
    OTHER,
  ]),
  [ACCOMMODATION_RECORD_TYPES.agencyContract]: named([
    "İmzalı kontrat",
    "Fiyat listesi",
    "Yazışma",
    OTHER,
  ]),
};

/** Belgeler: the files kept beside a guest, a booking or an agency's contract. */
const FilesTab = ({
  type,
  id,
}: {
  readonly type: string;
  readonly id: string;
}): ReactElement | null => {
  const files = useAttachments();
  return files === null ? null : (
    <>
      {type !== ACCOMMODATION_RECORD_TYPES.agencyContract && (
        <Alert tone="info">
          Misafirin kimlik fotokopisini ya da fotoğrafını eklemeyin; kimlik
          bilgisi girişte yazılır, kopyası saklanmaz.
        </Alert>
      )}
      <AttachmentPanel
        api={files}
        entity={{ type, id }}
        categories={CATEGORIES[type] ?? []}
        title="Belgeler"
        today={todayIso()}
        hasOpenButton
        // None of these papers is followed by its days: a paper is its file.
        canAddWithoutFile={false}
        // The record's next step is the page's main button.
        isAddPrimary={false}
      />
    </>
  );
};

/** The tab of a record's page; none in a program without files. */
const filesTab = (type: string, id: string): RecordTab => ({
  id: "files",
  label: "Belgeler",
  content: <FilesTab key={id} type={type} id={id} />,
});

export { filesTab };
