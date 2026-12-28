import type { TemplateDefinition } from "@handijitcom/doc-template";

/** A labelled box of the theme (`hd-field`). */
const field = (label: string, value: string, look = ""): string =>
  `<div class="hd-field${look}"><div class="hd-field__label">${label}</div><div class="hd-field__value">${value}</div></div>`;
const WIDE = " hd-field--2";

/**
 * Kapora makbuzu (TBK md. 177, 178): the money binds the bargain and comes off the price; it is
 * no forfeit, and the paper never says it is not given back. It speaks of this money alone: a balance
 * beside it would read as money the house owes.
 */
const downPayment = (isRoll: boolean): TemplateDefinition => ({
  key: isRoll
    ? "accommodation.down-payment-roll"
    : "accommodation.down-payment",
  name: "Kapora makbuzu",
  kind: "receipt",
  paper: isRoll ? "receipt-80" : "A5-landscape",
  source: `{{> letterhead}}
{{#if stamp}}<p class="hd-note"><strong>{{stamp}}</strong></p>{{/if}}
<p>No: <strong>{{number}}</strong> · Tarih: {{date | day}}{{#if partyPhone}} · Telefon: {{partyPhone}}{{/if}}</p>
<p>{{party}} adlı müşteriden, {{subject}} için <strong>{{amount | money:currency}}</strong> ({{amount | words}}) {{method}} ile alınmıştır.</p>
<p>Bu tutar bağlanma parasıdır ve toplam bedelden düşülür. Cayma parası değildir. Bu makbuz fatura yerine geçmez.</p>
<div class="hd-signs"><div><span class="hd-sign__title">Teslim alan: {{company.name}}</span></div></div>
{{> footer}}`,
});

/** The line under a table stands off it. */
const UNDER_TABLE = ".hd-table{margin-bottom:2mm}";

/**
 * Konaklama hesap dökümü: an account line by line, no invoice. It says what this account comes to
 * and nothing of the guest's others: the kapora of another stay is not this one's.
 */
const FOLIO_STATEMENT: TemplateDefinition = {
  key: "accommodation.folio-statement",
  name: "Konaklama hesap dökümü",
  kind: "report",
  paper: "A4",
  css: UNDER_TABLE,
  source: `{{> letterhead}}
<div class="hd-boxes">
${field("Hesap", "{{folio.code}}", " hd-field--key")}
${field("Ad", "{{folio.name}}", WIDE)}
${field("Tarih", "{{today | day}}")}
{{#if folio.phone}}${field("Telefon", "{{folio.phone}}")}{{/if}}
${field("Rezervasyon", "{{folio.booking}}")}
{{#if folio.rooms}}${field("Oda", "{{folio.rooms}}")}{{/if}}
${field("Giriş ve çıkış", "{{folio.days}}", WIDE)}
</div>
<table class="hd-table">
<thead><tr><th>Tarih</th><th>Açıklama</th><th class="num">Tutar</th><th class="num">Ödenen</th></tr></thead>
<tbody>
{{#each lines as line}}
<tr><td>{{line.date | day}}</td><td>{{line.description}}</td><td class="num">{{#if line.hasCharge}}{{line.charge | money}}{{/if}}</td><td class="num">{{#if line.hasPaid}}{{line.paid | money}}{{/if}}</td></tr>
{{/each}}
{{#if hasDiscount}}<tr><td></td><td>Ara toplam</td><td class="num">{{subtotal | money}}</td><td></td></tr>
<tr><td></td><td>{{discountLabel}}</td><td class="num">{{discount | money}}</td><td></td></tr>{{/if}}
<tr><td></td><td><strong>Toplam</strong></td><td class="num"><strong>{{charged | money}}</strong></td><td class="num"><strong>{{paid | money}}</strong></td></tr>
<tr><td></td><td><strong>{{leftLabel}}</strong></td><td class="num"><strong>{{left | money}}</strong></td><td></td></tr>
</tbody>
</table>
{{#if hasComing}}<p class="hd-note">Gelecek geceler için hesaba {{coming | money}} daha eklenecek.</p>{{/if}}
<p class="hd-note">Bu döküm fatura yerine geçmez.</p>
{{> payment}}
{{> footer}}`,
};

/** The end of an invoice: what was paid for it and what is left, nothing while nothing was. */
const INVOICE_PAID_PARTIAL = `{{#if isPaidFor}}
<table class="hd-totals">
<tr><td>Ödenen</td><td class="num">{{paidFor | money:facts.currency}}</td></tr>
<tr><td>Kalan</td><td class="num">{{leftOver | money:facts.currency}}</td></tr>
</table>
{{/if}}`;

/** Rezervasyon teyidi (`metinler/accommodation.md` section 1). */
const CONFIRMATION: TemplateDefinition = {
  key: "accommodation.confirmation",
  name: "Rezervasyon teyidi",
  kind: "report",
  paper: "A4",
  css: UNDER_TABLE,
  source: `{{> letterhead}}
<p>No: <strong>{{code}}</strong> · Tarih: {{today | day}}</p>
<p><strong>Tesis:</strong> {{firm}}{{#if company.address}}, {{company.address}}{{/if}}{{#if company.phone}}, {{company.phone}}{{/if}}</p>
<p><strong>Misafir:</strong> {{guest.name}}{{#if guest.phone}}, {{guest.phone}}{{/if}}</p>
<table class="hd-table">
<thead><tr><th>Oda</th><th>Giriş</th><th>Çıkış</th><th>Kişi</th><th>Pansiyon</th><th class="num">Bedel</th></tr></thead>
<tbody>
{{#each rooms as room}}
<tr><td>{{room.name}}</td><td>{{room.from | day}} {{checkIn}}</td><td>{{room.to | day}} {{checkOut}}</td><td>{{room.people}}</td><td>{{room.board}}</td><td class="num">{{room.nights}} gece{{#if room.isPriced}} = {{room.total | money}}{{/if}}</td></tr>
{{/each}}
</tbody>
</table>
{{#if isPriced}}{{#if hasDiscount}}<p><strong>Ara toplam:</strong> {{subtotal | money}} · <strong>{{discountLabel}}:</strong> {{discount | money}}</p>{{/if}}<p><strong>Bedel (vergiler dahil):</strong> {{total | money}}{{#if paid}} · <strong>Kapora:</strong> {{paid | money}} · <strong>Kalan:</strong> {{left | money}}{{/if}}</p>{{else}}<p><strong>Bedel:</strong> Oda ücretini acentanıza ödersiniz.</p>{{/if}}
{{#if optionText}}<p><strong>Opsiyon:</strong> Bu rezervasyon {{optionText}} tarihine kadar tutulur; o zamana kadar kesinleştirilmezse geçerli değildir.</p>{{/if}}
<ul>
{{#if isPriced}}
{{#if hasRule}}
<li>Girişten {{rule.freeDays}} gün öncesine kadar yapılan iptalde ödediğiniz tutarın tamamı iade edilir.</li>
<li>Daha geç iptalde ya da gelmemeniz hâlinde en çok {{rule.nights}} gecelik bedel kesilir; oda yeniden satılırsa kesinti yapılmaz.</li>
{{else}}
<li>İptalde ya da gelmemeniz hâlinde kesinti yapılmaz; ödediğiniz tutarın tamamı iade edilir.</li>
{{/if}}
<li>Tesis rezervasyonu karşılayamazsa ödediğiniz tutarın tamamını hemen iade eder.</li>
<li>Bu teyitteki bedel artırılmaz.</li>
{{else}}
<li>İptal ve değişiklik için acentanıza başvurun.</li>
{{/if}}
<li>Girişte bütün misafirlerin kimliği istenir.</li>
</ul>
{{#if isPriced}}{{> payment}}{{/if}}
{{> footer}}`,
};

/** Kontrat özeti: what was agreed with an agency, for its own file. */
const CONTRACT_SUMMARY: TemplateDefinition = {
  key: "accommodation.contract-summary",
  name: "Kontrat özeti",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<div class="hd-boxes">
${field("Kontrat", "{{contract.code}}", " hd-field--key")}
${field("Acenta", "{{contract.agency}}", WIDE)}
${field("Tarih", "{{today | day}}")}
${field("Adı", "{{contract.name}}", WIDE)}
${field("Geceler", "{{contract.starts_on | day}} – {{contract.ends_on | day}}", WIDE)}
${field("Fiyat türü", "{{rate}}", WIDE)}
${field("Kontenjan", "{{release}}", WIDE)}
</div>
{{#if hasPrices}}<p><strong>Gece fiyatları</strong> (KDV dahil, konaklama vergisi hariç; {{pricesFrom | day}} gününden beri geçerli)</p>
<table class="hd-table">
<thead><tr><th>Oda tipi</th><th>Pansiyon</th><th>Sezon</th><th class="num">Oda</th><th class="num">Hafta sonu</th><th class="num">Tek kişi</th><th class="num">Ek kişi</th><th class="num">En az gece</th></tr></thead>
<tbody>
{{#each prices as line}}
<tr><td>{{line.type}}</td><td>{{line.board}}</td><td>{{line.season}}</td><td class="num">{{line.price}}</td><td class="num">{{line.weekend}}</td><td class="num">{{line.single}}</td><td class="num">{{line.extra}}</td><td class="num">{{line.minNights}}</td></tr>
{{/each}}
</tbody>
</table>{{/if}}
{{#if hasSeasons}}<p><strong>Sezonlar:</strong> {{seasons}}</p>{{/if}}
<p><strong>Çocuk:</strong> {{children}}</p>
<p><strong>Erken rezervasyon:</strong> {{early}}</p>
{{> footer}}`,
};

/** Kayıt kartı (`metinler/accommodation.md` section 2; 1774 md. 2 and ek 1). */
const REGISTRATION_CARD: TemplateDefinition = {
  key: "accommodation.registration-card",
  name: "Kayıt kartı",
  kind: "report",
  paper: "A5",
  css: UNDER_TABLE,
  source: `{{> letterhead}}
<p><strong>Oda {{room}}</strong> · {{from | day}} – {{to | day}}</p>
<table class="hd-table">
<thead><tr><th>Ad soyad</th><th>Kimlik ya da pasaport no</th><th>Uyruk</th><th>Doğum tarihi</th></tr></thead>
<tbody>
{{#each guests as guest}}
<tr><td>{{guest.name}}</td><td>{{guest.idNo}}</td><td>{{guest.nationality}}</td><td>{{guest.birthOn | day}}</td></tr>
{{/each}}
</tbody>
</table>
<p>Araç plakası: ........................</p>
<p>Değerli eşyanızı saklanması için resepsiyona bırakabilirsiniz. Tesisin yanınızda getirdiğiniz eşyaya ilişkin kanuni sorumluluğu saklıdır.</p>
<p><strong>Kişisel verileriniz:</strong> Veri sorumlusu: {{firm}}{{#if company.address}}, {{company.address}}{{/if}}</p>
<p>Kimlik bilginizi 1774 sayılı Kanun gereği kaydeder ve kolluğa bildiririz (6698 md. 5/2-ç); iletişim, konaklama ve ödeme kaydınızı konaklamayı yürütmek (md. 5/2-c) ve fatura düzenlemek için tutarız (md. 5/2-ç). Bilgileri kimliğinizden ve sizden alıp bilgisayara kaydederiz; fatura bilgisi Gelir İdaresi Başkanlığı'na ve mali müşavire gider. 6698 sayılı Kanunun 11. maddesindeki haklarınız için resepsiyondan ayrıntılı metni isteyebilir{{#if company.address}}, yukarıdaki adrese yazabilir{{/if}}siniz.</p>
<p>Okudum, bilgilendirildim.</p>
<div class="hd-signs"><div><div class="hd-sign__title">Misafir</div><div class="hd-sign__caption">{{signer}}</div></div></div>
{{> footer}}`,
};

/** Konaklayan listesi: everybody in the house, as they are entered on the police's own screen. */
const GUEST_LIST: TemplateDefinition = {
  key: "accommodation.guest-list",
  name: "Konaklayan listesi",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<p>Tarih: {{today | day}}</p>
<table class="hd-table">
<thead><tr><th>Oda</th><th>Ad soyad</th><th>Kimlik</th><th>Uyruk</th><th>Doğum tarihi</th><th>Baba ve ana adı</th><th>Giriş</th></tr></thead>
<tbody>
{{#each guests as guest}}
<tr><td>{{guest.room}}</td><td>{{guest.name}}</td><td>{{guest.identity}}</td><td>{{guest.nationality}}</td><td>{{guest.birthOn | day}}</td><td>{{guest.parents | default:"–"}}</td><td>{{guest.enteredOn | day}}</td></tr>
{{/each}}
</tbody>
</table>
{{> footer}}`,
};

/** Kahvaltı listesi: the rooms whose board has breakfast that morning. */
const BREAKFAST_LIST: TemplateDefinition = {
  key: "accommodation.breakfast-list",
  name: "Kahvaltı listesi",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<p>Tarih: <strong>{{day | day}}</strong> · {{rooms}} oda, {{adults}} yetişkin, {{children}} çocuk</p>
<table class="hd-table">
<thead><tr><th>Oda</th><th>Ad soyad</th><th class="num">Yetişkin</th><th class="num">Çocuk</th><th>Pansiyon tipi</th><th>Geldi</th></tr></thead>
<tbody>
{{#each rows as row}}
<tr><td>{{row.room | default:"–"}}</td><td>{{row.name}}</td><td class="num">{{row.adults}}</td><td class="num">{{row.children}}</td><td>{{row.board}}</td><td>{{#if row.isComing}}Bugün girecek{{/if}}</td></tr>
{{/each}}
</tbody>
</table>
{{> footer}}`,
};

/** Temizlik listesi: one person's rooms. */
const CLEANING_LIST: TemplateDefinition = {
  key: "accommodation.hk-list",
  name: "Temizlik listesi",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<p>Görevli: <strong>{{staff}}</strong> · Tarih: {{today | day}} · {{count}} oda</p>
<table class="hd-table">
<thead><tr><th>Oda</th><th>Kat</th><th>Görev</th><th>Not</th><th>Bitti</th></tr></thead>
<tbody>
{{#each rows as row}}
<tr><td><strong>{{row.room}}</strong></td><td>{{row.floor}}</td><td>{{row.task}}</td><td>{{row.note}}</td><td></td></tr>
{{/each}}
</tbody>
</table>
{{> footer}}`,
};

/** Yönetici raporu: a closed day. What was served and the money that moved stand apart. */
const AUDIT_REPORT: TemplateDefinition = {
  key: "accommodation.audit-report",
  name: "Yönetici raporu",
  kind: "report",
  paper: "A4",
  css: UNDER_TABLE,
  source: `{{> letterhead}}
<p>Gün: <strong>{{day | day}}</strong>{{#if closedBy}} · Kapatan: {{closedBy}}{{/if}} · Kapanış: {{closedAt}}</p>
<h3>Doluluk</h3>
<table class="hd-table">
<thead><tr><th class="num">Satılan oda</th><th class="num">Satılabilir oda</th><th class="num">Doluluk</th><th class="num">Ortalama oda fiyatı</th></tr></thead>
<tbody><tr><td class="num">{{sold}}</td><td class="num">{{rooms}}</td><td class="num">{{occupancy}}</td><td class="num">{{average}}</td></tr></tbody>
</table>
<h3>Günün geliri</h3>
<p>Hizmeti o gün verilenler; KDV dahildir, ödenip ödenmediğine bakılmaz.</p>
<table class="hd-table">
<tbody>
{{#each income as row}}
<tr><td>{{row.name}}</td><td class="num">{{row.amount}}</td></tr>
{{/each}}
<tr><td><strong>Toplam</strong></td><td class="num"><strong>{{incomeTotal}}</strong></td></tr>
</tbody>
</table>
<h3>Tahsilat ve kasa</h3>
<p>O takvim günü giren ve çıkan para; gelirle eşit olması beklenmez.</p>
<table class="hd-table">
<tbody>
{{#each money as row}}
<tr><td>{{row.name}}</td><td>{{row.method}}</td><td class="num">{{row.amount}}</td></tr>
{{/each}}
<tr><td colspan="2"><strong>Net</strong></td><td class="num"><strong>{{moneyTotal}}</strong></td></tr>
</tbody>
</table>
{{#each tills as till}}
<p>Gün sonu {{till.closingDate | day}}: olması gereken {{till.expected}}, sayılan {{till.counted}}, fark <strong>{{till.difference}}</strong></p>
{{/each}}
<p>Bekleyen kimlik bildirimi: <strong>{{pendingNotices}}</strong></p>
{{> footer}}`,
};

/** Kayıp eşya teslim tutanağı (`metinler/accommodation.md` section 3). */
const LOST_ITEM_RECORD: TemplateDefinition = {
  key: "accommodation.lost-item",
  name: "Bulunan eşya teslim tutanağı",
  kind: "report",
  paper: "A5",
  source: `{{> letterhead}}
<p>No: <strong>{{item.code}}</strong></p>
<p>{{item.found_on | day}} tarihinde bulunan <strong>{{item.description}}</strong> (bulunduğu yer: {{item.where}}), {{item.closed_on | day}} günü <strong>{{item.returned_to}}</strong> adlı kişiye, kendisine ait olduğunu beyan etmesi ve kimliğini göstermesi üzerine teslim edilmiştir.</p>
<div class="hd-signs"><div><div class="hd-sign__title">Teslim eden</div></div><div><div class="hd-sign__title">Teslim alan</div><div class="hd-sign__caption">{{item.returned_to}}</div></div></div>
{{> footer}}`,
};

/** Aydınlatma metni (`metinler/ortak.md` section 2; 6698 md. 10 and 11). */
const PRIVACY_NOTICE: TemplateDefinition = {
  key: "accommodation.privacy-notice",
  name: "Aydınlatma metni",
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}
<p><strong>Veri sorumlusu:</strong> {{firm}}{{#if company.address}}, {{company.address}}{{/if}}{{#if company.phone}}, {{company.phone}}{{/if}}</p>
<p><strong>Hangi verileriniz:</strong> Kimlik bilginiz, iletişim bilginiz, konaklama ve ödeme kaydınız.</p>
<p><strong>Neden ve hangi hukuki sebeple:</strong> Kimlik bilginizi 1774 sayılı Kanun gereği kaydeder ve kolluğa bildiririz (6698 md. 5/2-ç); iletişim, konaklama ve ödeme kaydınızı konaklamayı yürütmek (md. 5/2-c) ve fatura düzenlemek için tutarız (md. 5/2-ç).</p>
<p><strong>Nasıl topluyoruz:</strong> Bilgileri kimliğinizden ve sizden alıp bilgisayara kaydederiz.</p>
<p><strong>Kimlerle, neden paylaşıyoruz:</strong> Kimlik bilginiz kanun gereği kolluğa, fatura bilgisi Gelir İdaresi Başkanlığı'na ve mali müşavire gider.</p>
<p><strong>Haklarınız (6698 sayılı Kanun, madde 11):</strong> Bize başvurarak;</p>
<ul>
<li>verinizin işlenip işlenmediğini öğrenebilir, işlenmişse bilgi isteyebilirsiniz,</li>
<li>neden işlendiğini ve amacına uygun kullanılıp kullanılmadığını öğrenebilirsiniz,</li>
<li>yurt içinde ya da yurt dışında kimlere aktarıldığını öğrenebilirsiniz,</li>
<li>eksik ya da yanlış verinin düzeltilmesini isteyebilirsiniz,</li>
<li>kanundaki koşullar oluşmuşsa silinmesini ya da yok edilmesini isteyebilirsiniz,</li>
<li>düzeltme ve silmenin, verinin aktarıldığı kişilere bildirilmesini isteyebilirsiniz,</li>
<li>yalnız otomatik sistemlerle yapılan bir inceleme sonucunda aleyhinize çıkan sonuca itiraz edebilirsiniz,</li>
<li>kanuna aykırı işleme yüzünden zarar gördüyseniz zararınızın giderilmesini isteyebilirsiniz.</li>
</ul>
<p>Başvurunuzu {{#if company.address}}yukarıdaki adrese{{else}}resepsiyona{{/if}} yazılı olarak yapabilirsiniz.</p>
<p>Bu metni okudum, bilgilendirildim.</p>
<div class="hd-signs"><div><div class="hd-sign__title">{{person}}</div><div class="hd-sign__caption">Tarih: {{today | day}}</div></div></div>
{{> footer}}`,
};

export {
  AUDIT_REPORT,
  BREAKFAST_LIST,
  CLEANING_LIST,
  CONFIRMATION,
  CONTRACT_SUMMARY,
  downPayment,
  FOLIO_STATEMENT,
  GUEST_LIST,
  INVOICE_PAID_PARTIAL,
  LOST_ITEM_RECORD,
  PRIVACY_NOTICE,
  REGISTRATION_CARD,
};
