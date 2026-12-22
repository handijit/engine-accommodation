# Progress

Slice 1 is written; the engine document (`program-docs/engines/engine-accommodation-doc.md`) is the plan.

- Written: core, party (guest cards; a returning guest is known by their T.C. number), rooms and
  blocks, seasons and the price list, bookings (create, assign, change of dates or room, options,
  cancel, no-show), stays and the guest register, the calendar, today, four reports, imports,
  sample, tours.
- Tests: units, scenarios and random worlds; `volume.test.ts` holds 200 rooms and 100,000 bookings
  (`VOLUME=1 npx vitest run volume`).
- Open: the volume run on a quiet machine; the host's Electron suite (`npm run test:host`), whose
  routes and tasks are not run yet.
- Slice 2: folio, collections, invoices, lodging tax, `deposit_required`, account statement.
- Later: agency, housekeeping, night audit, channels, staff, attachments, printed documents.
