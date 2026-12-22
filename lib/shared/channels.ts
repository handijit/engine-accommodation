import {
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  engineChannels,
} from "@handijitcom/engine-kit";
import type { ChannelAccess } from "@handijitcom/engine-kit";

import { RECORDS, SERVICE_RECORDS } from "./records";

/** The outputs main asks the data process for, never a page. */
const ACCOMMODATION_OUTPUT_CHANNELS = Object.freeze([
  "outputs.render",
  "outputs.merge",
  "outputs.excel",
] as const);

/** The hand-written operations (engine document section 5.2), each with its access. */
const ACCOMMODATION_OPERATIONS: Readonly<Record<string, ChannelAccess>> =
  Object.freeze({
    "core.businessType.apply": "write",
    "party.duplicates.find": "read",
    "party.duplicates.merge": "write",
    "party.account.state": "read",
    "party.account.statement": "read",
    "party.account.debtors": "read",
    "rooms.calendar": "read",
    "rooms.availability": "read",
    "rooms.free": "read",
    "pricing.tariff.read": "read",
    "pricing.tariff.save": "write",
    "pricing.tariff.publish": "write",
    "pricing.tariff.discard": "write",
    "pricing.tariff.raisePreview": "read",
    "pricing.tariff.bulkRaise": "write",
    "pricing.quote": "read",
    "pricing.setup": "write",
    "agency.contract.detail": "read",
    "agency.contract.terms": "write",
    "agency.contract.activate": "write",
    "agency.contract.end": "write",
    "agency.allotment.setRange": "write",
    "agency.allotment.usage": "read",
    "bookings.create": "write",
    "bookings.detail": "read",
    "bookings.confirm": "write",
    "bookings.roomAdd": "write",
    "bookings.assignRoom": "write",
    "bookings.autoAssign.preview": "read",
    "bookings.autoAssign": "write",
    "bookings.changeRoom.preview": "read",
    "bookings.changeRoom": "write",
    "bookings.cancelRoom": "write",
    "bookings.cancel": "write",
    "bookings.noShow": "write",
    "bookings.cancel.preview": "read",
    "bookings.cancelWithFee": "write",
    "folio.detail": "read",
    "folio.ofBooking": "read",
    "folio.open": "write",
    "folio.post": "write",
    "folio.discount": "write",
    "folio.correct": "write",
    "folio.transfer": "write",
    "folio.split": "write",
    "folio.route": "write",
    "folio.close": "write",
    "folio.reopen": "write",
    "folio.postNights": "write",
    "folio.search": "read",
    "billing.collect": "write",
    "billing.refund": "write",
    "billing.pay": "write",
    "billing.payment.detail": "read",
    "billing.collect.reverse": "write",
    "billing.book.categories": "read",
    "billing.book.add": "write",
    "billing.book.read": "read",
    "billing.invoice.draft": "write",
    "billing.invoice.return": "write",
    "billing.invoice.issue": "write",
    "billing.invoice.detail": "read",
    "treasury.session.read": "write",
    "treasury.session.close": "write",
    "treasury.session.list": "read",
    "stays.checkIn.read": "read",
    "stays.checkIn": "write",
    "stays.addGuest": "write",
    "stays.moveRoom": "write",
    "stays.checkOut.preview": "read",
    "stays.checkOut": "write",
    "stays.checkOut.reverse": "write",
    "stays.notice.markManual": "write",
    "folio.serviceDays": "read",
    "stays.breakfast": "read",
    "housekeeping.board": "read",
    "housekeeping.setStatus": "write",
    "housekeeping.plan": "write",
    "housekeeping.distribute": "write",
    "housekeeping.assign": "write",
    "housekeeping.fault": "write",
    "housekeeping.lostItem.close": "write",
    "nightaudit.read": "read",
    "nightaudit.close": "write",
    "nightaudit.list": "read",
    "channels.import.preview": "read",
    "channels.import.commit": "write",
    "channels.closeList": "read",
    "channels.ics.export": "read",
    "messaging.task.list": "read",
    "messaging.task.add": "write",
    "messaging.task.change": "write",
    "messaging.task.complete": "write",
    "messaging.task.reopen": "write",
    "dashboard.today": "read",
    "dashboard.report.list": "read",
    "dashboard.report.get": "read",
    "dashboard.report.page": "read",
  });

/** The one channel of the attachments' page service: main answers it, the files are there. */
const ATTACHMENTS_CHANNEL = "attachments:call";

/** The data channel main's attachment service keeps its records over, never a page. */
const ATTACHMENT_RECORDS_CHANNEL = "attachment-records";

/** The engine's channels: the records', the shared operations and its own. */
const ACCOMMODATION_CHANNELS = engineChannels({
  records: [...RECORDS, ...SERVICE_RECORDS],
  operations: { ...ENGINE_KIT_OPERATIONS, ...ACCOMMODATION_OPERATIONS },
  internal: [
    ...ENGINE_KIT_INTERNAL_CHANNELS,
    ...ACCOMMODATION_OUTPUT_CHANNELS,
    ATTACHMENT_RECORDS_CHANNEL,
  ],
});

export {
  ACCOMMODATION_CHANNELS,
  ACCOMMODATION_OPERATIONS,
  ACCOMMODATION_OUTPUT_CHANNELS,
  ATTACHMENT_RECORDS_CHANNEL,
  ATTACHMENTS_CHANNEL,
};
