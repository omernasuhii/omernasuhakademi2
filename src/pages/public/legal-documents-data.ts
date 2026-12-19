// FILE: src/pages/public/legal-documents-data.ts
export type LegalDocumentSlug =
  | '/kvkk'
  | '/gizlilik-politikasi'
  | '/kullanim-kosullari'
  | '/cerez-politikasi';

export interface LegalDocumentSection {
  id: string;
  heading: string;
  paragraphs: ReadonlyArray<string>;
  bullets?: ReadonlyArray<string>;
}

export interface LegalDocumentSpec {
  slug: LegalDocumentSlug;
  tabLabelKey: string;
  eyebrow: string;
  title: string;
  summary: string;
  lastUpdated: string;
  documentCode: string;
  sections: ReadonlyArray<LegalDocumentSection>;
}

export const LEGAL_DOCUMENTS: ReadonlyArray<LegalDocumentSpec> = [
  {
    slug: '/kvkk',
    tabLabelKey: 'publicLegal.navKvkk',
    eyebrow: '6698 SAYILI KANUN KAPSAMINDA AYDINLATMA',
    title: 'Kişisel Verilerin Korunması (KVKK) Aydınlatma Metni',
    summary:
      'Ömer Nasuh Akademi platformunu kullanan öğrenci, veli, eğitim koçu, özel ders öğretmeni, kurum yöneticisi ve adayların kişisel verilerinin işlenme amaçları, açık rıza sınırları ve yasal hakları.',
    lastUpdated: '15 Mart 2026',
    documentCode: 'ONA-KVKK-2026',
    sections: [
      {
        id: 'veri-sorumlusu',
        heading: '1. Veri Sorumlusu ve Kapsam',
        paragraphs: [
          'Ömer Nasuh Akademi eğitim teknolojileri platformu kapsamında işlenen tüm kişisel veriler, 6698 sayılı Kişisel Verilerin Korunması Kanunu (“KVKK”) ve ilgili ikincil mevzuat uyarınca veri sorumlusu sıfatıyla korunur.',
          'Bu metin; web uygulaması, kamusal başvuru formları, eğitim koçluğu, kurum (dershane/kolej), çalışma kütüphanesi, turnike/danışma ve dijital mağaza modüllerindeki veri işleme faaliyetlerini kapsar.',
        ],
      },
      {
        id: 'islenen-veriler',
        heading: '2. İşlenen Kişisel Veri Kategorileri',
        paragraphs: [
          'Yalnızca kullanıcının aktif rolü ve kullandığı modüllerin gerektirdiği asgari veriler işlenir:',
        ],
        bullets: [
          'Kimlik ve İletişim Bilgileri: Ad, soyad, e-posta adresi, telefon numarası, şehir/ilçe bilgisi ve veli-öğrenci eşleştirme kayıtları.',
          'Eğitim ve Gelişim Verileri: Sınav hedefi (LGS, TYT, AYT, KPSS), haftalık çalışma planları, deneme net analizleri, kitap ilerleme kayıtları ve psikometrik envanter yanıtları.',
          'Fiziksel Giriş-Çıkış ve Rezervasyon Kayıtları: Çalışma kütüphanesi masa rezervasyonları, QR/RFID turnike geçiş zaman damgaları ve etkinlik katılım kayıtları.',
          'Başvuru ve Ticari İşlem Kayıtları: Kurumsal CRM ve kariyer başvuru bilgileri, sipariş/fatura özetleri ve denetim kayıtları (kart numarası saklanmaz).',
        ],
      },
      {
        id: 'veli-acik-riza',
        heading: '3. 18 Yaş Altı Öğrenciler ve Veli Açık Rıza Kilidi',
        paragraphs: [
          '18 yaş altı öğrencilerin eğitim verilerinin velisi veya eğitim koçu ile paylaşılması; sistem düzeyinde zorunlu tutulan açık rıza doğrulaması olmadan aktif edilmez.',
          'Psikometrik değerlendirme sonuçları, ON Asistan sohbet kayıtları ve deneme raporları rol bazlı erişim kurallarıyla izole edilir; rıza geri çekildiğinde ilgili paylaşım ekranları anında salt-okunur kilitlenir.',
        ],
      },
      {
        id: 'saklama-ve-imha',
        heading: '4. Veri Saklama Süreleri, Maskeleme ve İmha',
        paragraphs: [
          'Bildirim, iletişim teslimat günlükleri, hata kayıtları ve denetim izleri yasal yükümlülük ve operasyonel güvenlik süreleriyle sınırlı olarak otomatik yaşam süresi (TTL) politikasıyla yönetilir.',
          'İşlem günlüklerinde ve yapay zekâ yönlendirme katmanında telefon numarası, e-posta ve kimlik verileri otomatik olarak maskelenir (PII Redaction). Fiziksel silme taleplerinde yasal saklama zorunluluğu olmayan veriler anonimleştirilir veya imha edilir.',
        ],
      },
      {
        id: 'basvuru-haklari',
        heading: '5. KVKK Madde 11 Kapsamındaki Haklarınız',
        paragraphs: [
          'İlgili kişi olarak veri sorumlusuna başvurarak aşağıdaki haklarınızı her zaman kullanabilirsiniz:',
        ],
        bullets: [
          'Kişisel verilerinizin işlenip işlenmediğini öğrenme ve işlenmişse bilgi talep etme,',
          'İşlenme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme,',
          'Eksik veya yanlış işlenen verilerin düzeltilmesini, şartları oluştuğunda silinmesini veya yok edilmesini isteme,',
          'Açık rızaya dayalı iletişim tercihlerini (WhatsApp, e-posta, web bildirim) profil ayarlarınızdan dilediğiniz an değiştirme veya tamamen kapatma.',
        ],
      },
    ],
  },
  {
    slug: '/gizlilik-politikasi',
    tabLabelKey: 'publicLegal.navPrivacy',
    eyebrow: 'MİMARİ GÜVENLİK VE VERİ İZOLASYONU',
    title: 'Gizlilik ve Veri Güvenliği Politikası',
    summary:
      'Çok kiracılı veri sınırları, sıfır güven (Zero-Trust) sunucu doğrulaması, ödeme güvenliği ve yapay zekâ gizlilik standartlarımız.',
    lastUpdated: '15 Mart 2026',
    documentCode: 'ONA-GIZ-2026',
    sections: [
      {
        id: 'cok-kiracili-izolasyon',
        heading: '1. Çok Kiracılı (Multi-Tenant) Kurumsal İzolasyon',
        paragraphs: [
          'Dershane, kolej, çalışma kütüphanesi, kırtasiye ve yayınevi hesapları katı organizasyon kimliği (orgId) sınırları içinde izole edilir. Bir kurumun öğrenci, kadro, yoklama veya finans verilerine başka bir kurumun erişmesi veritabanı güvenlik kuralları tarafından engellenir.',
          'Kurum içi eğitimciler için tanımlanan anti-poaching koruması, kurumsal öğrenci portföyünün izinsiz dışa aktarılmasını veya kurum dışı ticari yönlendirmesini önler.',
        ],
      },
      {
        id: 'sifir-guven-ve-odeme',
        heading: '2. Sıfır Güven Mimarisi ve Ödeme Güvenliği',
        paragraphs: [
          'Ürün fiyatları, 28 günlük ön ödemeli koçluk bakiyeleri, komisyon oranları, kota kontrolleri ve rol yetkileri yalnızca sunucu tarafında doğrulanır.',
          'Tüm kredi/banka kartı tahsilatları PCI-DSS uyumlu lisanslı ödeme kuruluşları (PayTR / iyzico) üzerinden gerçekleştirilir; kart bilgileri Ömer Nasuh Akademi sunucularında hiçbir zaman işlenmez ve saklanmaz.',
        ],
      },
      {
        id: 'ai-gizlilik',
        heading: '3. Yapay Zekâ (ON Asistan) Veri Gizliliği',
        paragraphs: [
          'ON Asistan istekleri istemciden doğrudan dış yapay zekâ servislerine gönderilmez; sunucu proxy katmanında rol ve kurum bazlı ön filtrelemeden (Pre-Filtered RBAC RAG) geçirilir.',
          'Kullanıcı soruları ve eğitim özetleri kişisel tanımlayıcılardan arındırılarak işlenir; bir öğrencinin veya kurumun verisi başka bir kullanıcının bağlam penceresine dahil edilmez.',
        ],
      },
      {
        id: 'iletisim-gizliligi',
        heading: '4. Çok Kanallı İletişim ve Sessiz Saat İlkesi',
        paragraphs: [
          'WhatsApp, e-posta ve anlık web bildirimleri yalnızca ilgili kullanıcının açık kanal onayı (Opt-In) mevcutsa gönderilir. Tanımlı sessiz saat aralığında (varsayılan 22:00 – 08:00) kritik güvenlik uyarıları dışındaki bildirimler otomatik olarak ertelenir.',
        ],
      },
    ],
  },
  {
    slug: '/kullanim-kosullari',
    tabLabelKey: 'publicLegal.navTerms',
    eyebrow: 'PLATFORM HİZMET ÇERÇEVESİ',
    title: 'Platform Kullanım Koşulları',
    summary:
      'Bireysel ve kurumsal kullanıcıların hesap sorumlulukları, ön ödemeli hizmet döngüleri, fikri mülkiyet ve adil kullanım esasları.',
    lastUpdated: '15 Mart 2026',
    documentCode: 'ONA-KUL-2026',
    sections: [
      {
        id: 'hesap-sorumlulugu',
        heading: '1. Hesap Güvenliği ve Doğru Beyan',
        paragraphs: [
          'Kullanıcılar kayıt sırasında verdikleri bilgilerin doğruluğundan ve oturum erişim bilgilerinin gizliliğinden sorumludur. Hesapların üçüncü kişilerle paylaşılması veya yetkisiz otomasyon araçlarıyla taranması yasaktır.',
        ],
      },
      {
        id: 'on-odemeli-hizmet',
        heading: '2. 28 Günlük Ön Ödemeli Koçluk ve Kurumsal Paketler',
        paragraphs: [
          'Bağımsız eğitim koçluğu hizmetleri 28 günlük ön ödemeli dönemler halinde yürütülür. Dönem bitiminde yenileme yapılmaması halinde geçmiş çalışma kayıtları silinmez; yalnızca aktif koçluk etkileşim modülleri yenileme yapılana kadar salt-okunur hale getirilir.',
          'Kurum, kütüphane ve mağaza aboneliklerinde öğrenci/masa/AI kota limitleri ilgili hizmet paketinde belirtilen sınırlar çerçevesinde uygulanır.',
        ],
      },
      {
        id: 'fikri-mulkiyet',
        heading: '3. Fikri Mülkiyet ve İçerik Hakları',
        paragraphs: [
          'Platformda yayıncılar tarafından Master Kataloğa eklenen kitap meta verileri, eğitmenlerin ürettiği video dersler ve yazılım arayüzü ilgili hak sahiplerinin fikri mülkiyetindedir. İzinsiz çoğaltma, ekran kaydı dağıtımı veya ticari yeniden paylaşım hesap askıya alma sebebidir.',
        ],
      },
      {
        id: 'hizmet-surekliligi',
        heading: '4. Hizmet Sürekliliği ve Güncellemeler',
        paragraphs: [
          'Planlı bakım, güvenlik güncellemesi veya mevzuat değişiklikleri kapsamında platform özelliklerinde iyileştirme yapılabilir. Kritik değişiklikler kullanıcı paneli bildirimleri üzerinden önceden duyurulur.',
        ],
      },
    ],
  },
  {
    slug: '/cerez-politikasi',
    tabLabelKey: 'publicLegal.navCookies',
    eyebrow: 'ÇEREZ VE YEREL DEPOLAMA ŞEFFAFLIĞI',
    title: 'Çerez ve Yerel Depolama Politikası',
    summary:
      'Oturum güvenliği, karanlık/aydınlık tema tercihi ve çoklu dil desteği için tarayıcınızda kullanılan zorunlu depolama mekanizmaları.',
    lastUpdated: '15 Mart 2026',
    documentCode: 'ONA-CER-2026',
    sections: [
      {
        id: 'zorunlu-cerezler',
        heading: '1. Kesinlikle Gerekli Oturum ve Güvenlik Çerezleri',
        paragraphs: [
          'Kimlik doğrulama oturumunun sürdürülmesi, CSRF/replay saldırılarının önlenmesi ve çok kiracılı panel geçişlerinin güvenle çalışması için zorunlu oturum belirteçleri kullanılır. Bu belirteçler olmadan oturum arkası paneller çalışamaz.',
        ],
      },
      {
        id: 'tercih-depolama',
        heading: '2. İşlevsel Tercih Depolaması (LocalStorage)',
        paragraphs: [
          'Kullanıcı deneyimini korumak amacıyla yalnızca cihazınızda tutulan ve üçüncü parti reklam ağlarına aktarılmayan hafif tercih kayıtları kullanılır:',
        ],
        bullets: [
          'Tema Tercihi: Seçtiğiniz açık (Light) veya koyu (Dark) görünüm modu.',
          'Dil ve Arayüz Tercihleri: Seçili arayüz dili ve yan menü görünüm durumu.',
          'Davet / Referans Kodu: Kayıt sırasında kullanılan geçici ?ref= yönlendirme kodu.',
        ],
      },
      {
        id: 'reklam-izleme-yok',
        heading: '3. Üçüncü Parti Reklam İzleyicisi Kullanılmaz',
        paragraphs: [
          'Ömer Nasuh Akademi eğitim ortamında özellikle 18 yaş altı öğrencilerin mahremiyetini korumak amacıyla üçüncü parti davranışsal reklam çerezleri veya çapraz site izleme pikselleri kullanmaz.',
        ],
      },
    ],
  },
];

export function resolveLegalDocumentByPath(pathname: string): LegalDocumentSpec {
  const clean = pathname.replace(/\/+$/, '') || '/kvkk';
  return (
    LEGAL_DOCUMENTS.find((doc) => doc.slug === clean) ?? LEGAL_DOCUMENTS[0]
  );
}
