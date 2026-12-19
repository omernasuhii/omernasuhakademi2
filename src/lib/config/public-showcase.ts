// FILE: src/lib/config/public-showcase.ts
import type { FaqSchemaItem } from '@/lib/utils/seo-schema';

export type ShowcaseRoleKey =
  | 'student'
  | 'coach_tutor'
  | 'parent'
  | 'institution'
  | 'library_turnstile'
  | 'publisher_store';

export interface ShowcaseRoleTab {
  key: ShowcaseRoleKey;
  tabLabel: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  benefits: ReadonlyArray<string>;
  spotlightTitle: string;
  spotlightDetail: string;
  panelScopeLabel: string;
  ctaLabel: string;
  ctaPath: string;
  secondaryLabel: string;
  secondaryPath: string;
}

export interface ShowcasePillarItem {
  index: string;
  kicker: string;
  title: string;
  description: string;
  metricLabel: string;
}

export interface ShowcaseModelCard {
  id: string;
  audience: string;
  priceHeadline: string;
  priceSubtext: string;
  description: string;
  featured?: boolean;
  features: ReadonlyArray<string>;
  ctaLabel: string;
  ctaPath: string;
}

export interface PublicFaqItem extends FaqSchemaItem {
  id: string;
}

export const SHOWCASE_ROLE_TABS: ReadonlyArray<ShowcaseRoleTab> = [
  {
    key: 'student',
    tabLabel: 'Öğrenci',
    eyebrow: 'ÖĞRENCİ PANELİ · %100 ÜCRETSİZ TEMEL ARAÇLAR',
    title: 'Kendi çalışma düzenini kur, denemelerini kök nedenleriyle analiz et.',
    subtitle:
      'LGS, TYT, AYT ve KPSS hazırlığında haftalık plan, kitap konu ilerlemesi, Pomodoro/Sınav Metronomu ve temel ON Asistan AI kotası öğrenciler için tamamen ücretsizdir.',
    benefits: [
      'Ders ve konu bazlı haftalık görev listesi ile Master Katalog kitap takibi',
      '6 kök nedenli deneme analizi (Bilgi, Dikkat, İşlem, Yorum, Zaman, Okuma) ve net trend grafiği',
      'ON Asistan ile fotoğraflı soru çözümü ve kişisel yanlış soru kasası',
      'Şehirdeki anlaşmalı çalışma kütüphanelerinden çakışmasız masa rezervasyonu',
    ],
    spotlightTitle: 'Kök Nedenli Deneme & Soru Kasası Döngüsü',
    spotlightDetail:
      'Yanlış yapılan her soru konu etiketiyle soru kasasına işlenir; tekrar zamanı geldiğinde öğrenciye hatırlatılır.',
    panelScopeLabel: 'Öğrenci Paneli · Online Eğitimler · Mağaza · Keşif',
    ctaLabel: 'Öğrenci Olarak Ücretsiz Başla',
    ctaPath: '/kayit',
    secondaryLabel: 'Giriş Yap',
    secondaryPath: '/giris',
  },
  {
    key: 'coach_tutor',
    tabLabel: 'Koç & Özel Ders',
    eyebrow: 'BAĞIMSIZ KOÇ & ÖZEL DERS HOCASI PANELLERİ',
    title: '28 günlük ön ödemeli sistem ve tek takvimle hibrit portföyünü yönet.',
    subtitle:
      'Bağımsız koçlar ve branş öğretmenleri; taslak/yayın haftalık program, insan onaylı ON Asistan Copilot ve %0 komisyonlu kişisel cari defterle operasyon yükünü sıfırlar.',
    benefits: [
      '28 günlük ön ödemeli koçluk cüzdanı ve bitişe 3 gün kala otomatik hatırlatmalar',
      'Tek İnsan = Tek Takvim kuralıyla çakışmasız birebir seans randevuları',
      'ON Asistan Copilot ile insan onaylı (Human-in-the-Loop) haftalık plan ve PDF veli karnesi',
      'Maskeli ön sohbet, dijital video ders satışı ve %0 komisyonlu kişisel cari defter',
    ],
    spotlightTitle: 'Taslak → Yayın Program & Copilot İş Akışı',
    spotlightDetail:
      'Önceki haftayı tek tıkla taslağa kopyalayın, ON Asistan önerilerini gözden geçirip onaylayın ve öğrenciye anında yayınlayın.',
    panelScopeLabel: 'Eğitim Koçu Paneli · Özel Ders Hocası Paneli',
    ctaLabel: 'Eğitmen Hesabı Oluştur',
    ctaPath: '/kayit',
    secondaryLabel: 'Eğitimci & Kariyer Başvurusu',
    secondaryPath: '/kariyer',
  },
  {
    key: 'parent',
    tabLabel: 'Veli',
    eyebrow: 'VELİ PANELİ · KVKK AÇIK RIZA KİLİDİYLE ŞEFFAFLIK',
    title: 'Çocuğunuzun çalışma disiplinini baskı kurmadan, güvenle izleyin.',
    subtitle:
      'Çoklu çocuk seçici, salt-okunur haftalık program ve deneme net grafikleri, dönemsel PDF koç raporları ve anlık turnike yoklamasıyla şeffaf veli gözlemi sunar.',
    benefits: [
      '6698 sayılı KVKK kapsamında açık rıza doğrulaması olmadan aktif olmayan veri paylaşımı',
      'Tek veli hesabıyla birden fazla öğrencinin gelişim ve hedeflerini izleme',
      'Turnike QR/RFID geçişlerinde sessiz saatleri aşan anlık güvenlik bildirimi',
      'Opt-In tercihli WhatsApp, e-posta ve web bildirimleriyle haftalık gelişim özeti',
    ],
    spotlightTitle: 'KVKK Onaylı Salt-Okunur Gözlem Mimarisi',
    spotlightDetail:
      'Veli yalnızca onaylı akademik özetleri, PDF raporları ve devam kayıtlarını görür; öğrencinin mahrem çalışma alanı korunur.',
    panelScopeLabel: 'Veli Paneli · Çoklu Öğrenci Gözlemi · KVKK Tercihleri',
    ctaLabel: 'Ücretsiz Veli Hesabı Aç',
    ctaPath: '/kayit',
    secondaryLabel: 'KVKK Aydınlatma Metni',
    secondaryPath: '/yasal/kvkk-aydinlatma',
  },
  {
    key: 'institution',
    tabLabel: 'Kurum & Dershane',
    eyebrow: 'KURUM PANELİ · ÇOK KİRACILI (MULTI-TENANT) MİMARİ',
    title: 'Şube, sınıf, kadro ve toplu denemeleri tek kurumsal çatıdan yönetin.',
    subtitle:
      'Her dershane ve kolej kendi orgId sınırında tamamen izole çalışır. Anti-Poaching kalkanı kurumsal eğitimci ve öğrenci portföyünüzü koruma altına alır.',
    benefits: [
      'Şube, sınıf, öğrenci kotası ve tek aktif kurum kuralıyla güvenli kayıt yönetimi',
      'Kurumsal kadroya öğrenci/koç atama ve varsayılan aktif Anti-Poaching koruması',
      'CSV toplu deneme aktarımı ile yüzlerce öğrencinin net analizini tek seferde işleme',
      'Kuruma özel sponsorlu ON Asistan AI kota havuzu ve şeffaf kullanım denetimi',
    ],
    spotlightTitle: 'Katı Kiracı İzolasyonu & Anti-Poaching Kalkanı',
    spotlightDetail:
      'Verileriniz başka hiçbir kurumla karışmaz; kurumsal kadronuzun öğrenci bağı politika düzeyinde korunur.',
    panelScopeLabel: 'Kurum (Dershane / Kolej) Paneli · Toplu Deneme · Kadro',
    ctaLabel: 'Kurumsal Başvuru Yap',
    ctaPath: '/kurumsal-basvuru',
    secondaryLabel: 'Gizlilik Politikası',
    secondaryPath: '/yasal/gizlilik-politikasi',
  },
  {
    key: 'library_turnstile',
    tabLabel: 'Kütüphane & Turnike',
    eyebrow: 'ÇALIŞMA KÜTÜPHANESİ & DANIŞMA TERMİNALİ',
    title: 'Çakışmasız masa rezervasyonu ve canlı QR / RFID / NFC geçiş operasyonu.',
    subtitle:
      'Sessiz salon, bireysel kabin ve grup alanlarınızı toplu masa üreticiyle tanımlayın; danışma ekranında USB kart okuyucu veya kamera QR ile anlık yoklama alın.',
    benefits: [
      'Bölge, masa/kabin haritası, bakım kilidi ve çakışmasız rezervasyon motoru',
      'USB RFID/NFC (Keyboard-Wedge) ve tarayıcı kamera QR destekli canlı kiosk ekranı',
      'RES rezervasyon giriş kodları ve EVT etkinlik dijital biletlerinin tek tıkla doğrulaması',
      'Öğrenci giriş-çıkış anında KVKK onaylı veliye otomatik bildirim tetikleme',
    ],
    spotlightTitle: 'Fiziksel Mekan + Dijital Yoklama Bütünleşmesi',
    spotlightDetail:
      'Harici donanım yazılımı kurmadan tarayıcı üzerinden anlık geçiş sesi, doluluk sayacı ve veli bildirimi çalışır.',
    panelScopeLabel: 'Kütüphane Paneli · Turnike / Danışma Kiosk Paneli',
    ctaLabel: 'Kütüphane Başvurusu Yap',
    ctaPath: '/kurumsal-basvuru',
    secondaryLabel: 'Kullanım Koşulları',
    secondaryPath: '/yasal/kullanim-kosullari',
  },
  {
    key: 'publisher_store',
    tabLabel: 'Yayıncı & Mağaza',
    eyebrow: 'YAYINCI VE KIRTASİYE / MAĞAZA PANELLERİ · %0 KOMİSYONLU DİJİTAL VİTRİN',
    title: 'Master kaynak kataloğu, anonim benimsenme analitiği ve komisyonsuz yerel vitrin.',
    subtitle:
      'Yayınevleri kitaplarını tüm Türkiye’deki öğrenci ve koçların takip ekranlarına taşır; kırtasiye ve kitap mağazaları ise yerel stok ve sipariş taleplerini %0 komisyonla doğrudan yönetir.',
    benefits: [
      'Genel Merkez onay havuzuna bağlı ISBN ve konu etiketli Master Kitap Kataloğu',
      'Kişisel veri içermeyen anonimleştirilmiş kitap tamamlama ve benimsenme analitiği',
      'Atomik stok takibi, dijital vitrin sipariş talebi ve mağazadan teslim (PKP) kodu',
      'Kapıda veya mağazada doğrudan ödeme akışı — sıfır pazaryeri komisyonu ve sıfır kesinti',
    ],
    spotlightTitle: 'Dijital Vitrin & Anonim Katalog İçgörüsü',
    spotlightDetail:
      'FocusON Akademi üçüncü taraf mağaza satışlarında tahsilat aracılığı yapmaz; sipariş ödemeleri doğrudan alıcı ile satıcı mağaza arasında gerçekleşir.',
    panelScopeLabel: 'Yayıncı Paneli · Kırtasiye / Mağaza Paneli · Öğrenci Vitrini',
    ctaLabel: 'Yayınevi / Mağaza Başvurusu',
    ctaPath: '/kurumsal-basvuru',
    secondaryLabel: 'Mesafeli Satış & İade',
    secondaryPath: '/yasal/mesafeli-satis-iade',
  },
];

export const SHOWCASE_CORE_PILLARS: ReadonlyArray<ShowcasePillarItem> = [
  {
    index: '01.',
    kicker: 'AKADEMİK ANALİTİK',
    title: 'Kök Nedenli Deneme & Konu Hakimiyet Isı Haritası',
    description:
      'Sadece toplam neti değil; Bilgi, Dikkat, İşlem, Yorum, Zaman ve Okuma hatalarını ders ve konu bazında ayrıştırarak 3 sınavlık hareketli ortalamayla izler.',
    metricLabel: '6 Kök Neden · Ders Bazlı Trend',
  },
  {
    index: '02.',
    kicker: 'YAPAY ZEKÂ & GÜVENLİK',
    title: 'ON Asistan & Fotoğraflı Soru Kasası (RAG + PII Korumalı)',
    description:
      'Rol ve kurum ön filtreli sunucu proxy mimarisiyle çalışır; kişisel verileri maskeler, sponsorlu kurum kota havuzunu önceliklendirir ve öğrencinin yanlış sorularını kasada saklar.',
    metricLabel: 'Pre-Filtered RBAC RAG · PII Maskeleme',
  },
  {
    index: '03.',
    kicker: 'PLANLAMA & KAYNAK',
    title: 'Taslak/Yayın Haftalık Program & Master Kitap Takibi',
    description:
      'Koç haftalık programı taslak olarak hazırlar, tek tıkla yayınlar ve Master Katalogdaki soru bankalarının konu bazlı çözüm yüzdelerini gerçek zamanlı izler.',
    metricLabel: 'Taslak → Yayın · Konu Bazlı İlerleme',
  },
  {
    index: '04.',
    kicker: 'ODAK & PSİKOMETRİ',
    title: 'Sınav Metronomu, Pomodoro & Canlı Kişilik Envanterleri',
    description:
      'Gerçek sınav süresine uyumlu kronometre, odak oturumları ve JSON şema tabanlı dinamik çalışma/öğrenme envanterleri öğrenci profiliyle bütünleşir.',
    metricLabel: 'Odak Oturumu · Dinamik Envanter',
  },
  {
    index: '05.',
    kicker: 'VELİ & İLETİŞİM',
    title: 'KVKK Onaylı Veli Şeffaflığı, PDF Rapor & WhatsApp Otomasyonu',
    description:
      'Açık rıza kilidi, tek tıkla dönemsel PDF karne paylaşımı, sessiz saat korumalı (22:00–08:00) WhatsApp, e-posta ve FCM push bildirimleri tek merkezden yönetilir.',
    metricLabel: 'Opt-In Kanal · Sessiz Saat Kalkanı',
  },
  {
    index: '06.',
    kicker: 'KURUMSAL & FİZİKSEL ALAN',
    title: 'B2B Kurum, Kütüphane Masa Rezervasyonu & QR/RFID Turnike',
    description:
      'Dershane şubeleri, çalışma kütüphanesi salonları, USB RFID/NFC veya kamera QR danışma kiosk terminali ve %0 komisyonlu yerel kaynak vitrini tek SaaS platformunda buluşur.',
    metricLabel: 'orgId İzolasyonu · Canlı Kiosk',
  },
];

export const SHOWCASE_MODEL_CARDS: ReadonlyArray<ShowcaseModelCard> = [
  {
    id: 'student-free',
    audience: 'Öğrenci Temel',
    priceHeadline: '0 TL / Ücretsiz',
    priceSubtext: 'Temel akademik araçlar her öğrenciye kalıcı olarak ücretsiz',
    description:
      'Kendi başına sistemli çalışmak veya bir koç/kurumla bağlanmak isteyen tüm LGS, TYT, AYT ve KPSS öğrencileri için.',
    featured: true,
    features: [
      'Haftalık çalışma programı & Master Kitap konu takibi',
      'Deneme sonuçları, 6 kök neden analizi & net grafikleri',
      'Pomodoro, Sınav Metronomu & kişilik analiz envanterleri',
      'Temel ON Asistan AI kotası, soru kasası & yerel keşif',
    ],
    ctaLabel: 'Ücretsiz Hesap Oluştur',
    ctaPath: '/kayit',
  },
  {
    id: 'coach-tutor',
    audience: 'Bağımsız Koç & Özel Ders',
    priceHeadline: '28 Günlük Ön Ödemeli',
    priceSubtext: '%0 komisyonlu kişisel cari defter dahil',
    description:
      'Bağımsız sınav koçları ve branş özel ders öğretmenleri için öngörülebilir, tahsilat ve takvim karmaşasından arınmış çalışma modeli.',
    features: [
      'Hibrit öğrenci portföyü & taslak/yayın haftalık program',
      'ON Asistan Copilot ile insan onaylı plan ve rapor taslakları',
      'Tek İnsan = Tek Takvim çakışmasız seans planlama',
      'PDF veli karnesi, maskeli ön sohbet & kişisel cari defter',
    ],
    ctaLabel: 'Eğitmen Olarak Başla',
    ctaPath: '/kayit',
  },
  {
    id: 'parent-free',
    audience: 'Veli Şeffaf Gözlem',
    priceHeadline: 'Ücretsiz & KVKK Onaylı',
    priceSubtext: 'Öğrenci daveti ve açık rıza doğrulamasıyla aktifleşir',
    description:
      'Öğrencisinin akademik ilerlemesini, devam durumunu ve koç değerlendirmelerini güvenle takip etmek isteyen veliler için.',
    features: [
      'Tek hesapta çoklu çocuk seçici ve özet kartları',
      'Salt-okunur çalışma programı, hedefler ve deneme grafikleri',
      'Haftalık/dönemsel PDF koçluk raporlarına doğrudan erişim',
      'Anlık turnike giriş/çıkış ve WhatsApp/e-posta bildirimleri',
    ],
    ctaLabel: 'Veli Hesabı Oluştur',
    ctaPath: '/kayit',
  },
  {
    id: 'b2b-package',
    audience: 'Kurum, Kütüphane, Yayıncı & Mağaza',
    priceHeadline: 'Sabit Aylık Kota Paketi',
    priceSubtext: 'Şube, öğrenci veya masa kapasitesine göre ölçeklenir',
    description:
      'Dershaneler, kolejler, çalışma kütüphaneleri, yayınevleri ve kırtasiye mağazaları için tam izole B2B çözüm paketi.',
    features: [
      'Çok kiracılı yönetim (orgId) ve Anti-Poaching kadro koruması',
      'Toplu CSV deneme girişi & kurumsal sponsorlu AI kota havuzu',
      'Kütüphane masa rezervasyonu ve QR / RFID / NFC turnike ekranı',
      'Master Katalog, anonim kitap analitiği ve %0 komisyonlu dijital vitrin',
    ],
    ctaLabel: 'Kurumsal Başvuru Yap',
    ctaPath: '/kurumsal-basvuru',
  },
];

export const PUBLIC_FAQ_ITEMS: ReadonlyArray<PublicFaqItem> = [
  {
    id: 'student-free-scope',
    question: 'Öğrenciler için hangi akademik araçlar gerçekten ücretsizdir?',
    answer:
      'Haftalık çalışma planı oluşturma, Master Katalog kitap konu takibi, deneme sonuçları ve 6 kök neden analizi, Pomodoro ve Sınav Metronomu, kişilik analiz envanterleri, temel ON Asistan AI kotası ile yerel kütüphane/etkinlik keşfi tüm öğrenciler için %100 ücretsizdir.',
  },
  {
    id: 'prepaid-28-day-wallet',
    question: 'Bağımsız koçlukta 28 günlük ön ödemeli sistem ve dondurma kuralı nasıl işler?',
    answer:
      'Bağımsız koç-öğrenci bağı 28 günlük ön ödemeli dönemler halinde çalışır. Süre bitimine 3 gün kala çok kanallı hatırlatma gönderilir; ek süre sonunda yenileme yapılmazsa öğrencinin hiçbir verisi silinmez, yalnızca koçluk etkileşim modülleri yenileme yapılana kadar salt-okunur kilitlenir.',
  },
  {
    id: 'parent-kvkk-privacy',
    question: 'Veli takibi ve 18 yaş altı öğrenci verileri KVKK kapsamında nasıl korunur?',
    answer:
      'Veli-öğrenci bağlantısı ancak 6698 sayılı KVKK açık rıza onayı doğrulandığında aktifleşir. Veli yalnızca salt-okunur akademik özetleri, PDF raporları ve turnike yoklamalarını görür; iletişim günlüklerinde telefon ve e-posta adresleri otomatik maskelenir.',
  },
  {
    id: 'anti-poaching-shield',
    question: 'Kurumsal kadro için Anti-Poaching koruması ne sağlar?',
    answer:
      'Bir dershane veya kolej kadrosundaki eğitimci ve koçlar kurumun orgId sınırında çalışır. Anti-Poaching kalkanı, kurumsal öğrencilerin izinsiz olarak bağımsız portföylere taşınmasını veya kurum dışı ticari yönlendirme yapılmasını uygulama ve güvenlik kuralları düzeyinde engeller.',
  },
  {
    id: 'on-asistan-security',
    question: 'ON Asistan öğrenci verilerini dış yapay zekâ modelleriyle nasıl güvenle işler?',
    answer:
      'Tüm AI çağrıları yalnızca sunucu tarafı proxy katmanında çalışır. İstek gönderilmeden önce rol/kurum ön filtreli RAG havuzu uygulanır ve kişisel tanımlayıcılar (PII) maskelenir; hiçbir öğrenci veya kurum verisi başka bir kullanıcının bağlamına sızmaz.',
  },
  {
    id: 'turnstile-library-flow',
    question: 'Kütüphane masa rezervasyonu ve turnike QR/RFID sistemi ek yazılım gerektirir mi?',
    answer:
      'Hayır. Danışma terminali doğrudan tarayıcıda çalışır; standart USB RFID/NFC (Keyboard-Wedge) kart okuyucuları ve cihaz kamerasıyla QR kodlarını anlık okur, etkinlik biletlerini doğrular ve KVKK onaylı veliye saniyeler içinde bildirim gönderir.',
  },
  {
    id: 'b2b-onboarding-transition',
    question: 'Dershane, kütüphane veya mağazamız platforma ne kadar sürede geçebilir?',
    answer:
      'Kurumsal Başvuru formunu doldurduğunuzda talebiniz doğrudan Genel Merkez CRM kuyruğuna düşer ve takip kodunuz üretilir. Onaylanan başvurular tek tıkla aktif çok kiracılı kurum ortamına dönüştürülerek şube, sınıf ve kadro tanımlamasına hazır hale gelir.',
  },
  {
    id: 'payment-zero-trust',
    question: 'Platformda ödemeler nasıl çalışır? FocusON Akademi bir pazaryeri midir?',
    answer:
      'Hayır. FocusON Akademi bir pazaryeri veya üçüncü taraflar adına tahsilat yapan aracı hizmet sağlayıcı değildir. PayTR/iyzico çevrimiçi tahsilatı yalnızca FocusON Akademi’nin kendi 1. taraf hizmetlerinde (bağımsız koç 28 günlük sistem cüzdanı, B2B SaaS kota paketleri ile FocusON Akademi resmi kurs ve etkinlikleri) kullanılır. Anlaşmalı mağaza siparişleri, kütüphane masa rezervasyonları ve üçüncü taraf eğitmen/kurum kurs ve etkinliklerinde ödeme doğrudan ilgili işletme veya eğitmenle %0 komisyonla gerçekleşir.',
  },
];
