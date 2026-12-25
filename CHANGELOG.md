# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/). Nothing is published before 1.0.0.

## [Unreleased]

## [1.0.3] - 2026-12-25

### Fixed

- A guest's account owes for each night on its own day. The whole debt was written on the first night's, so
  the statement of a past day changed with every night after it. A line taken back, discounted or moved to
  another account is now written on the day it is done; the debt keeps the age of its first day.

## [1.0.2] - 2026-12-25

### Fixed

- Tahsilat ve kasa, Sezon özeti and the income and expense book take the money of a counted day that is
  given back later off the day it went back, whether it was collected, spent or earned. An expense taken
  back is a smaller expense of that day; it was counted as money that came in, or not at all.

## [1.0.1] - 2026-12-25

### Fixed

- Doluluk of a past period stays as it was when the house changes. A room taken off sale took its nights and
  their price out of the days behind when it was the last of its type on sale, and a room added counted
  among the rooms of the days before it. A room is now counted from the day it was written, but for the
  days it was off sale (`accommodation_room.off_sale_json`, the schema's second step), and a night sold
  always. A room that 1.0.0 had off sale did not say since when: it takes the day its record was last
  changed.
- Tahsilat ve kasa, Sezon özeti and the income and expense book leave money taken back later on the day it
  came and take it off the day it went back: a closed day's figures no longer change. What is taken
  back on its own day counts as none, as before.

## [1.0.0] - 2026-12-25

### Added

- A read-only program opens no form: Ctrl+N, a help link or a notice says why, and the open screen stays.
- Acenta satışları and the allotment count of a guest who left early only the nights written on the account.
- What the agencies keep is read by its nights at every sale: a channel's long list is no longer slow after the
  calendar was turned back.
- A merge of two guests or agencies is taken back (`party.duplicates.merged`, `party.duplicates.unmerge`):
  each has its own bookings, stays, contracts, papers and account again, until something new is written for
  the one that stayed.
- A new booking is written with its deposit (`bookings.createWithDeposit`): both, or neither.
- A new booking, the check-in and the close of a day are one page each (`NewRecordPage`); the till not
  counted yet is counted on the page that closes the day, and `nightaudit.close` takes its `counts`:
  both are closed, or neither.
- An issued sales invoice is cancelled on its own (`billing.invoice.cancel`): the account, its debt and
  its payments stay, and it is invoiced again; a draft's recipient changes
  (`billing.invoice.recipient`).
- `vatRate` of `defineAccommodationProgram`: the company's rate until Ayarlar > Firma has one. A service
  without a rate of its own takes it; the night's rate is the law's and is not asked.
- `qa-screens.json`: what the engine's window tested in full, for its programs to leave out
  (`keepScreenList`); the window also types in every field.
- The engine's frame: its entries, the settings table, the shared operations (settings, first
  start, search, transfer, sample, reports, outputs), the program shell and the host.
- The cards and accounts of domain-party; a merge of two cards moves every row that names the one
  that goes, and a test proves it over the file's own tables (`auditPartyMerge`).
- Locked rows (`write-lock.ts`): a closed day or an approved period stays as it is, whoever writes, the
  undo among them; a sector adds its own (`sector.locks`).
- Requires @handijitcom/engine-kit ^2.28.0, @handijitcom/app-kit ^8.21.1, @handijitcom/domain-attachment
  ^2.0.0 and @handijitcom/domain-product ^4.0.0.

### Fixed

- A guest's box at the check-in keeps the card's padding: its fields stood closer to the frame than a card's do.
