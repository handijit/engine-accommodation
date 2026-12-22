import { createTerms } from "@handijitcom/engine-kit";

/**
 * The engine's words by key: a record names itself with them (`terms`) and a sector may say one
 * its own way with all its forms (`plural`, `acc`).
 */
const ENGINE_TERMS = createTerms({
  guest: "Misafir",
  "guest.plural": "Misafirler",
  "guest.acc": "misafiri",
  roomType: "Oda tipi",
  "roomType.plural": "Oda tipleri",
  "roomType.acc": "oda tipini",
  room: "Oda",
  "room.plural": "Odalar",
  "room.acc": "odayı",
  block: "Satış dışı",
  "block.plural": "Satış dışı odalar",
  "block.acc": "satış dışı kaydını",
  extra: "Ek hizmet",
  "extra.plural": "Ek hizmetler",
  "extra.acc": "ek hizmeti",
  price: "Fiyat satırı",
  "price.plural": "Fiyat listesi",
  "price.acc": "fiyat satırını",
  booking: "Rezervasyon",
  "booking.plural": "Rezervasyonlar",
  "booking.acc": "rezervasyonu",
  bookingRoom: "Rezervasyonun odası",
  "bookingRoom.plural": "Rezervasyon odaları",
  "bookingRoom.acc": "rezervasyonun odasını",
  folio: "Hesap",
  "folio.plural": "Hesaplar",
  "folio.acc": "hesabı",
  payment: "Tahsilat",
  "payment.plural": "Tahsilat ve ödemeler",
  "payment.acc": "tahsilatı",
  invoice: "Fatura",
  "invoice.plural": "Faturalar",
  "invoice.acc": "faturayı",
  occupant: "Konaklayan",
  "occupant.plural": "Konaklayanlar",
  "occupant.acc": "konaklayanı",
  notice: "Kimlik bildirimi",
  "notice.plural": "Kimlik bildirimleri",
  "notice.acc": "kimlik bildirimini",
});

export { ENGINE_TERMS };
