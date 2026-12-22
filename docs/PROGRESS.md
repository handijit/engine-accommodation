# Progress

Slices 1 and 2 are written; the engine document (`program-docs/engines/engine-accommodation-doc.md`)
is the plan.

- Written: core, party (guest cards; a returning guest is known by their T.C. number), rooms and
  blocks, seasons and the price list, bookings, stays and the guest register, the calendar, today,
  imports, sample, tours; accounts (nights, extras, lodging tax, discount, move, split, who pays),
  kapora and payments, refunds, invoices, the income and expense book, the day's end, a fee on a
  late cancellation, eight reports, the confirmation, the registration card and the statement.
- Tests: units, scenarios and random worlds; `volume.test.ts` holds 200 rooms, 100,000 bookings and
  2,000,000 account lines (`VOLUME=1 npx vitest run volume`); `host/tests/money.e2e.ts` drives the
  money of a day in the built host within the presses the document gives.
- Open: the volume run on a quiet machine; the host's QA gates (`npm run test:host`); the invoice's
  page does not show the lodging tax among its totals (domain-commercial-document).
- Later: breakfast and guest list prints, housekeeping, night audit, agency contracts, channels,
  staff, attachments.
