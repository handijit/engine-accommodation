/** Each output's name, on screen and as a file, by the code a page asks for it with. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  "account-statement": "Hesap dökümü",
  "folio-statement": "Konaklama hesap dökümü",
  payment: "Makbuz",
  "down-payment": "Kapora makbuzu",
  invoice: "Fatura",
  "cash-close": "Gün sonu",
  "contract-summary": "Kontrat özeti",
  confirmation: "Rezervasyon teyidi",
  "registration-card": "Kayıt kartı",
  "guest-list": "Konaklayan listesi",
  "breakfast-list": "Kahvaltı listesi",
  "hk-list": "Temizlik listesi",
  "audit-report": "Yönetici raporu",
  "lost-item": "Bulunan eşya teslim tutanağı",
  "privacy-notice": "Aydınlatma metni",
});

export { OUTPUT_NAMES };
