// FILE: src/lib/utils/display-labels.ts

function humanizeFallbackCode(raw: string): string {
  const cleaned = raw.trim().replace(/[_-]+/g, ' ');
  if (!cleaned) return '—';
  return cleaned
    .split(/\s+/)
    .map((part) => part.charAt(0).toLocaleUpperCase('tr-TR') + part.slice(1).toLowerCase())
    .join(' ');
}

const PLAN_CODE_LABELS: Readonly<Record<string, string>> = {
  student_free: 'Ücretsiz Öğrenci Planı',
  free_slot: 'Ücretsiz Başlangıç Kotası',
  tutor_10: 'Eğitimci 10 Öğrenci Paketi',
  tutor_25: 'Eğitimci 25 Öğrenci Paketi',
  store_standard: 'Mağaza Standart Paketi',
  library_pro: 'Kütüphane Pro Paketi',
  institution_100: 'Kurum 100 Öğrenci Paketi',
  enterprise: 'Kurumsal Lisans Paketi',
  b2b_ai_pool: 'Kurumsal AI Havuzu',
};

const BILLING_TYPE_LABELS: Readonly<Record<string, string>> = {
  sponsored_free: 'Platform Sponsorlu',
  student_paid: 'Bireysel Ödemeli',
  org_sponsored: 'Kurum Sponsorlu',
  coach_paid: 'Koç Ödemeli',
  org_seat_license: 'Kurum Koltuk Lisansı',
  org_quota: 'Kurum Kotası',
  prepaid_28d_per_student: '28 Günlük Ön Ödemeli',
  independent: 'Bağımsız Çalışma',
  organization: 'Kurumsal Bağlam',
};

const WALLET_TX_TYPE_LABELS: Readonly<Record<string, string>> = {
  coach_welcome_gift: 'Koç Hoş Geldin Hediyesi',
  welcome_gift: 'Hoş Geldin Hediyesi',
  student_activation_debit: '28 Günlük Koçluk Aktivasyonu',
  student_activation: '28 Günlük Koçluk Aktivasyonu',
  top_up: 'Bakiye Yükleme',
  wallet_topup: 'Cüzdan Bakiye Yükleme',
  sandbox_topup: 'Test Bakiye Yüklemesi',
  referral_bonus: 'Davet & Referans Bonusu',
  coach_referral_bonus: 'Koç Davet Bonusu',
  bonus_grant: 'Bonus Tanımlama',
  streak_reward: 'Seri Ödülü',
  refund: 'İade',
  payout_deduction: 'Hakediş Çıkışı',
  adjustment: 'Bakiye Düzeltmesi',
};

const BALANCE_BUCKET_LABELS: Readonly<Record<string, string>> = {
  cash: 'Nakit Bakiye',
  bonus: 'Bonus Bakiye',
};

const PAYMENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  wallet_topup: 'Cüzdan Bakiye Yükleme',
  b2b_subscription_invoice: 'Kurumsal Paket Ödemesi',
  platform_online_course: 'Online Eğitim Satışı',
  platform_event: 'Etkinlik Bileti',
  tutor_quota_pack: 'Eğitimci Kota Paketi',
  store_order: 'Mağaza Siparişi',
};

const ACCRUAL_SOURCE_TYPE_LABELS: Readonly<Record<string, string>> = {
  online_course_sale: 'Online Eğitim Satışı',
  store_order: 'Mağaza Siparişi',
  library_pass: 'Kütüphane Rezervasyonu',
  event_ticket: 'Etkinlik Katılımı',
  coaching_cycle: '28 Günlük Koçluk Dönemi',
  tutor_session: 'Özel Ders Seansı',
};

const PAYEE_TYPE_LABELS: Readonly<Record<string, string>> = {
  organization: 'Kurum',
  provider: 'Eğitimci',
  instructor: 'Eğitmen',
  coach: 'Eğitim Koçu',
  publisher: 'Yayınevi',
  store: 'Mağaza',
};

const COLLECTION_LABELS: Readonly<Record<string, string>> = {
  users: 'Kullanıcılar',
  organizations: 'Kurumlar',
  memberships: 'Kurum Üyelikleri',
  rbac_roles: 'Yetki Rolleri',
  system_settings: 'Sistem Ayarları',
  system_site_blueprint: 'Site Mimari Haritası',
  resources_catalog: 'Kaynak Kataloğu',
  assessment_templates: 'Ölçme & Kişilik Şablonları',
  i18n_translations: 'Dil Çevirileri',
  marketing_assets: 'Pazarlama İçerikleri',
  announcements: 'Sistem Duyuruları',
  wallet_transactions: 'Cüzdan Hareketleri',
  payout_accruals: 'Hakediş Kayıtları',
  payment_sessions: 'Ödeme Oturumları',
  store_orders: 'Mağaza Siparişleri',
  store_products: 'Mağaza Ürünleri',
  abandoned_carts: 'Terk Edilen Sepetler',
  subscriptions: 'Abonelikler',
  provider_profiles: 'Eğitimci Profilleri',
  student_provider_links: 'Öğrenci-Eğitimci Bağları',
  family_links: 'Veli Bağlantıları',
  courses: 'Online Kurslar',
  organization_classes: 'Kurum Sınıfları',
  crm_leads: 'CRM Adayları',
  hr_applications: 'İK Başvuruları',
  curriculum_topics: 'Müfredat Konuları',
  curriculum_subjects: 'Müfredat Dersleri',
  curriculum_levels: 'Sınav ve Kademeler',
  exam_results: 'Deneme Sınavı Sonuçları',
  periodic_reports: 'Dönemsel Raporlar',
  daily_programs: 'Günlük Çalışma Programları',
  study_sessions: 'Çalışma Oturumları',
  ai_knowledge_index: 'Yapay Zekâ Bilgi İndeksi',
  ai_sync_queue: 'Yapay Zekâ Senkronizasyon Kuyruğu',
  audit_logs: 'Denetim Kayıtları',
  error_logs: 'Sistem Hata Kayıtları',
  communication_logs: 'İletişim Kayıtları',
  notifications: 'Uygulama İçi Bildirimler',
  risk_alerts: 'Risk Uyarıları',
  coupons: 'İndirim Kuponları',
};

const AUDIT_ACTION_LABELS: Readonly<Record<string, string>> = {
  create: 'Oluşturma',
  update: 'Güncelleme',
  soft_delete: 'Arşivleme / Silme',
  restore: 'Geri Yükleme',
  role_change: 'Yetki Değişikliği',
  setting_change: 'Ayar Değişikliği',
};

const ORG_TYPE_LABELS: Readonly<Record<string, string>> = {
  institution: 'Dershane / Kolej',
  library: 'Çalışma Kütüphanesi',
  bookstore: 'Kitap & Kırtasiye',
  coaching_office: 'Koçluk Ofisi',
  publisher: 'Yayınevi',
  hq: 'Genel Merkez',
};

const ROLE_LABELS: Readonly<Record<string, string>> = {
  super_admin: 'Süper Admin',
  hq_admin: 'Genel Merkez Yöneticisi',
  hq_operator: 'Operasyon Uzmanı',
  org_admin: 'Kurum Yöneticisi',
  org_owner: 'Kurum Sahibi',
  org_manager: 'Kurum Müdürü',
  counselor: 'Rehberlik Uzmanı',
  coach: 'Eğitim Koçu',
  private_tutor: 'Özel Ders Öğretmeni',
  instructor: 'Eğitmen',
  content_editor: 'İçerik Editörü',
  turnstile_desk: 'Turnike & Danışma',
  library_admin: 'Kütüphane Yöneticisi',
  store_admin: 'Mağaza Yöneticisi',
  publisher_admin: 'Yayınevi Yöneticisi',
  student: 'Öğrenci',
  parent: 'Veli',
};

const ORG_MODULE_LABELS: Readonly<Record<string, string>> = {
  coaching: 'Koçluk Modülü',
  courses: 'Online Kurslar',
  library: 'Çalışma Kütüphanesi',
  store: 'Mağaza & Kırtasiye',
  turnstile: 'Turnike & Yoklama',
  ai: 'Yapay Zekâ Asistan',
  analytics: 'Gelişmiş Analitik',
  exams: 'Deneme & Ölçme',
};

const FEATURE_KEY_LABELS: Readonly<Record<string, string>> = {
  weekly_program: 'Haftalık Çalışma Programı',
  ai_assistant: 'Yapay Zekâ Asistanı',
  exam_analysis: 'Deneme Analizi',
  coach_chat: 'Koç Mesajlaşması',
  periodic_reports: 'Dönemsel Raporlar',
  appointments: 'Birebir Görüşmeler',
};

const STATUS_LABELS: Readonly<Record<string, string>> = {
  active: 'Aktif',
  inactive: 'Pasif',
  pending: 'Bekliyor',
  pending_approval: 'Onay Bekliyor',
  approved: 'Onaylandı',
  rejected: 'Reddedildi',
  grace_period: 'Ek Sürede',
  frozen_locked: 'Donduruldu',
  ended_by_student: 'Öğrenci Sonlandırdı',
  ended_by_provider: 'Eğitimci Sonlandırdı',
  suspended: 'Askıda',
  trial: 'Deneme Süreci',
  cancelled: 'İptal Edildi',
  expired: 'Süresi Doldu',
  past_due: 'Ödeme Gecikmiş',
  initiated: 'Başlatıldı',
  pending_payment: 'Ödeme Bekliyor',
  paid: 'Ödendi',
  failed: 'Başarısız',
  refunded: 'İade Edildi',
  pay_on_delivery: 'Kapıda Ödeme',
  pay_at_store: 'Mağazada Ödeme',
  ready_for_pickup: 'Teslime Hazır',
  confirmed: 'Onaylandı',
  completed: 'Tamamlandı',
  processing: 'İşleniyor',
  abandoned: 'Terk Edildi',
  reminded: 'Hatırlatıldı',
  recovered: 'Kurtarıldı',
  open: 'Açık',
  resolved: 'Çözüldü',
  ignored: 'Yoksayıldı',
  critical: 'Kritik',
  error: 'Hata',
  warning: 'Uyarı',
  published: 'Yayında',
  draft: 'Taslak',
  archived: 'Arşivlendi',
  public_global: 'Genel Açık',
  org_internal: 'Kurum İçi',
  student_private: 'Öğrenciye Özel',
  role_restricted: 'Role Kısıtlı',
  upsert: 'Kayıt / Güncelleme',
  delete: 'Arşivleme',
  reindex: 'Yeniden İndeksleme',
};

export function formatPlanCodeLabel(planCode?: string | null): string {
  if (!planCode) return 'Standart Plan';
  const normalized = planCode.trim().toLowerCase();
  return PLAN_CODE_LABELS[normalized] ?? humanizeFallbackCode(planCode);
}

export function formatBillingTypeLabel(billingType?: string | null): string {
  if (!billingType) return 'Standart';
  const normalized = billingType.trim().toLowerCase();
  return BILLING_TYPE_LABELS[normalized] ?? humanizeFallbackCode(billingType);
}

export function formatWalletTransactionTypeLabel(txType?: string | null): string {
  if (!txType) return 'Cüzdan İşlemi';
  const normalized = txType.trim().toLowerCase();
  return WALLET_TX_TYPE_LABELS[normalized] ?? humanizeFallbackCode(txType);
}

export function formatBalanceBucketLabel(bucket?: string | null): string {
  if (!bucket) return 'Nakit Bakiye';
  const normalized = bucket.trim().toLowerCase();
  return BALANCE_BUCKET_LABELS[normalized] ?? humanizeFallbackCode(bucket);
}

export function formatPaymentTypeLabel(paymentType?: string | null): string {
  if (!paymentType) return 'Ödeme İşlemi';
  const normalized = paymentType.trim().toLowerCase();
  return PAYMENT_TYPE_LABELS[normalized] ?? humanizeFallbackCode(paymentType);
}

export function formatAccrualSourceTypeLabel(sourceType?: string | null): string {
  if (!sourceType) return 'Platform İşlemi';
  const normalized = sourceType.trim().toLowerCase();
  return ACCRUAL_SOURCE_TYPE_LABELS[normalized] ?? humanizeFallbackCode(sourceType);
}

export function formatPayeeTypeLabel(payeeType?: string | null): string {
  if (!payeeType) return 'Hak Sahibi';
  const normalized = payeeType.trim().toLowerCase();
  return PAYEE_TYPE_LABELS[normalized] ?? humanizeFallbackCode(payeeType);
}

export function formatCollectionLabel(collectionName?: string | null): string {
  if (!collectionName) return 'Kayıt';
  const normalized = collectionName.trim().toLowerCase();
  return COLLECTION_LABELS[normalized] ?? humanizeFallbackCode(collectionName);
}

export function formatAuditActionLabel(actionType?: string | null): string {
  if (!actionType) return 'İşlem';
  const normalized = actionType.trim().toLowerCase();
  return AUDIT_ACTION_LABELS[normalized] ?? humanizeFallbackCode(actionType);
}

export function formatOrgTypeLabel(orgType?: string | null): string {
  if (!orgType) return 'Kurum';
  const normalized = orgType.trim().toLowerCase();
  return ORG_TYPE_LABELS[normalized] ?? humanizeFallbackCode(orgType);
}

export function formatRoleLabel(roleId?: string | null): string {
  if (!roleId) return 'Kullanıcı';
  const normalized = roleId.trim().toLowerCase();
  return ROLE_LABELS[normalized] ?? humanizeFallbackCode(roleId);
}

export function formatOrgModuleLabel(modKey?: string | null): string {
  if (!modKey) return 'Modül';
  const normalized = modKey.trim().toLowerCase();
  return ORG_MODULE_LABELS[normalized] ?? humanizeFallbackCode(modKey);
}

export function formatFeatureKeyLabel(featureKey?: string | null): string {
  if (!featureKey) return 'Özellik';
  const normalized = featureKey.trim().toLowerCase();
  return FEATURE_KEY_LABELS[normalized] ?? humanizeFallbackCode(featureKey);
}

export function formatStatusLabel(status?: string | null): string {
  if (!status) return '—';
  const normalized = status.trim().toLowerCase();
  return STATUS_LABELS[normalized] ?? humanizeFallbackCode(status);
}
