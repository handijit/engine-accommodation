import { FORM_FIELDS } from "@handijitcom/engine-accommodation";
import {
  DuplicateNotice,
  useNavigation,
  useShellNavigate,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
  useFormSave,
  useTakenBack,
} from "@handijitcom/app-kit/program-react";
import {
  formatPhone,
  FormGrid,
  FormGridItem,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { act, GuestField } from "../kit";
import type { Named } from "../kit";
import { knownGuest } from "../parts/known";
import type { Route } from "../routes";

type Duplicate = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly phone: string | null;
};

/** A guest's card as `party.account:get` answers it. */
type GuestCard = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly phone: string | null;
};

/** "Yeni misafir" inside a form: the card is opened and chosen without leaving it. */
const AddGuest = ({
  onAdded,
}: {
  readonly onAdded: (card: GuestCard) => void;
}): ReactElement => {
  const { lower } = useEngine();
  const [isOpen, setOpen] = useState(false);
  return (
    // The dialog stands in the form's tree: its own submit is not the form's.
    <span onSubmit={(event) => event.stopPropagation()}>
      <WriteButton
        type="button"
        variant={UIVariant.SECONDARY}
        size={UISize.SMALL}
        onClick={() => setOpen(true)}
      >
        {`Yeni ${lower("guest")}`}
      </WriteButton>
      {isOpen && (
        <ProgramRecordDialog
          record="guest"
          fields={FORM_FIELDS.guestNew}
          initial={{ kind: "guest" }}
          title={`Yeni ${lower("guest")}`}
          onClose={() => setOpen(false)}
          onSaved={(row) => {
            setOpen(false);
            onAdded(row as unknown as GuestCard);
          }}
        />
      )}
    </span>
  );
};

/** Yeni misafir: saved, and a card that looks the same is offered to be made one with it. */
const NewGuestDialog = ({
  kind,
  onClose,
}: {
  readonly kind: "guest" | "company" | "agency";
  readonly onClose: () => void;
}): ReactElement => {
  const { call, lower } = useEngine();
  const navigation = useNavigation<Route>();
  const openFromNotice = useShellNavigate<Route>();
  return (
    <ProgramRecordDialog
      renderField={knownGuest((id) => {
        onClose();
        navigation.navigate({ view: "guest", id });
      })}
      record="guest"
      fields={FORM_FIELDS.guestNew}
      initial={{ kind }}
      title={`Yeni ${lower("guest")}`}
      onClose={onClose}
      onSaved={(row) => {
        const id = String(row.id);
        onClose();
        navigation.navigate({ view: "guest", id });
        void call<readonly Duplicate[]>("party.duplicates.find", {
          name: String(row["name"]),
          ...(row["phone"] === null ? {} : { phone: String(row["phone"]) }),
          exclude: id,
        }).then(
          ([first]) => {
            if (first !== undefined)
              toast.warning(`Benzer bir kayıt var: ${first.name}`, {
                description: "Aynı kişiyse iki kaydı birleştirin.",
                action: {
                  label: "Kaydı aç",
                  onClick: () =>
                    openFromNotice({ view: "guest", id: first.id }),
                },
              });
          },
          // The card is saved; only the hint is missing.
          () => undefined
        );
      }}
    />
  );
};

/** A card merged into another, as `party.duplicates.merged` answers it. */
type Merged = { readonly id: string; readonly name: string };

/** The message of the last merge: its "Geri al" goes once the merge is taken back, wherever from. */
let offered: number | null = null;

/** Takes a merge back: the card that went is there again with what was its own. */
const useUnmerge = (): ((merged: Merged) => Promise<void>) => {
  const { call } = useEngine();
  const takenBack = useTakenBack();
  return async ({ id, name }) => {
    await call("party.duplicates.unmerge", { merge: id });
    if (offered !== null) toast.dismiss(offered);
    offered = null;
    toast.success(`Birleştirme geri alındı; ${name} yeniden açıldı.`);
    takenBack();
  };
};

/**
 * Aynı kişiyi birleştir: the other card's account, bookings and stays come to this one and it
 * goes away, until the merge is taken back.
 */
const MergeDialog = ({
  keep,
  phone,
  onClose,
  onMerged,
}: {
  readonly keep: Named;
  readonly phone: string | null;
  readonly onClose: () => void;
  readonly onMerged: () => void;
}): ReactElement => {
  const { call, lower } = useEngine();
  const navigation = useNavigation<Route>();
  const [other, setOther] = useState<Named | null>(null);
  const save = useFormSave(["merge"]);
  const unmerge = useUnmerge();
  const found = useLoad(
    () =>
      call<readonly Duplicate[]>("party.duplicates.find", {
        name: keep.name,
        ...(phone === null ? {} : { phone }),
        exclude: keep.id,
      }),
    [keep.id]
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${keep.name} ile birleştir`}
      description={`Seçilen kaydın borcu, rezervasyonları ve konaklamaları bu ${lower("guest")} kaydına geçer; o kayıt kalkar. Yanlış kaydı seçtiyseniz, bu kayda yeni bir işlem yazılana kadar “Birleştirmeyi geri al” ile dönersiniz.`}
      submitLabel="Birleştir"
      isSubmitting={save.isSaving}
      isSubmitDisabled={other === null}
      submitDisabledReason="Birleştirilecek kaydı seçin."
      error={save.error}
      onSubmit={async () => {
        if (other === null) return;
        let merged: Merged | null = null;
        const isDone = await save.run(async () => {
          const { version } = await call<{ version: number }>(
            "party.account:get",
            other.id
          );
          await call("party.duplicates.merge", {
            keep: keep.id,
            merge: other.id,
            version,
          });
          merged = await call<Merged | null>("party.duplicates.merged", {
            guest: keep.id,
          });
        });
        if (!isDone) return;
        const gone = merged as Merged | null;
        offered = toast.success(
          "İki kayıt birleştirildi.",
          gone === null
            ? undefined
            : {
                action: {
                  label: "Geri al",
                  onClick: () => void act(() => unmerge(gone)),
                },
              }
        );
        onMerged();
      }}
      size="standard"
      testId="merge-dialog"
      reads={[found]}
    >
      <FormGrid>
        <FormGridItem span={12}>
          <DuplicateNotice
            title="Aynı kişi olabilecek kayıtlar"
            candidates={(found.data ?? []).map((row) => ({
              id: row.id,
              label: row.name,
              ...(row.phone === null ? {} : { detail: formatPhone(row.phone) }),
            }))}
            onOpen={(id) => {
              // The card stays in its tab: come back to, it does not have the window over it.
              onClose();
              navigation.navigate({ view: "guest", id });
            }}
            onUse={(id) => {
              const row = found.data?.find((each) => each.id === id);
              if (row !== undefined) setOther({ id, name: row.name });
            }}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <GuestField
            label="Birleştirilecek kayıt"
            value={other}
            onChange={setOther}
            exclude={keep.id}
            error={save.fieldError("merge")}
            isRequired
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { GuestCard, Merged };
export { AddGuest, MergeDialog, NewGuestDialog, useUnmerge };
