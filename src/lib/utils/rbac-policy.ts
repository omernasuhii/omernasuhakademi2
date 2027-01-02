// FILE: src/lib/utils/rbac-policy.ts
/**
 * Faz 6.14 — Eylem Bazlı Yönetim / Personel RBAC ve Global Modül Aç/Kapa (Feature Flags) Saf Motoru
 *
 * Mimari Kurallar:
 * - Son kullanıcı rolleri (student, parent, coach, private_tutor, publisher, store_admin)
 *   çapraz-panel sayfa izin matrisinde YER ALMAZ.
 * - Yalnızca ekip delegasyonu gerektiren HQ (6 alt rol) ve Kurum İçi Personel (3 alt rol)
 *   atomik eylem anahtarlarıyla (permissionKey) yönetilir.
 * - super_admin daima tam yetkili (*) ve kilitlidir.
 */

export type StaffRoleScope = 'hq' | 'institution';

export const STAFF_ROLE_IDS = {
  // Genel Merkez (HQ) Alt Rolleri (6)
  SUPER_ADMIN: 'super_admin',
  HQ_ADMIN: 'hq_admin',
  CURRICULUM_EDITOR: 'curriculum_editor',
  CRM_OPERATIONS: 'crm_operations',
  FINANCE_SPECIALIST: 'finance_specialist',
  SUPPORT_MODERATOR: 'support_moderator',
  // Kurum İçi Personel Alt Rolleri (3)
  INSTITUTION_ADMIN: 'institution_admin',
  EXAM_COORDINATOR: 'exam_coordinator',
  TURNSTILE_DESK: 'turnstile_desk',
} as const;

export type StaffRoleId = (typeof STAFF_ROLE_IDS)[keyof typeof STAFF_ROLE_IDS];

export const END_USER_EXCLUDED_ROLE_IDS = [
  'student',
  'parent',
  'coach',
  'private_tutor',
  'publisher',
  'store_admin',
  'library_admin',
  'demo_user',
] as const;

export type EndUserExcludedRoleId = (typeof END_USER_EXCLUDED_ROLE_IDS)[number];

export interface StaffPermissionDefinition {
  key: string;
  label: string;
  description: string;
  scopes: readonly StaffRoleScope[];
}

export interface StaffPermissionGroup {
  groupKey:
    | 'academic_catalog'
    | 'crm_hr_coaches'
    | 'finance_wallet'
    | 'comms_support'
    | 'institution_ops'
    | 'system_security';
  label: string;
  description: string;
  scopes: readonly StaffRoleScope[];
  permissions: readonly StaffPermissionDefinition[];
}

export const STAFF_PERMISSION_GROUPS: readonly StaffPermissionGroup[] = [
  {
    groupKey: 'academic_catalog',
    label: 'Akademik & Katalog',
    description: 'Müfredat ağacı, sınav soru matrisi, test motoru ve kaynak katalog onayları.',
    scopes: ['hq'],
    permissions: [
      {
        key: 'curriculum.manage',
        label: 'Müfredat & Sınav Matrisi Yönetimi',
        description: 'Kademe, ders-soru matrisi, konu ağacı ve akademik takvimi düzenleyebilir.',
        scopes: ['hq'],
      },
      {
        key: 'catalog.approve',
        label: 'Master Katalog Onayı',
        description: 'Yayıncı ve kırtasiyelerden gelen master kitap önerilerini onaylayabilir.',
        scopes: ['hq'],
      },
      {
        key: 'assessments.manage',
        label: 'Dinamik Test & Kişilik Motoru',
        description: 'Psikometrik envanter, öğrenme stili ve ÇABA şablonlarını düzenleyebilir.',
        scopes: ['hq'],
      },
    ],
  },
  {
    groupKey: 'crm_hr_coaches',
    label: 'CRM, İK & Koç Onayları',
    description: 'Eğitimci başvuru doğrulaması, B2B aday takibi ve kurum dönüştürme işlemleri.',
    scopes: ['hq'],
    permissions: [
      {
        key: 'coaches.approve',
        label: 'Koç & Eğitimci Başvuru Onayı',
        description: 'Yeni koç ve özel ders öğretmeni başvurularını onaylayabilir veya reddedebilir.',
        scopes: ['hq'],
      },
      {
        key: 'crm.manage_leads',
        label: 'CRM Aday & Satış Hunisi Yönetimi',
        description: 'B2B kurum ve öğrenci aday kayıtlarını takip edip aşama güncelleyebilir.',
        scopes: ['hq'],
      },
      {
        key: 'crm.convert_to_org',
        label: 'Adayı Aktif Kuruma Dönüştürme',
        description: 'Onaylanan B2B kurum adayını atomik olarak aktif deneme kurumuna çevirebilir.',
        scopes: ['hq'],
      },
      {
        key: 'hr.manage_applications',
        label: 'İK & Kariyer Başvuru Yönetimi',
        description: 'Kariyer ve eğitmen başvurularında mülakat puanı ve durum geçişi yapabilir.',
        scopes: ['hq'],
      },
    ],
  },
  {
    groupKey: 'finance_wallet',
    label: 'Finans & Cüzdan',
    description: 'Gelir defteri izleme, koç sistem bakiyesi yükleme, kupon ve finansal dışa aktarım.',
    scopes: ['hq', 'institution'],
    permissions: [
      {
        key: 'finance.view_ledger',
        label: 'Finans & Cüzdan Defterini Görüntüleme',
        description: 'Cüzdan hareketlerini, abonelik cirolarını ve sipariş özetlerini izleyebilir.',
        scopes: ['hq'],
      },
      {
        key: 'finance.deposit_coach_balance',
        label: 'Koç Sistem Bakiyesi Yükleme',
        description: 'Koç cüzdanına manuel nakit veya bonus sistem bakiyesi yükleyebilir.',
        scopes: ['hq'],
      },
      {
        key: 'finance.manage_coupons',
        label: 'Kupon & Kampanya Yönetimi',
        description: 'İndirim kuponları ve platform kampanya kurallarını oluşturup düzenleyebilir.',
        scopes: ['hq'],
      },
      {
        key: 'reports.export_csv',
        label: 'Rapor & CSV Dışa Aktarma',
        description: 'Finans, CRM ve ölçme-değerlendirme tablolarını CSV formatında indirebilir.',
        scopes: ['hq', 'institution'],
      },
    ],
  },
  {
    groupKey: 'comms_support',
    label: 'İletişim & Destek',
    description: 'Bildirim şablonları, gelen kutusu, çoklu dil metinleri ve destek talepleri.',
    scopes: ['hq'],
    permissions: [
      {
        key: 'comms.manage_templates',
        label: 'İletişim & Bildirim Şablonları',
        description: 'E-posta, WhatsApp ve sistem bildirim şablonlarını düzenleyebilir.',
        scopes: ['hq'],
      },
      {
        key: 'support.manage_tickets',
        label: 'Gelen Kutusu & Destek Moderasyonu',
        description: 'İletişim mesajlarını, duyuruları ve destek taleplerini yönetebilir.',
        scopes: ['hq'],
      },
      {
        key: 'content.manage_media_i18n',
        label: 'Medya, i18n & Pazarlama Stüdyosu',
        description: 'Canlı çeviri sözlükleri, medya arşivi ve kampanya metinlerini düzenleyebilir.',
        scopes: ['hq'],
      },
    ],
  },
  {
    groupKey: 'institution_ops',
    label: 'Kurum İçi Operasyon',
    description: 'Şube/sınıf, öğrenci havuzu, toplu CSV deneme karnesi ve turnike/danışma işlemleri.',
    scopes: ['institution'],
    permissions: [
      {
        key: 'org.manage_students',
        label: 'Kurum Öğrenci & Koç Atama Yönetimi',
        description: 'Kurum öğrenci havuzu, sınıf dağılımı ve kurum içi koç eşleşmelerini yönetebilir.',
        scopes: ['institution'],
      },
      {
        key: 'org.manage_staff',
        label: 'Kurum Personel & Ayar Yönetimi',
        description: 'Kurum içi personel rollerini, dış koçluk kodunu ve kurum ayarlarını düzenleyebilir.',
        scopes: ['institution'],
      },
      {
        key: 'org.bulk_exams_csv',
        label: 'Toplu CSV Deneme & Karne Yükleme',
        description: 'Kurum geneli toplu CSV deneme sonuçlarını içe aktarıp kampüs karnesi üretebilir.',
        scopes: ['institution'],
      },
      {
        key: 'org.manage_turnstile',
        label: 'Danışma & Turnike Geçiş Kontrolü',
        description: 'Canlı geçiş terminali, yoklama, ziyaretçi defteri ve bilet kontrolünü kullanabilir.',
        scopes: ['institution'],
      },
    ],
  },
  {
    groupKey: 'system_security',
    label: 'Sistem & Güvenlik',
    description: 'Personel rol matrisi, platform modül anahtarları, sistem ayarları ve denetim logları.',
    scopes: ['hq'],
    permissions: [
      {
        key: 'system.manage_roles',
        label: 'Personel Alt Rolleri & Yetki Yönetimi',
        description: 'HQ ve kurum içi personel rollerinin eylem yetkilerini güncelleyebilir.',
        scopes: ['hq'],
      },
      {
        key: 'system.manage_module_flags',
        label: 'Global Modül Aç / Kapa Kontrolü',
        description: 'Platform modüllerini tüm kullanıcılar için açabilir veya bakıma alabilir.',
        scopes: ['hq'],
      },
      {
        key: 'system.manage_settings',
        label: 'Sistem Ayarları, AI/RAG & Denetim Logları',
        description: 'Merkezi iş kuralları, RAG indeks yönetimi ve güvenlik/hata loglarına erişebilir.',
        scopes: ['hq'],
      },
      {
        key: 'system.view_error_logs',
        label: 'Sistem Hata Günlüklerini Görüntüleme',
        description: 'Sistem hata günlüklerini görüntüleyebilir ve durum güncelleyebilir.',
        scopes: ['hq'],
      },
    ],
  },
];

export const ALL_STAFF_PERMISSION_KEYS: readonly string[] = STAFF_PERMISSION_GROUPS.flatMap(
  (group) => group.permissions.map((perm) => perm.key)
);

export const STAFF_PERMISSION_KEY_SET: ReadonlySet<string> = new Set(
  ALL_STAFF_PERMISSION_KEYS
);

export interface StaffRoleMeta {
  roleId: StaffRoleId;
  label: string;
  description: string;
  scope: StaffRoleScope;
  immutable: boolean;
  defaultPanels: readonly string[];
  defaultRoutes: readonly string[];
  hierarchyLevel: number;
}

export const STAFF_ROLE_CATALOG: readonly StaffRoleMeta[] = [
  {
    roleId: STAFF_ROLE_IDS.SUPER_ADMIN,
    label: 'Süper Yönetici',
    description: 'Değiştirilemez tam sistem yetkisi. Tüm eylem ve modül kontrolleri her zaman açıktır.',
    scope: 'hq',
    immutable: true,
    defaultPanels: ['*'],
    defaultRoutes: ['*'],
    hierarchyLevel: 100,
  },
  {
    roleId: STAFF_ROLE_IDS.HQ_ADMIN,
    label: 'Genel Merkez Operasyon',
    description: 'Ekosistem operasyonları, kurum dönüşümü, onaylar ve finansal izleme yönetimi.',
    scope: 'hq',
    immutable: false,
    defaultPanels: ['admin', 'hq'],
    defaultRoutes: ['/yonetici/*', '/genel-merkez/*'],
    hierarchyLevel: 90,
  },
  {
    roleId: STAFF_ROLE_IDS.CURRICULUM_EDITOR,
    label: 'Müfredat & Katalog Onay',
    description: 'Müfredat ağacı, sınav soru matrisi, dinamik test motoru ve master kitap onayı.',
    scope: 'hq',
    immutable: false,
    defaultPanels: ['admin'],
    defaultRoutes: [
      '/yonetici/ozet',
      '/yonetici/mufredat-katalog',
      '/yonetici/kaynak-takibi',
      '/yonetici/dinamik-test-motoru',
    ],
    hierarchyLevel: 75,
  },
  {
    roleId: STAFF_ROLE_IDS.CRM_OPERATIONS,
    label: 'CRM, İK & Koç Onay',
    description: 'B2B aday hunisi, kuruma dönüştürme, İK başvuruları ve yeni koç/eğitmen doğrulama.',
    scope: 'hq',
    immutable: false,
    defaultPanels: ['admin', 'hq'],
    defaultRoutes: [
      '/yonetici/ozet',
      '/yonetici/crm',
      '/yonetici/ik-basvurular',
      '/yonetici/kullanicilar',
      '/genel-merkez/ozet',
      '/genel-merkez/kurumlar',
      '/genel-merkez/risk-buyume',
    ],
    hierarchyLevel: 75,
  },
  {
    roleId: STAFF_ROLE_IDS.FINANCE_SPECIALIST,
    label: 'Finans & Cüzdan Uzmanı',
    description: 'Cüzdan hareketleri, koç sistem bakiyesi yükleme, kupon yönetimi ve CSV dışa aktarım.',
    scope: 'hq',
    immutable: false,
    defaultPanels: ['admin', 'hq'],
    defaultRoutes: [
      '/yonetici/ozet',
      '/yonetici/ticaret-finans',
      '/genel-merkez/ozet',
      '/genel-merkez/finans-merkezi',
    ],
    hierarchyLevel: 75,
  },
  {
    roleId: STAFF_ROLE_IDS.SUPPORT_MODERATOR,
    label: 'İletişim & Destek Moderatörü',
    description: 'Bildirim şablonları, gelen kutusu, çoklu dil çevirileri ve kullanıcı destek takibi.',
    scope: 'hq',
    immutable: false,
    defaultPanels: ['admin'],
    defaultRoutes: [
      '/yonetici/ozet',
      '/yonetici/gelen-kutusu',
      '/yonetici/medya-i18n-pazarlama',
    ],
    hierarchyLevel: 70,
  },
  {
    roleId: STAFF_ROLE_IDS.INSTITUTION_ADMIN,
    label: 'Kurum Yöneticisi',
    description: 'Kurum içi öğrenci havuzu, personel yönetimi, toplu CSV deneme ve turnike kontrolü.',
    scope: 'institution',
    immutable: false,
    defaultPanels: ['institution', 'turnstile'],
    defaultRoutes: ['/kurum/*', '/danisma/*'],
    hierarchyLevel: 80,
  },
  {
    roleId: STAFF_ROLE_IDS.EXAM_COORDINATOR,
    label: 'Ölçme-Değerlendirme Koordinatörü',
    description: 'Kurum geneli toplu CSV deneme yükleme, karne üretimi ve rapor dışa aktarımı.',
    scope: 'institution',
    immutable: false,
    defaultPanels: ['institution'],
    defaultRoutes: [
      '/kurum/ozet',
      '/kurum/kampus-karnesi',
      '/kurum/toplu-deneme-karneleri',
      '/kurum/risk-havuzu',
    ],
    hierarchyLevel: 60,
  },
  {
    roleId: STAFF_ROLE_IDS.TURNSTILE_DESK,
    label: 'Danışma & Turnike Görevlisi',
    description: 'Canlı QR/NFC geçiş, gecikme yoklaması, etkinlik bileti ve ziyaretçi defteri yönetimi.',
    scope: 'institution',
    immutable: false,
    defaultPanels: ['turnstile'],
    defaultRoutes: ['/danisma/*'],
    hierarchyLevel: 50,
  },
];

export const DEFAULT_STAFF_ROLE_PERMISSIONS: Record<StaffRoleId, readonly string[]> = {
  [STAFF_ROLE_IDS.SUPER_ADMIN]: ['*'],
  [STAFF_ROLE_IDS.HQ_ADMIN]: [
    'curriculum.manage',
    'catalog.approve',
    'assessments.manage',
    'coaches.approve',
    'crm.manage_leads',
    'crm.convert_to_org',
    'hr.manage_applications',
    'finance.view_ledger',
    'finance.deposit_coach_balance',
    'finance.manage_coupons',
    'reports.export_csv',
    'comms.manage_templates',
    'support.manage_tickets',
    'content.manage_media_i18n',
    'system.manage_settings',
    'system.view_error_logs',
  ],
  [STAFF_ROLE_IDS.CURRICULUM_EDITOR]: [
    'curriculum.manage',
    'catalog.approve',
    'assessments.manage',
  ],
  [STAFF_ROLE_IDS.CRM_OPERATIONS]: [
    'coaches.approve',
    'crm.manage_leads',
    'crm.convert_to_org',
    'hr.manage_applications',
    'reports.export_csv',
  ],
  [STAFF_ROLE_IDS.FINANCE_SPECIALIST]: [
    'finance.view_ledger',
    'finance.deposit_coach_balance',
    'finance.manage_coupons',
    'reports.export_csv',
  ],
  [STAFF_ROLE_IDS.SUPPORT_MODERATOR]: [
    'comms.manage_templates',
    'support.manage_tickets',
    'content.manage_media_i18n',
  ],
  [STAFF_ROLE_IDS.INSTITUTION_ADMIN]: [
    'org.manage_students',
    'org.manage_staff',
    'org.bulk_exams_csv',
    'org.manage_turnstile',
    'reports.export_csv',
  ],
  [STAFF_ROLE_IDS.EXAM_COORDINATOR]: [
    'org.bulk_exams_csv',
    'reports.export_csv',
  ],
  [STAFF_ROLE_IDS.TURNSTILE_DESK]: ['org.manage_turnstile'],
};

export const GLOBAL_MODULE_KEYS = {
  STORE_MARKETPLACE: 'store_marketplace',
  LIBRARY_BOOKING: 'library_booking',
  ONLINE_COURSES: 'online_courses',
  ACADEMY_EVENTS: 'academy_events',
  AI_ASSISTANT: 'ai_assistant',
  AI_QUESTION_VAULT: 'ai_question_vault',
  LOCAL_DISCOVERY: 'local_discovery',
  APPOINTMENT_SYSTEM: 'appointment_system',
  COACHING_WORKSPACE: 'coaching_workspace',
  EXAMS_ANALYSIS: 'exams_analysis',
  TIME_MANAGEMENT: 'time_management',
  PERSONALITY_ASSESSMENTS: 'personality_assessments',
  STUDENT_COMMUNITY: 'student_community',
  COMMUNITY_HUB: 'community_hub',
  STUDENT_ENTITLEMENTS: 'student_entitlements',
  STUDENT_PROFILE: 'student_profile',
  STUDENT_SETTINGS: 'student_settings',
} as const;

export type GlobalModuleKey =
  (typeof GLOBAL_MODULE_KEYS)[keyof typeof GLOBAL_MODULE_KEYS];

export interface GlobalModuleDefinition {
  moduleKey: GlobalModuleKey;
  label: string;
  description: string;
  affectedRoutes: readonly string[];
  defaultEnabled: boolean;
}

export const GLOBAL_MODULE_CATALOG: readonly GlobalModuleDefinition[] = [
  {
    moduleKey: GLOBAL_MODULE_KEYS.STORE_MARKETPLACE,
    label: 'Mağaza & Kırtasiye Pazaryeri',
    description: 'Öğrenci kaynak kitap mağazası, sepet ve kırtasiye mağaza paneli.',
    affectedRoutes: ['/ogrenci/magaza', '/magaza/*'],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.LIBRARY_BOOKING,
    label: 'Kütüphane & Masa Rezervasyonu',
    description: 'Öğrenci çalışma salonu masa rezervasyonu ve kütüphane yönetimi.',
    affectedRoutes: ['/ogrenci/masa-rezervasyonu', '/kutuphane/*'],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.ONLINE_COURSES,
    label: 'Online Eğitimler & Video Dersler',
    description: 'Öğrenci online kurs kataloğu ve ders ilerleme ekranları.',
    affectedRoutes: ['/ogrenci/online-egitimler'],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.ACADEMY_EVENTS,
    label: 'Akademi Etkinlikleri & Seminerler',
    description: 'Öğrenci, koç, kurum etkinlik takvimi ve turnike bilet kabul akışları.',
    affectedRoutes: [
      '/ogrenci/etkinlikler',
      '/koc/etkinlikler',
      '/kurum/etkinlik-yonetimi',
      '/danisma/etkinlik-bilet',
    ],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.AI_ASSISTANT,
    label: 'Yapay Zekâ Asistanı',
    description: 'Öğrenci AI çalışma asistanı, koç ön asistanı, AI sohbet geçmişi ve veli asistanı.',
    affectedRoutes: [
      '/ogrenci/yapay-zeka-asistan',
      '/koc/on-asistan',
      '/koc/ogrenciler/:studentId/ai-sohbetleri',
      '/veli/veli-asistani',
    ],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.AI_QUESTION_VAULT,
    label: 'AI Soru Çözüm & Soru Havuzu',
    description: 'Özel ders soru havuzu ve yayıncı soru stüdyosu ekranları.',
    affectedRoutes: ['/ogretmen/soru-havuzu', '/yayinci/soru-studyosu'],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.LOCAL_DISCOVERY,
    label: 'Yerel Keşif (Koç, Hoca, Kurum)',
    description: 'Öğrenci yerel keşif vitrini ile koçlara gelen keşif ve koçluk talepleri.',
    affectedRoutes: ['/ogrenci/kesif', '/koc/talepler'],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.APPOINTMENT_SYSTEM,
    label: 'Randevu Sistemi',
    description: 'Öğrenci, koç, veli, özel ders takvimi ve kurum rehberlik seans ekranları.',
    affectedRoutes: [
      '/ogrenci/randevular',
      '/koc/randevular',
      '/koc/ogrenciler/:studentId/randevular',
      '/veli/randevular',
      '/ogretmen/ders-takvimi',
      '/kurum/rehberlik-seans-takibi',
    ],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.COACHING_WORKSPACE,
    label: 'Koçluk Sayfası & Çalışma Programı',
    description: 'Öğrenci koçluk alanı ile bağlı haftalık program, kitap takibi, ödev ve hedef ekranları.',
    affectedRoutes: [
      '/ogrenci/kocluk',
      '/koc/ogrenciler/:studentId/haftalik-program',
      '/koc/ogrenciler/:studentId/kitap-takibi',
      '/koc/ogrenciler/:studentId/hedefler',
      '/veli/calisma-programlari',
      '/veli/hedefler-ilerleme',
      '/ogretmen/odev-takibi',
    ],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.EXAMS_ANALYSIS,
    label: 'Denemeler & Sınav Analizi',
    description: 'Öğrenci deneme girişi ile koç, veli, öğretmen ve kurumsal toplu deneme karne/analiz ekranları.',
    affectedRoutes: [
      '/ogrenci/denemeler',
      '/koc/ogrenciler/:studentId/sinav-sonuclari',
      '/koc/ogrenciler/:studentId/sinav-analizleri',
      '/koc/ogrenciler/:studentId/derin-analiz',
      '/veli/deneme-sonuclari',
      '/ogretmen/deneme-sonuclari',
      '/kurum/toplu-deneme-karneleri',
    ],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.TIME_MANAGEMENT,
    label: 'Zaman Yönetimi & Odak Araçları',
    description: 'Öğrenci zaman yönetimi, Pomodoro, kronometre ve sınav metronomu ekranları.',
    affectedRoutes: ['/ogrenci/zaman-yonetimi', '/ogrenci/odak'],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.PERSONALITY_ASSESSMENTS,
    label: 'Kişilik Analizleri & Envanterler',
    description: 'Öğrenci kişilik envanterleri ile koç ve veli kişilik analizi rapor ekranları.',
    affectedRoutes: [
      '/ogrenci/kisilik-analizleri',
      '/koc/ogrenciler/:studentId/kisilik-analizi',
      '/veli/kisilik-analizi',
    ],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.STUDENT_COMMUNITY,
    label: 'Topluluk',
    description: 'Öğrenci topluluk paylaşımları, çalışma grupları ve etkileşim alanı.',
    affectedRoutes: ['/ogrenci/topluluk'],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.STUDENT_ENTITLEMENTS,
    label: 'Haklarım & Sponsorlu AI Kotası',
    description: 'Öğrenci abonelik hakları, sponsorlu AI kotası, veli bağlantıları ve koç aktivasyon ekranları.',
    affectedRoutes: [
      '/ogrenci/abonelikler',
      '/veli/abonelikler',
      '/koc/ogrenciler/:studentId/cuzdan',
    ],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.STUDENT_PROFILE,
    label: 'Profilim & Profil Ekranları',
    description: 'Öğrenci profil ekranı ile bağlı koç, veli ve öğretmen profil görünümleri.',
    affectedRoutes: [
      '/ogrenci/profilim',
      '/koc/ogrenciler/:studentId/profil',
      '/veli/profil-ayarlar',
      '/koc/profil-ayarlari',
      '/ogretmen/profil-ayarlari',
    ],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.STUDENT_SETTINGS,
    label: 'Ayarlar',
    description: 'Öğrenci hesap, bildirim, gizlilik ve uygulama tercihleri ekranı.',
    affectedRoutes: ['/ogrenci/ayarlar'],
    defaultEnabled: true,
  },
  {
    moduleKey: GLOBAL_MODULE_KEYS.COMMUNITY_HUB,
    label: 'Topluluk',
    description: 'Öğrenci topluluk alanı, çalışma grupları ve moderasyonlu paylaşımlar.',
    affectedRoutes: ['/ogrenci/topluluk'],
    defaultEnabled: true,
  },
];

export const GLOBAL_MODULE_KEY_SET: ReadonlySet<string> = new Set(
  GLOBAL_MODULE_CATALOG.map((item) => item.moduleKey)
);

export interface GlobalModuleFlagEntry {
  enabled: boolean;
  maintenanceMessage?: string | null;
}

export type GlobalModuleFlagsMap = Record<GlobalModuleKey, GlobalModuleFlagEntry>;

export function buildDefaultGlobalModuleFlags(): GlobalModuleFlagsMap {
  const result = {} as GlobalModuleFlagsMap;
  for (const item of GLOBAL_MODULE_CATALOG) {
    result[item.moduleKey] = {
      enabled: item.defaultEnabled,
      maintenanceMessage: null,
    };
  }
  return result;
}

/**
 * Yönetici (HQ / Admin) ve Kurum Personel rotalarının gerektirdiği atomik eylem anahtarları.
 * Bir rotanın listelenmesi için listedeki en az 1 eyleme sahip olunması yeterlidir.
 */
export const ADMIN_ROUTE_REQUIRED_PERMISSIONS: Readonly<
  Record<string, readonly string[]>
> = {
  '/yonetici/mufredat-katalog': ['curriculum.manage', 'catalog.approve'],
  '/yonetici/kaynak-takibi': ['catalog.approve', 'curriculum.manage'],
  '/yonetici/dinamik-test-motoru': ['assessments.manage', 'curriculum.manage'],
  '/yonetici/ticaret-finans': [
    'finance.view_ledger',
    'finance.deposit_coach_balance',
    'finance.manage_coupons',
  ],
  '/yonetici/crm': ['crm.manage_leads', 'crm.convert_to_org'],
  '/yonetici/ik-basvurular': ['hr.manage_applications', 'coaches.approve'],
  '/yonetici/kullanicilar': ['coaches.approve', 'crm.manage_leads', 'system.manage_roles'],
  '/yonetici/gelen-kutusu': ['comms.manage_templates', 'support.manage_tickets'],
  '/yonetici/medya-i18n-pazarlama': ['content.manage_media_i18n'],
  '/yonetici/rbac-yetkiler': ['system.manage_roles', 'system.manage_module_flags'],
  '/yonetici/sistem-ayarlari': ['system.manage_settings'],
  '/yonetici/yapay-zeka': ['system.manage_settings'],
  '/yonetici/ai-rag-yonetimi': ['system.manage_settings'],
  '/yonetici/site-plani-notlar': ['system.manage_settings'],
  '/yonetici/denetim-hata-loglari': ['system.manage_settings', 'system.view_error_logs'],
  '/genel-merkez/kurumlar': ['crm.convert_to_org', 'crm.manage_leads'],
  '/genel-merkez/finans-merkezi': [
    'finance.view_ledger',
    'finance.deposit_coach_balance',
  ],
  '/genel-merkez/abonelik-ai-maliyet': [
    'finance.view_ledger',
    'system.manage_settings',
  ],
  '/genel-merkez/risk-buyume': ['crm.manage_leads', 'reports.export_csv'],
  '/kurum/ogrenci-havuzu': ['org.manage_students'],
  '/kurum/subeler-siniflar': ['org.manage_students', 'org.manage_staff'],
  '/kurum/koc-eslesmeleri': ['org.manage_students'],
  '/kurum/toplu-deneme-karneleri': ['org.bulk_exams_csv'],
  '/kurum/lisans-koltuklar': ['org.manage_staff'],
  '/kurum/profil-ayarlari': ['org.manage_staff'],
};

export type RolePermissionsEntry =
  | readonly string[]
  | Readonly<Record<string, boolean>>
  | null
  | undefined;

export type RolePermissionsMap = Readonly<Record<string, RolePermissionsEntry>>;

export function normalizePermissionsToArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    return Object.keys(obj)
      .filter((key) => obj[key] === true)
      .map((key) => key.trim())
      .filter(Boolean);
  }
  return [];
}

export function permissionsArrayToRecord(
  permissions: readonly string[]
): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const key of permissions) {
    const clean = key.trim();
    if (clean) {
      out[clean] = true;
    }
  }
  return out;
}

export function isStaffRoleId(roleId: string | null | undefined): roleId is StaffRoleId {
  if (!roleId) return false;
  return STAFF_ROLE_CATALOG.some((item) => item.roleId === roleId);
}

export function isEndUserExcludedRole(roleId: string | null | undefined): boolean {
  if (!roleId) return false;
  return (END_USER_EXCLUDED_ROLE_IDS as readonly string[]).includes(roleId);
}

/**
 * Saf Fonksiyon: Personel / yönetim rolünün belirtilen atomik eylem anahtarına sahip olup olmadığını çözer.
 * - isSuperAdmin === true veya userRoleId === 'super_admin' -> daima true.
 */
export function hasStaffPermission(
  userRoleId: string | null | undefined,
  rolePermissionsMap: RolePermissionsMap | null | undefined,
  requiredPermission: string,
  isSuperAdmin = false
): boolean {
  if (isSuperAdmin || userRoleId === STAFF_ROLE_IDS.SUPER_ADMIN) {
    return true;
  }

  const cleanRole = typeof userRoleId === 'string' ? userRoleId.trim() : '';
  const cleanPerm = requiredPermission.trim();
  if (!cleanRole || !cleanPerm) {
    return false;
  }

  const hasExplicitEntry = Boolean(
    rolePermissionsMap && Object.prototype.hasOwnProperty.call(rolePermissionsMap, cleanRole)
  );

  const rawEntry: RolePermissionsEntry = hasExplicitEntry
    ? rolePermissionsMap?.[cleanRole]
    : isStaffRoleId(cleanRole)
      ? DEFAULT_STAFF_ROLE_PERMISSIONS[cleanRole]
      : undefined;

  if (!rawEntry) {
    return false;
  }

  if (Array.isArray(rawEntry)) {
    return rawEntry.includes('*') || rawEntry.includes(cleanPerm);
  }

  const mapEntry = rawEntry as Readonly<Record<string, boolean>>;
  if (mapEntry[cleanPerm] === false) {
    return false;
  }
  return mapEntry['*'] === true || mapEntry[cleanPerm] === true;
}

export interface AdminNavFilterItem {
  routePath: string;
  requiredPermissions?: readonly string[];
}

/**
 * Saf Fonksiyon: HQ / Yönetici (ve kurum personeli) yan menü öğelerini aktif rolün
 * atomik eylem yetkilerine göre filtreler.
 * Bir öğenin görünmesi için gereken eylemlerden en az 1 tanesine sahip olunmalıdır.
 */
export function filterAdminNavigationByPermissions<T extends AdminNavFilterItem>(
  navItems: readonly T[],
  userRoleId: string | null | undefined,
  rolePermissionsMap: RolePermissionsMap | null | undefined,
  isSuperAdmin = false
): T[] {
  if (isSuperAdmin || userRoleId === STAFF_ROLE_IDS.SUPER_ADMIN) {
    return [...navItems];
  }

  return navItems.filter((item) => {
    const cleanPath = (item.routePath.split('?')[0] ?? item.routePath).replace(/\/+$/, '') || '/';
    const required =
      item.requiredPermissions && item.requiredPermissions.length > 0
        ? item.requiredPermissions
        : ADMIN_ROUTE_REQUIRED_PERMISSIONS[cleanPath];

    if (!required || required.length === 0) {
      return true;
    }

    return required.some((perm) =>
      hasStaffPermission(userRoleId, rolePermissionsMap, perm, false)
    );
  });
}

function matchesAffectedRoutePattern(pattern: string, actualPath: string): boolean {
  const cleanActual =
    (actualPath.split('?')[0]?.split('#')[0] ?? '/').trim().replace(/\/+$/, '') || '/';
  const cleanPattern = pattern.trim().replace(/\/+$/, '') || '/';

  if (cleanPattern === cleanActual) {
    return true;
  }
  if (cleanPattern.endsWith('/*')) {
    const prefix = cleanPattern.slice(0, -2);
    return cleanActual === prefix || cleanActual.startsWith(`${prefix}/`);
  }
  if (cleanPattern.includes('/:')) {
    const patternSegments = cleanPattern.split('/').filter(Boolean);
    const actualSegments = cleanActual.split('/').filter(Boolean);
    if (patternSegments.length !== actualSegments.length) {
      return false;
    }
    return patternSegments.every((segment, index) =>
      segment.startsWith(':')
        ? actualSegments[index].length > 0
        : segment === actualSegments[index]
    );
  }
  return false;
}

export function resolveModuleKeyForRoute(routePath: string): GlobalModuleKey | null {
  if (!routePath) return null;
  for (const mod of GLOBAL_MODULE_CATALOG) {
    if (mod.affectedRoutes.some((pattern) => matchesAffectedRoutePattern(pattern, routePath))) {
      return mod.moduleKey;
    }
  }
  return null;
}

export interface ModuleAvailabilityEvaluation {
  enabled: boolean;
  bypassAsAdmin: boolean;
  maintenanceMessage?: string;
}

/**
 * Saf Fonksiyon: Global modül bayrağını mevcut kullanıcı için değerlendirir.
 * - Kayıt yoksa güvenli varsayılan: enabled = true.
 * - Kapalı modülde normal kullanıcı -> { enabled: false, bypassAsAdmin: false, maintenanceMessage }.
 * - Kapalı modülde super_admin -> { enabled: true, bypassAsAdmin: true, maintenanceMessage }.
 */
export function isModuleEnabledForUser(
  moduleKey: GlobalModuleKey | string | null | undefined,
  moduleFlags: Partial<Record<string, GlobalModuleFlagEntry>> | null | undefined,
  isSuperAdmin = false
): ModuleAvailabilityEvaluation {
  if (!moduleKey) {
    return { enabled: true, bypassAsAdmin: false };
  }

  const entry = moduleFlags?.[moduleKey];
  if (!entry || entry.enabled !== false) {
    return { enabled: true, bypassAsAdmin: false };
  }

  const cleanMsg =
    typeof entry.maintenanceMessage === 'string' && entry.maintenanceMessage.trim().length > 0
      ? entry.maintenanceMessage.trim()
      : undefined;

  if (isSuperAdmin) {
    return {
      enabled: true,
      bypassAsAdmin: true,
      maintenanceMessage: cleanMsg,
    };
  }

  return {
    enabled: false,
    bypassAsAdmin: false,
    maintenanceMessage: cleanMsg,
  };
}
