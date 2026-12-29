import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { OpenedTable, PICKED } from "../../lib/react/parts/record-table";

type Day = { readonly id: string; readonly day: string };

it("opens a row by the link in its first column, and a second press waits for the first", async () => {
  let shown = (): void => undefined;
  const open = vi.fn(
    () =>
      new Promise<void>((done) => {
        shown = done;
      })
  );
  render(
    <OpenedTable<Day>
      label="Kapanan günler"
      rows={[{ id: "a", day: "21.12.2026" }]}
      getRowKey={({ id }) => id}
      onRowActivate={open}
      columns={[
        { key: PICKED, label: "Seç", render: () => "–" },
        { key: "day", label: "Gün", render: ({ day }) => day },
      ]}
    />
  );
  const link = screen.getByRole("button", { name: "21.12.2026" });
  expect(document.querySelectorAll("[data-ui-record-link]")).toHaveLength(1);
  fireEvent.click(link);
  fireEvent.click(link);
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith({ id: "a", day: "21.12.2026" }, 0);
  await act(async () => {
    shown();
    await Promise.resolve();
  });
  fireEvent.click(link);
  expect(open).toHaveBeenCalledTimes(2);
});
