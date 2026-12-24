import type { HelpArticle } from "@handijitcom/app-kit/react";

import type { Route } from "./routes";

/** The help panel's articles (TASARIM section 11): one per main task, the open screen's first. */
const HELP: readonly HelpArticle<Route>[] = [
  {
    id: "booking",
    title: "Rezervasyon almak",
    summary: "Yeni rezervasyon (Ctrl+N) ya da takvimde boş güne tıklamak.",
    body: (
      <p>
        Tarihleri ve kişi sayısını yazın; program boş odaları ve fiyatı
        gösterir. Misafir henüz karar vermediyse Opsiyonlu seçin: bitiş zamanı
        gelince Bugün ekranında uyarı görünür. Oda numarasını şimdi vermek
        zorunda değilsiniz.
      </p>
    ),
    keywords: ["rezervasyon", "opsiyon", "müsaitlik", "boş oda", "fiyat"],
    screens: ["bookings", "calendar"],
    route: { view: "bookings" },
  },
  {
    id: "reminders",
    title: "Hatırlatma yazmak",
    summary: "Rezervasyonun ya da misafirin sayfası > Özet > Hatırlatma ekle.",
    body: (
      <p>
        Yapılacak işi ve gününü yazın; kaporayı sormak, geri aramak gibi. Günü
        gelince Bugün ekranında görünür, Yapıldı&apos;ya basınca kalkar. Program
        kendiliğinden mesaj göndermez.
      </p>
    ),
    keywords: ["hatırlatma", "görev", "geri ara", "kapora", "not"],
    screens: ["bookings", "guests"],
    route: { view: "bookings" },
  },
  {
    id: "change",
    title: "Tarihi, kişiyi ya da odayı değiştirmek",
    summary: "Rezervasyon > Odalar > Değiştir; takvimde çubuğu sürüklemek.",
    body: (
      <p>
        Önceden anlaşılan gecelerin fiyatı değişmez; yalnız eklenen geceler
        fiyat listesinden hesaplanır ve fark size gösterilir. Başka tipten oda
        verdiğinizde satılan tipin fiyatı kalır. Misafir içerideyse Oda
        değiştir&apos;i kullanın.
      </p>
    ),
    keywords: ["uzatma", "tarih", "oda değişikliği", "sürükle", "fark"],
    screens: ["bookings", "calendar"],
    route: { view: "calendar" },
  },
  {
    id: "check-in",
    title: "Giriş ve çıkış yapmak",
    summary: "Konaklayanlar > Gelecekler > Giriş yap; Çıkacaklar > Çıkış yap.",
    body: (
      <p>
        Girişte odayı seçin ve odada kalan herkesin kimliğini yazın; daha önce
        kalan misafirin bilgisi hazır gelir. Aynı anda birçok misafir geliyorsa
        önce Odaları ata&apos;ya basın: program boş odaları önerir. Çıkışta
        kalan tutar aynı pencerede tahsil edilir. Bugün yapılan çıkış,
        rezervasyon sayfasından geri alınır; faturası kesildiyse önce iade
        faturasını kesin, odası verildiyse gelecek misafire başka oda atayın.
      </p>
    ),
    keywords: ["giriş", "çıkış", "kimlik", "oda atama", "konaklayan"],
    screens: ["occupants"],
    route: { view: "occupants" },
  },
  {
    id: "accounts",
    title: "Hesap, kapora ve ek hizmet",
    summary: "Hesaplar ve kasa > Açık hesaplar; rezervasyonun Hesap sekmesi.",
    body: (
      <p>
        Her rezervasyonun bir hesabı vardır; ilk kaporada ya da ilk gecede
        açılır. Geçen gecelerin ücreti ve konaklama vergisi kendiliğinden
        yazılır. Ek hizmeti Hesaba ekle ile yazın. Yanlış satırda Düzelt&apos;e
        basın: satır silinmez, yanına geri alındığı yazılır.
      </p>
    ),
    keywords: ["kapora", "tahsilat", "ek hizmet", "minibar", "indirim"],
    screens: ["accounts"],
    route: { view: "accounts" },
  },
  {
    id: "split",
    title: "Hesabı bölmek, firmaya yazmak",
    summary: "Hesap sayfası: hareketleri işaretleyin, Taşı ya da Böl.",
    body: (
      <p>
        Odayı firma ya da acenta, ek hizmetleri misafir ödeyecekse Kim
        ödeyecek&apos;ten seçin; sonraki satırlar kendi hesabına yazılır.
        Yazılmış satırları işaretleyip taşıyın. Firma hesabı borcuyla kapanır,
        ödeme günü gelince Bugün ekranında görünür.
      </p>
    ),
    keywords: ["firma", "acenta", "böl", "taşı", "ayrı hesap"],
    screens: ["accounts"],
    route: { view: "accounts" },
  },
  {
    id: "invoice",
    title: "Fatura kesmek",
    summary: "Kapat ve fatura; Hesaplar ve kasa > Faturalar.",
    body: (
      <p>
        Hesap kapanırken fatura taslağı hazırlanır; kontrol edip Faturayı
        kes&apos;e basınca numara alır ve artık değişmez. Yanlış kesilen fatura
        kendi sayfasından iptal edilir; hesap ve ödemeler değişmez, doğru kişiye
        yeniden kesilir. İade faturası yalnız hizmetin bedeli geri verilince
        hazırlanır. Program faturayı Gelir İdaresi&apos;ne göndermez.
      </p>
    ),
    keywords: ["fatura", "taslak", "iptal", "alıcı", "iade faturası"],
    screens: ["accounts"],
    route: { view: "accounts", tab: "invoices" },
  },
  {
    id: "day-end",
    title: "Gün sonu ve gelir-gider defteri",
    summary: "Hesaplar ve kasa > Kasa > Gün sonu.",
    body: (
      <p>
        Akşam çekmecedeki parayı sayıp toplamını yazın; fark varsa nedenini
        sorar. Elektrik, market gibi giderleri Yeni gider ya da gelir ile yazın;
        Gelir-gider defteri seçtiğiniz günlerin toplamını türlerine göre
        gösterir.
      </p>
    ),
    keywords: ["kasa", "gün sonu", "gider", "gelir", "defter"],
    screens: ["accounts"],
    route: { view: "accounts", tab: "till" },
  },
  {
    id: "close-day",
    title: "Günü kapatmak",
    summary: "Bugün > Günü kapat; gece yarısından sonra.",
    body: (
      <p>
        Gelmeyen ya da çıkmayan misafir varsa önce onlar listelenir. Yoksa günün
        geliri ve tahsilatı görünür; kasa sayılmadıysa aynı ekranda sayılan
        tutarı yazıp günü kapatırsınız. Kapanan güne kayıt yazılmaz; yanlış
        satırın düzeltmesi bugüne yazılır. Gece yarısından sonra gelen misafirde
        Hangi gece? sorulur; hesaba eklerken de Hizmet günü olarak dünü
        seçebilirsiniz. Eski raporlar Hesaplar ve kasa &gt; Diğer işlemler &gt;
        Kapanan günler&apos;dedir.
      </p>
    ),
    keywords: ["günü kapat", "gece denetimi", "gece", "yönetici raporu"],
    screens: ["today", "accounts"],
    route: { view: "today" },
  },
  {
    id: "notices",
    title: "Kimlik bildirimi",
    summary: "Konaklayanlar > Kimlik bildirimi > Elle bildirildi.",
    body: (
      <p>
        Program kolluğa bilgi göndermez. Giriş, çıkış ve oda değişikliğinde
        bildirilecekler bu sekmede bekler. Kendi bildirim ekranınızda girdikten
        sonra satırları seçip Elle bildirildi&apos;ye basın; o gün
        işaretlenmeyen kırmızı görünür.
      </p>
    ),
    keywords: ["kimlik", "bildirim", "emniyet", "jandarma", "1774"],
    screens: ["occupants"],
    route: { view: "occupants", tab: "notices" },
  },
  {
    id: "prices",
    title: "Fiyatları yazmak ve değiştirmek",
    summary: "Fiyatlar: tabloyu doldurun, Yürürlüğe koy'a basın.",
    body: (
      <p>
        Her oda tipi için gece fiyatını yazın; hafta sonu, tek kişi ve ek kişi
        fiyatı isteğe bağlıdır. Ek kişi fiyatı boşsa o tipe fazla kişi listeden
        satılmaz. Yaz ve bayram gibi dönemleri Kurallar sekmesinde sezon olarak
        ekleyin. Toplu değiştir, bütün listeye oranla zam yapar.
      </p>
    ),
    keywords: ["fiyat", "sezon", "zam", "çocuk", "hafta sonu", "pansiyon"],
    screens: ["prices"],
    route: { view: "prices" },
  },
  {
    id: "contracts",
    title: "Acenta kontratı ve kontenjan",
    summary: "Fiyatlar > Acenta kontratları; otelde.",
    body: (
      <p>
        Yeni acenta kontratı ile günlerini ve fiyat türünü yazın; açılan sayfada
        fiyatlarını, isterseniz Kontenjan sekmesinde ayırdığınız odaları girin
        ve Kontratı yürürlüğe koy&apos;a basın. Yeni rezervasyonda kontratı
        seçince fiyat ve kontenjan oradan gelir, oda ücreti acentanın hesabına,
        ek hizmetler misafirin hesabına yazılır. Satılmayan kontenjan, kontratta
        yazan gün kadar önce kendiliğinden genel satışa döner.
      </p>
    ),
    keywords: [
      "acenta",
      "kontrat",
      "kontenjan",
      "komisyon",
      "erken rezervasyon",
    ],
    screens: ["prices", "bookings"],
    route: { view: "prices", tab: "contracts" },
  },
  {
    id: "channels",
    title: "Kanal listesi almak",
    summary: "Rezervasyonlar > Kanallar > Listeyi al.",
    body: (
      <p>
        Oda sattığınız siteyi Yeni kanal ile ekleyin. Sitenin sayfasından
        rezervasyon listesini Excel ya da CSV olarak indirin, Listeyi al&apos;a
        basıp dosyayı seçin. Site yalnız takvim dosyası (ICS) veriyorsa Takvim
        dosyası seç&apos;i kullanın; her oda tipinin takvimi ayrı alınır.
        Program yeni, değişen ve iptal edilen rezervasyonları gösterir; dolu
        odayla çakışan kendiliğinden yazılmaz. Aynı listeyi yeniden almak
        rezervasyonu ikinci kez yazmaz. Sitede satışa kapatmanız gereken
        geceler, Diğer işlemler &gt; Kanallarda kapatılacak geceler
        sayfasındadır. Program siteye bağlanmaz.
      </p>
    ),
    keywords: [
      "kanal",
      "internet",
      "site",
      "liste",
      "çakışma",
      "çifte satış",
      "takvim dosyası",
      "ics",
    ],
    screens: ["bookings"],
    route: { view: "bookings", tab: "channels" },
  },
  {
    id: "rooms",
    title: "Odalar ve satış dışı günler",
    summary: "Odalar: yeni oda, oda tipi, satış dışı.",
    body: (
      <p>
        Arızalı ya da bakımdaki odayı Satış dışı sekmesinde ilk gece ve yeniden
        açılış günüyle yazın; o gecelerde satılmaz ve takvimde taralı görünür.
        Artık kullanmadığınız odanın Satışa açık işaretini kaldırın.
      </p>
    ),
    keywords: ["oda", "arıza", "bakım", "satış dışı", "oda tipi"],
    screens: ["rooms"],
    route: { view: "rooms" },
  },
  {
    id: "housekeeping",
    title: "Oda temizliği, arıza ve kayıp eşya",
    summary: "Kat hizmetleri: Bugünü dağıt, oda durumu, kayıp eşya.",
    body: (
      <p>
        Her sabah içeride kalan ve bugün çıkacak odaların görevi kendiliğinden
        açılır; çıkışı yapılan oda Kirli olur. Bugünü dağıt odaları seçtiğiniz
        görevlilere eşit böler, listeleri Temizlik listesini yazdır düğmesiyle
        alırsınız. Arızalı odaya yeniden satılacağı günü yazarsanız o güne kadar
        satılmaz; arıza erken biterse durumunu Temiz ya da Kirli yapmanız odayı
        satışa açar.
      </p>
    ),
    keywords: ["temizlik", "kirli", "kat görevlisi", "arıza", "kayıp eşya"],
    screens: ["housekeeping", "staff"],
    route: { view: "housekeeping" },
  },
  {
    id: "document-choices",
    title: "Belgede ne görüneceğini seçmek",
    summary:
      "Ayarlar > Belge seçenekleri: logo, telefon, imza yeri ve alt not.",
    body: (
      <p>
        Seçtikleriniz bundan sonra kesilen belgelerde geçerlidir; kesilmiş belge
        olduğu gibi kalır. Konaklama kayıt kartında ve teslim tutanağında imza
        yeri, faturada KDV hep basılır.
      </p>
    ),
    keywords: ["logo", "imza", "kaşe", "not", "belge", "telefon"],
    screens: ["settings"],
    route: { view: "settings", section: "documents" },
  },
  {
    id: "backup",
    title: "Yedek almak ve geri yüklemek",
    summary: "Ayarlar > Yedekleme: otomatik yedek, şimdi yedek al, geri yükle.",
    body: (
      <p>
        Program her gün bir kez ve kapanırken yedek alır. Ayarlar &gt;
        Yedekleme&apos;den hemen yedek alabilir, bir USB belleği ikinci klasör
        seçebilir ve eski bir yedeği geri yükleyebilirsiniz.
      </p>
    ),
    keywords: ["yedek", "geri yükle", "usb"],
    screens: ["settings"],
    route: { view: "settings", section: "backup" },
  },
];

export { HELP };
