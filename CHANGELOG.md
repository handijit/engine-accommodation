# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/). Nothing is published before 1.0.0.

## [Unreleased]

## [1.1.0] - 2027-01-02

### Added

- `bookings.reopen`: a cancelled booking, one nobody came for, or one of its rooms comes back until its departure
  day. The fee goes off the account today; money given back stays given back; a room sold since is left to be assigned.
- `stays.checkIn.reverse`: a check-in of today is taken back with its police notices, its nights and the days it
  changed; extras and money stay.
- `stays.moveRoom.read` lists the rooms a guest can move to.
- A check-out takes up to three payments for an account, and what is left can be written as the guest's debt; so can
  closing an account.
- An issued return is cancelled as an invoice is, and an entry of the book takes a day behind.
- `party.charge`, `party.charge.change` and `party.charge.reverse`: a debt written by hand on a card's account, with no
  sale, no money and no booking of its own. One put right below what was collected of it asks first (`collected`); that
  money stays the guest's. A change and a removal answer what the debt was, to be written again.
- The report "Kesilen faturalar": base, VAT by rate, lodging tax and total of each invoice issued, a cancelled one at
  nothing and a return less than nothing, added up below.
- The bookings' list says each one's amount, what is paid and what is left, all its accounts and the nights to come
  counted; the arrivals and the guests inside say what is left. A guest's row has the last room and how often they
  stayed. A booking's and an account's page have the three amounts under the name.

### Changed

- A record's summary leaves out what was never written instead of a row of "–"; the facts are app-kit's own list.
- The first column of every row that opens a record, a window or a paper is a link; it is changed on the page it opens,
  not in the cell. A guest's bookings begin with their day. The till's list no longer repeats the cash and bank figures
  of the bar.
- The facts of a booking, a guest, an account, a contract and a payment stand close together and are read at once.
- "Konaklayanlar" shows what is left and the buttons of a row whole in a small window.
- The board of "Kat hizmetleri" reads the tasks of each room alone, not every open one for each room.
- Every screen stays open in its own tab, as it was left: its search, its filters and what is typed. Under every screen
  stands a bar of figures (rooms taken, today's arrivals and departures, what is owed, the till and the bank), each opening the list it is of.
- F2 asks for a free room every time it is pressed, also over the calendar.
- A price list has a line for a room type or a season added in another tab, beside what is typed in it.
- A deleted guest's, booking's or contract's tab goes back to its list; a saved window closes before a page opens.
- "Bugün" gives the money of a row in a column of its own.
- A button of a notice ("Geri al", "Kaydı aç") opens its page also when the tab it came from is closed.
- Needs app-kit 8.40.0, ui 4.36.3, domain-commercial-document 2.32 and React 19.2.
- Rezervasyonlar opens with its first tab, Kesin; a price list's first board is the one whose prices are shown.
- The confirmation of a guest who pays and the statement of a stay say where to pay: the IBANs written in the company's
  settings. A saved PDF is named after the guest, the paper and its number or day.
- An invoice writes a stay's nights from the day in to the day out, as the confirmation does. A confirmation without a
  deposit says none, and the registration card and the privacy notice send nobody to an address that is not written.
- Giving up a booking that was paid for asks whether the money was given back or stays on the account; given back, it
  leaves today from the till or the bank it came into. No reason has to be written for a cancellation, a discount, a
  correction, a price typed by hand, a move or money taken back.
- The day a company pays in may be left empty; such a debt is never late.
- A payment on a guest's closed account is taken back without opening it: it becomes their debt again.
- A till 1.000 TL or more away from what it should hold is asked about before it is closed.
- "Segment" is asked by no form and written on no page: "Nereden geldi" says it. What was written stays in the file.
- The lists have their columns in the order they are asked for: who, which room, when, how much, what is left.
- An invoice ends with what was paid for it and what is left. The guest's other debts are on the statement alone.
- "Pansiyon tipi" and the room given are under "Diğer bilgiler" of a new booking.
- More than what is owed is asked about instead of refused, at an account, a card's page and a payment we make; so is
  money that leaves a till or a bank holding less. The same button pressed again is the yes. An account that closes
  still closes with nothing over.
- An invoice given back says "İade edildi" in the list and asks for nothing more; one given back in part asks for the
  rest alone. VAT is written once, in the totals under an invoice.
- Requires @handijitcom/app-kit ^8.40.0, @handijitcom/electron ^2.10.0, @handijitcom/report ^1.10.0, @handijitcom/ui ^4.36.3.
- Requires @handijitcom/domain-treasury ^3.21.2, @handijitcom/domain-commercial-document ^2.32.0,
  @handijitcom/domain-party ^1.28.2 and @handijitcom/domain-employee ^1.11.0.

### Fixed

- A long name or description takes a second line in the till's payments, and a guest's account: the amounts beside it
  no longer leave the window at 1280 pixels.
- A date typed while a suggested one arrives keeps its digits (ui 4.36.3).
- A stay keeps its nights while its arrival is typed: 31.10.2026 typed over 02.02.2027 made five nights of two.
- The last step of the tour "Giriş yapın" shows its button: it opened the first booking of "Tümü", which may be one given up.
- A window no longer waits over its screen after another page was opened from it: the guest of a payment, the card that may
  be the same person, the account of a guest who paid too much. A return asked for once is prepared once.
- "Geri al" of a debt written by hand is of its last change only: the notice before it closes, and a debt changed since
  is left as it is, said so. One deleted opens from none of its rows and comes back under its own id.
- The Excel file of a guest's account statement is named after the guest, as its PDF is.
- A room is not given to a guest while another has not left it, at the check-in or by a move: the refusal says who is
  in. The same person let into a second room is warned of.
- An extra put on an account without typing its price was charged a hundred times its card's price.
- The price of a booking is typed over: clearing the box no longer brings the list's price back while typing.
- A guest who left early is shown with the nights they stayed, their total and the day they left.
- An account says what the guest owes on their other accounts as it is today, not as it was at the time.
- What is wrong is said under its field while it is typed: the days, more than 20 adults or 10 children, and a number
  of people no room takes.
- The extras of the sample data had a hundredth of their price.
- A return of an invoice given back whole names the return there is.

## [1.0.6] - 2026-12-28

Needs `@handijitcom/domain-party` 1.25.3 and `@handijitcom/domain-commercial-document` 2.28.0.

### Fixed

- A guest or a firm given another name is called by it in the bookings still to come or in the house, in the open
  accounts and on an invoice's draft at once: "Bugün", the calendar, the check-in, the housekeeping board, the
  breakfast list, "Gün sonu" and the upcoming bookings said the old one. So is the phone and the e-mail of a booking,
  and the address and the tax details of a draft. A guest who left, a cancelled booking, a closed account and an issued
  invoice keep what they said; so does what was typed by hand. One undo takes all of it back.
- Money taken after a new name, its receipt and the statement are written to the new name.
- After two cards are made one, the living bookings, open accounts and drafts of the card that went say what the card
  that stays says; a draft could be issued to a card that was no more. Taking the merge back gives each their own,
  and the search finds them by it.
- A stay or an account taken up again, and the identity proposed at the next check-in, have the card's present name.
- A file whose cards were changed or made one before is put right once, by migration step 3: the living bookings, open
  accounts and drafts, only where the journal proves that what is written was the card's own when it was written.
- Why a line has no VAT is the user's to say: the engine wrote GİB's code 351 on every service sold without VAT. It is
  asked once before the invoice is issued ("Faturayı kes") and line by line under "Diğer işlemler"
  (`billing.invoice.exemption`). A reason chosen stays while the line has no VAT and goes when it has.
- Migration step 3 also takes the code nobody chose off the sales invoices still a draft; an issued, a cancelled and a
  return invoice stay as they are, and a return has the reason of the invoice it gives back.
- A whole amount is written with its kuruş ("7.104,00 TL") in the sentences of "Bugün", in what a refusal says, on a
  contract's price paper and on a day end's report, as everywhere else. A report already printed stays as it is.

## [1.0.5] - 2026-12-27

### Fixed

- Nothing is saved from what is still on its way: every dialog and page waits for what it is drawn from and says
  "Bilgiler okunuyor."; what could not be read is said there with "Yeniden dene" (app-kit 8.27).
- "Yeni rezervasyon": another guest chosen brings their own name, phone and e-mail; the last guest's stayed. What was
  typed by hand stays.
- A room chosen before the days changed is said to be taken then ("Seçilen oda bu tarihlerde boş değil"); it was
  kept without a word and refused only when saved.
- "Başka hesaba taşı" writes to no account that is no longer in the list; another search kept the last one.
- A reservation dropped on the calendar where it cannot stand says why.

### Changed

- Needs app-kit 8.27, config 1.10, domain-treasury 3.18.3 and domain-employee 1.8.1 (its migration step 5).

## [1.0.4] - 2026-12-27

### Fixed

- A phone or a booking number typed in a search is found at once among a hundred thousand bookings.
- A button that does its work by the press alone says it is at work until the answer and takes no second press:
  "Kesinleştir", "Fatura hazırla", "Faturayı kes", "Kontratı yürürlüğe koy", "Bugünü dağıt", "Yapıldı", every
  "Yazdır" and "Dosya seç". On a slow computer nothing said that the press was taken. An action chosen in a menu
  and a paper opened from its row say it as well: "Temizlik listesini yazdır", "Yazdır" and "Excel" of a guest's
  statement, "Kapanan günler" and "Geçmiş gün sonları".
- "Gün sonu" of a house that never counted its till opens at once: the cards' sum comes from what their accounts
  hold, and not from every payment there ever was.
- "Sezon özeti" of every day there is adds each day up by itself, more than three times as fast; "Doluluk" asks only
  the rooms that were ever off sale about their days.
- "Faturalar" answers at once by every filter and order among tens of thousands.
- "Gelir" by its channel and by who pays adds each account up once and reads the bookings only where the channel is
  asked about.
- Everything that waits on Bugün can be seen: past the tenth line "Daha fazla göster" brings the rest. The list
  was cut at ten and the button never came. When more waits than is read, the heading says how much.
- A debt late in part is one badge in "Hesap durumu", its late part in red beside it.
- The statement on the screen starts with what was owed before its first day, "Önceki dönemden devreden", as the
  printed one does; the first movement's balance had no beginning.
- A day that is over keeps its figures whatever is done later:
  - A line of an account taken back, put right or moved to another account is written on the day it is done, also
    when the house does not close its days. It was written on the line's own day and changed that day's income.
  - "İptal ve gelmedi" shows what was kept on the day of the cancellation; a fee taken back later no longer empties
    it, and a cancelled booking deleted later stays on its day.
  - Doluluk counts a deleted room until the day it was deleted. A "satış dışı" record that has begun ends today
    when it is deleted, keeps its room, and one whose nights are over is not deleted.
  - The rooms kept for an agency on the nights behind do not change, and "Acenta satışları" shows a contract
    deleted since by its name.

### Changed

- Gün sonu is one screen (domain-treasury 3.18): the count, the difference as it is typed, a reason only where
  something differs, one button.
- "Ülkeye göre misafir" counts the nights slept in the period by everyone who was in the house, and a guest on the
  day they came. It counted the whole stay of who came in the period, so a month went on growing after it was
  over; now the months add up. Its columns are "Giriş yapan" and "Dönemde kalınan gece".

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
