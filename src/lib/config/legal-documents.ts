// FILE: src/lib/config/legal-documents.ts

export type LegalDocumentSlug =
  | 'kvkk-aydinlatma'
  | 'gizlilik-politikasi'
  | 'kullanim-kosullari'
  | 'mesafeli-satis-iade'
  | 'cerez-politikasi';

export interface LegalDocumentSection {
  id: string;
  heading: string;
  paragraphs: ReadonlyArray<string>;
  bullets?: ReadonlyArray<string>;
}

export interface LegalDocumentDefinition {
  slug: LegalDocumentSlug;
  shortTitle: string;
  title: string;
  version: string;
  lastUpdatedIso: string;
  lastUpdatedDisplay: string;
  summary: string;
  sections: ReadonlyArray<LegalDocumentSection>;
}

export const LEGAL_DOCUMENTS: ReadonlyArray<LegalDocumentDefinition> = [
  {
    slug: 'kvkk-aydinlatma',
    shortTitle: 'KVKK Aydınlatma Metni',
    title: '6698 Sayılı KVKK Aydınlatma Metni',
    version: 'v2.1',
    lastUpdatedIso: '2026-03-15',
    lastUpdatedDisplay: '15 Mart 2026',
    summary:
      'FocusON Akademi platformunu kullanan öğrenci, veli, bağımsız koç, özel ders öğretmeni, kurum yöneticisi ve başvuru sahiplerinin kişisel verilerinin 6698 sayılı Kanun uyarınca işlenme esasları.',
    sections: [
      {
        id: 'veri-sorumlusu',
        heading: '1. Veri Sorumlusu ve Kapsam',
        paragraphs: [
          'FocusON Akademi (Aksaray / Türkiye) veri sorumlusu sıfatıyla; web uygulaması, kamusal başvuru formları, eğitim koçluğu, kurum (dershane/kolej), çalışma kütüphanesi, danışma/turnike ve dijital mağaza modüllerinde işlenen tüm kişisel verileri 6698 sayılı Kişisel Verilerin Korunması Kanunu (“KVKK”) uyarınca korur.',
        ],
      },
      {
        id: 'veri-kategorileri',
        heading: '2. İşlenen Kişisel Veri Kategorileri',
        paragraphs: [
          'Veri minimizasyonu ilkesi gereği yalnızca aktif rol ve kullanılan modüllerin zorunlu kıldığı veriler işlenir:',
        ],
        bullets: [
          'Kimlik ve İletişim Verileri: Ad, soyad, e-posta, telefon numarası, şehir/ilçe ve veli-öğrenci eşleştirme bilgisi.',
          'Akademik ve Gelişim Verileri: Sınav hedefi (LGS, TYT, AYT, KPSS), haftalık çalışma programları, deneme net analizleri, kitap konu ilerlemesi ve psikometrik envanter yanıtları.',
          'Fiziksel Geçiş ve Rezervasyon Kayıtları: Çalışma kütüphanesi masa rezervasyonları, QR/RFID/NFC turnike geçiş zaman damgaları ve etkinlik katılım kayıtları.',
          'Başvuru ve İşlem Verileri: Kurumsal CRM/İK başvuru kayıtları, sipariş özetleri ve denetim izleri (kredi kartı verisi işlenmez ve saklanmaz).',
        ],
      },
      {
        id: 'veli-acik-riza',
        heading: '3. Çocuk Verisi Hassasiyeti ve Veli Açık Rıza Kilidi',
        paragraphs: [
          '18 yaş altı öğrencilerin eğitim ve devam verilerinin velisi veya eğitim koçu ile paylaşılması, sistem düzeyinde zorunlu tutulan açık rıza doğrulaması (`family_links.kvkkConsent`) tamamlanmadan aktif edilmez.',
          'Açık rıza geri çekildiğinde veli gözlem ve bildirim ekranları anında salt-okunur kilitlenir; psikometrik envanterler ve ON Asistan sohbet kayıtları katı rol bazlı izolasyon altında korunur.',
        ],
      },
      {
        id: 'saklama-soft-delete',
        heading: '4. Saklama Süreleri, Soft-Delete ve İmha',
        paragraphs: [
          'İş kayıtlarında veri bütünlüğü ve yasal denetim gereği fiziksel silme yerine geri yüklenebilir pasifleştirme (soft-delete) uygulanır; bildirim, iletişim teslimat logları ve hata kayıtları otomatik yaşam süresi (TTL) politikasıyla periyodik olarak temizlenir.',
          'Yasal saklama süresi dolan veya silme talebi onaylanan kişisel veriler anonimleştirilir ya da güvenli biçimde imha edilir.',
        ],
      },
      {
        id: 'madde-11-haklari',
        heading: '5. KVKK Madde 11 Kapsamındaki Haklarınız',
        paragraphs: [
          'İlgili kişi olarak veri sorumlusuna başvurarak aşağıdaki hakları her zaman kullanabilirsiniz:',
        ],
        bullets: [
          'Kişisel verilerinizin işlenip işlenmediğini öğrenme ve işlenmişse buna ilişkin bilgi talep etme,',
          'Verilerin işlenme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme,',
          'Eksik veya yanlış işlenen verilerin düzeltilmesini, şartları oluştuğunda silinmesini veya yok edilmesini isteme,',
          'WhatsApp, e-posta ve web bildirim tercihlerini profil ayarlarınızdan dilediğiniz an değiştirebilme veya iptal edebilme.',
        ],
      },
    ],
  },
  {
    slug: 'gizlilik-politikasi',
    shortTitle: 'Gizlilik Politikası',
    title: 'Gizlilik ve Veri Güvenliği Politikası',
    version: 'v2.1',
    lastUpdatedIso: '2026-03-15',
    lastUpdatedDisplay: '15 Mart 2026',
    summary:
      'Zero-Trust sunucu güvenliği, çok kiracılı kurum izolasyonu, ON Asistan AI/RAG PII maskeleme standartları ve isteğe bağlı Google API sınırlı kapsamları.',
    sections: [
      {
        id: 'zero-trust-mimari',
        heading: '1. Zero-Trust Güvenlik ve Çok Kiracılı İzolasyon',
        paragraphs: [
          'FocusON Akademi’de 1. taraf platform tahsilatları, 28 günlük koçluk cüzdan bakiyesi, stok takibi ve rol yetkileri yalnızca sunucu tarafında doğrulanır. Kurumsal (B2B) hesapların tüm kayıtları katı `orgId` sınırıyla izole edilir.',
          'Korumalı paneller arama motoru indekslemesine kapatılır (`noindex, nofollow`) ve kamusal sayfalardan korumalı veritabanı koleksiyonlarına hiçbir sorgu yapılmaz.',
        ],
      },
      {
        id: 'ai-rag-pii',
        heading: '2. ON Asistan AI/RAG PII Maskeleme',
        paragraphs: [
          'Yapay zekâ destekli soru çözümü, koç Copilot ve deneme özetleme akışları yalnızca sunucu proxy üzerinden, rol ve kurum ön filtreli RAG havuzuyla yürütülür.',
          'Dış modele iletilen istemlerden telefon, e-posta, kimlik numarası ve hassas kişisel belirteçler otomatik olarak ayıklanır (PII Sanitization). Hiçbir kullanıcının verisi diğer kullanıcıların bağlamına dahil edilmez.',
        ],
      },
      {
        id: 'google-api-kapsamlari',
        heading: '3. İsteğe Bağlı Google Workspace API Sınırlı Kapsamları',
        paragraphs: [
          'Kullanıcı dilerse haftalık görevlerini Google Tasks’a veya randevularını Google Takvim’e aktarmak için isteğe bağlı Google entegrasyonunu açabilir. Bu entegrasyon yalnızca kullanıcının açık onayıyla, asgari kapsamda ve istemci tarafı OAuth akışıyla çalışır; Google verileri reklam veya profil çıkarma amacıyla asla üçüncü taraflarla paylaşılmaz.',
        ],
      },
      {
        id: 'ucuncu-taraf-sinirlari',
        heading: '4. Üçüncü Taraf Paylaşım Sınırları',
        paragraphs: [
          'Kişisel veriler hiçbir koşulda veri simsarlarına veya reklam ağlarına satılmaz. Yalnızca hizmetin ifası için zorunlu olan lisanslı ödeme kuruluşları (PayTR/iyzico) ve kullanıcının açık kanal onayı verdiği bildirim sağlayıcılarıyla asgari veri aktarımı yapılır.',
        ],
      },
    ],
  },
  {
    slug: 'kullanim-kosullari',
    shortTitle: 'Kullanım Koşulları',
    title: 'Platform Kullanım Koşulları',
    version: 'v2.1',
    lastUpdatedIso: '2026-03-15',
    lastUpdatedDisplay: '15 Mart 2026',
    summary:
      '8 panelli ekosistem rolleri, %100 ücretsiz öğrenci temel araçları, 28 günlük ön ödemeli koçluk döngüsü, Anti-Poaching kuralı ve fikri mülkiyet hakları.',
    sections: [
      {
        id: 'roller-ve-hesaplar',
        heading: '1. Roller, Hesap Güvenliği ve Ücretsiz Öğrenci Katmanı',
        paragraphs: [
          'Kullanıcılar öğrenci, veli, bağımsız koç, özel ders öğretmeni veya onaylı kurumsal yönetici olarak hesap oluşturabilir. Öğrenciler için haftalık plan, kitap takibi, deneme analizi, odak araçları ve temel ON Asistan kotası kalıcı olarak ücretsiz sunulur.',
          'Hesap erişim bilgilerinin gizliliği kullanıcının sorumluluğundadır; yetkisiz otomasyon, veri kazıma veya hesap paylaşımı yasaktır.',
        ],
      },
      {
        id: 'kocluk-donemi-dondurma',
        heading: '2. 28 Günlük Ön Ödemeli Koçluk ve Dondurma Kuralı',
        paragraphs: [
          'Bağımsız koçluk hizmeti 28 günlük ön ödemeli dönemlerle yürütülür. Dönem bitiminde yenileme yapılmaması halinde öğrencinin geçmiş çalışma, deneme ve kitap kayıtları silinmez; yalnızca koçluk etkileşim modülleri yenileme tamamlanana kadar salt-okunur dondurulur.',
        ],
      },
      {
        id: 'anti-poaching-kurali',
        heading: '3. Kurumsal Kadro ve Anti-Poaching Politikası',
        paragraphs: [
          'Bir kurum (dershane/kolej) bünyesinde görev alan eğitimci ve koçlar, kurumun öğrenci portföyünü kurumun yazılı izni olmadan bağımsız ticari kanallara aktaramaz. Platform bu kuralı teknik düzeyde Anti-Poaching kalkanıyla destekler.',
        ],
      },
      {
        id: 'fikri-mulkiyet',
        heading: '4. Fikri Mülkiyet ve İçerik Hakları',
        paragraphs: [
          'Master Katalog kitap meta verileri ilgili yayınevlerinin, dijital video eğitimler ilgili eğitmenlerin, yazılım mimarisi ve arayüz bileşenleri FocusON Akademi’nin fikri mülkiyetindedir. İzinsiz çoğaltma ve dağıtım yasaktır.',
        ],
      },
      {
        id: 'dijital-vitrin-ve-saas-modeli',
        heading: '5. SaaS & Dijital Vitrin İş Modeli (Sıfır Pazaryeri Aracılığı)',
        paragraphs: [
          'FocusON Akademi bir pazaryeri veya üçüncü taraflar adına ödeme tahsil eden aracı hizmet sağlayıcı değildir. Platformda çevrimiçi kart tahsilatı yalnızca FocusON Akademi’nin doğrudan sunduğu 1. taraf hizmetler (bağımsız koç sistem cüzdanı, B2B SaaS abonelik paketleri ve FocusON Akademi resmi kurs/etkinlikleri) için yapılır.',
          'Anlaşmalı kırtasiye/mağaza vitrin siparişleri, özel çalışma kütüphanesi masa rezervasyonları ile üçüncü taraf eğitmen ve kurumların ücretli kurs/etkinliklerinde bedel tahsilatı ve faturalandırma doğrudan kullanıcı ile ilgili üçüncü taraf işletme veya eğitmen arasında yürütülür; FocusON Akademi komisyon almaz ve ödeme emanetinde bulunmaz.',
        ],
      },
    ],
  },
  {
    slug: 'mesafeli-satis-iade',
    shortTitle: 'Mesafeli Satış ve İade',
    title: 'Mesafeli Satış ve İptal / İade Politikası',
    version: 'v2.2',
    lastUpdatedIso: '2026-04-01',
    lastUpdatedDisplay: '1 Nisan 2026',
    summary:
      '6502 sayılı Kanun kapsamında FocusON Akademi’nin 1. taraf dijital hizmet ve yazılım aboneliklerine ilişkin PayTR/iyzico tahsilat, iptal/iade esasları ile 3. taraf dijital vitrin sınırları.',
    sections: [
      {
        id: 'odeme-altyapisi',
        heading: '1. Yalnızca 1. Taraf Hizmetler İçin Güvenli Ödeme Kapsamı',
        paragraphs: [
          'Platform üzerindeki lisanslı ödeme kuruluşları (PayTR / iyzico) aracılığıyla yapılan 3D Secure çevrimiçi tahsilatlar yalnızca FocusON Akademi’nin kendi sunduğu 4 hizmet kalemini kapsar: (i) Bağımsız koç 28 günlük ön ödemeli sistem cüzdanı yüklemeleri, (ii) B2B kurum/kütüphane/mağaza/yayıncı/eğitmen SaaS ve kota abonelikleri, (iii) FocusON Akademi (Genel Merkez) tarafından açılan resmi online eğitimler ve (iv) FocusON Akademi resmi etkinlik biletleri.',
          'Ödeme onayı sunucu tarafında kriptografik HMAC-SHA256 imza doğrulamasıyla idempotent biçimde işlendikten sonra ilgili 1. taraf hak veya dijital bilet aktifleşir.',
        ],
      },
      {
        id: 'ucuncu-taraf-vitrin-siniri',
        heading: '2. Üçüncü Taraf Dijital Vitrin İşlemleri (Mağaza, Kütüphane ve Bağımsız Eğitmenler)',
        paragraphs: [
          'FocusON Akademi bir pazaryeri değildir; anlaşmalı kırtasiye/kitap mağazalarının vitrin sipariş talepleri (kapıda ödeme / mağazada ödeme), özel çalışma kütüphanelerinin masa rezervasyonları (mekanda ödeme) ve üçüncü taraf eğitmen/kurumların ücretli kurs veya etkinlikleri için FocusON Akademi üzerinden çevrimiçi kart tahsilatı yapılmaz ve komisyon kesilmez.',
          'Bu işlemlerde satış sözleşmesi, faturalandırma, teslimat, 6502 sayılı Kanun kapsamındaki 14 günlük cayma hakkı ve iade süreçleri doğrudan alıcı ile ilgili satıcı mağaza, kütüphane veya eğitmen arasında yürütülür.',
        ],
      },
      {
        id: 'dijital-hizmet-kosullari',
        heading: '3. 1. Taraf Dijital Kurslar, Koçluk Cüzdanı ve SaaS Aboneliklerinde İade',
        paragraphs: [
          'FocusON Akademi’den doğrudan satın alınan dijital video eğitimler, etkinlik biletleri, 28 günlük koçluk cüzdan bakiyesi ve B2B SaaS aboneliklerinde; tüketicinin ön bilgilendirme onayıyla anında ifasına başlanan dijital içerikler için yasal istisnalar saklı kalmak kaydıyla, teknik kusur, mükerrer tahsilat veya hiç kullanılmamış bakiye/bilet durumlarında 14 gün içinde destek talebiyle ödeme yapılan karta iade sağlanır.',
        ],
      },
    ],
  },
  {
    slug: 'cerez-politikasi',
    shortTitle: 'Çerez Politikası',
    title: 'Çerez (Cookie) ve Yerel Depolama Politikası',
    version: 'v2.1',
    lastUpdatedIso: '2026-03-15',
    lastUpdatedDisplay: '15 Mart 2026',
    summary:
      'Yalnızca oturum güvenliği, karanlık/aydınlık tema ve dil tercihleri için kullanılan zorunlu depolama mekanizmaları; üçüncü taraf reklam izleyicisi kullanılmaz.',
    sections: [
      {
        id: 'zorunlu-cerezler',
        heading: '1. Kesinlikle Gerekli Oturum ve Güvenlik Çerezleri',
        paragraphs: [
          'Kullanıcı oturumunun güvenle sürdürülmesi, kimlik doğrulama belirteçlerinin yenilenmesi ve çok kiracılı panel geçişlerinin hatasız çalışması için zorunlu oturum çerezleri kullanılır.',
        ],
      },
      {
        id: 'yerel-tercihler',
        heading: '2. İşlevsel Tercih Depolaması (LocalStorage)',
        paragraphs: [
          'Aşağıdaki hafif tercih kayıtları yalnızca cihazınızda tutulur ve dış reklam ağlarına aktarılmaz:',
        ],
        bullets: [
          'ui_theme_preference: Seçtiğiniz açık (Light) veya koyu (Dark) tema modu.',
          'focuson_cookie_consent_v1: Çerez tercih bandı seçiminiz.',
          'Geçici davet/referans kodu (?ref=): Kayıt sırasında doğru eşleştirme için kısa süreli saklama.',
        ],
      },
      {
        id: 'ucuncu-taraf-yok',
        heading: '3. Üçüncü Taraf Reklam İzleyicisi Kullanılmaz',
        paragraphs: [
          'FocusON Akademi, öğrenci mahremiyetini korumak amacıyla üçüncü taraf davranışsal reklam çerezleri, Google Analytics veya Meta Pixel gibi çapraz site izleme betikleri yüklemez.',
        ],
      },
    ],
  },
];

export const LEGACY_LEGAL_SHORTCUTS: Record<string, LegalDocumentSlug> = {
  '/kvkk': 'kvkk-aydinlatma',
  '/gizlilik-politikasi': 'gizlilik-politikasi',
  '/kullanim-kosullari': 'kullanim-kosullari',
  '/mesafeli-satis-iade': 'mesafeli-satis-iade',
  '/cerez-politikasi': 'cerez-politikasi',
};

export function findLegalDocumentBySlug(
  slug: string | undefined
): LegalDocumentDefinition | null {
  if (!slug) {
    return null;
  }
  const normalized = slug.trim().toLowerCase();
  return (
    LEGAL_DOCUMENTS.find((doc) => doc.slug === normalized) ?? null
  );
}
