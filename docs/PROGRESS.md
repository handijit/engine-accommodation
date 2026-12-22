# Progress

Slices 1 to 8 are written; the engine document (`program-docs/engines/engine-accommodation-doc.md`)
is the plan.

- Written: core, party (guest cards; a returning guest is known by their T.C. number), rooms and
  blocks, seasons and the price list, bookings, stays and the guest register, the calendar, today,
  imports, sample, tours; accounts (nights, extras, lodging tax, discount, move, split, who pays),
  kapora and payments, refunds, invoices, the income and expense book, the day's end, a fee on a
  late cancellation, eight reports, the confirmation, the registration card and the statement; staff,
  housekeeping (the board, the morning's plan, handing out, faults that close a room), lost items,
  the breakfast, guest and cleaning lists; the night a late guest enters for, the day of a service,
  closing the day with its report, the closed days; the agencies' contracts (their prices, shares of
  children, early booking, allotment and its release, commission), bookings sold by them, the
  contract's summary and the agencies' report; the sales channels, their lists taken from a file and
  the nights to close on them; the files kept beside a guest, a booking and a contract;
  the reminders written on a booking or a guest's card.
- Tests: units, scenarios and random worlds; `volume.test.ts` holds 200 rooms, 100,000 bookings and
  2,000,000 account lines (`VOLUME=1 npx vitest run volume`); `host/tests/money.e2e.ts` drives the
  money of a day, `host/tests/rooms.e2e.ts` the rooms' day, `host/tests/agency.e2e.ts` a contract,
  `host/tests/channels.e2e.ts` a site's list, `host/tests/files.e2e.ts` a booking's papers,
  `host/tests/reminders.e2e.ts` a reminder, `host/tests/imports.e2e.ts` a file of every kind brought
  in and taken back on its open screen, and `host/tests/night.e2e.ts` the night
  in the built host within the presses the document gives.
- Open: the volume run on a quiet machine; the host's QA gates (`npm run test:host`).
- Later: an ICS file read in (waits for app-kit's text reader).
