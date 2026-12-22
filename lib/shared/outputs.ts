/** Each output's name, on screen and as a file, by the code a page asks for it with. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  "account-statement": "Hesap dökümü",
  "folio-statement": "Konaklama hesap dökümü",
  payment: "Makbuz",
  "down-payment": "Kapora makbuzu",
  invoice: "Fatura",
  "cash-close": "Gün sonu",
  confirmation: "Rezervasyon teyidi",
  "registration-card": "Kayıt kartı",
  "privacy-notice": "Aydınlatma metni",
});

export { OUTPUT_NAMES };
