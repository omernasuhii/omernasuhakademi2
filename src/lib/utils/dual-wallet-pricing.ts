// FILE: src/lib/utils/dual-wallet-pricing.ts

export type SubscriptionTemplateKey = 'bronze' | 'silver' | 'gold';
export type DiscountPayerPolicy = 'system' | 'coach' | 'proportional';
export type SubscriptionFeatureKind = 'boolean' | 'quota';

export type SubscriptionFeatureKey =
  | 'weekly_monthly_tracking'
  | 'basic_exam_tracking'
  | 'monthly_parent_report'
  | 'institutional_detailed_exam'
  | 'weekly_parent_report'
  | 'personality_analyses'
  | 'time_management_assistants'
  | 'supportive_online_programs'
  | 'auto_error_remediation_test'
  | 'comprehensive_parent_report'
  | 'student_parent_ai_assistant'
  | 'ai_question_quota';

export interface SubscriptionFeatureCatalogItem {
  key: SubscriptionFeatureKey;
  label: string;
  description: string;
  kind: SubscriptionFeatureKind;
  category: 'core' | 'analytics' | 'guidance' | 'ai';
  baseMinDeduction28d: number;
  unitMinDeduction28d: number;
  unitStep: number;
  maxQuota: number;
  isActive: boolean;
}

export interface PackageFeatureFlags {
  weekly_monthly_tracking: boolean;
  basic_exam_tracking: boolean;
  monthly_parent_report: boolean;
  institutional_detailed_exam: boolean;
  weekly_parent_report: boolean;
  auto_error_remediation_test: boolean;
  comprehensive_parent_report: boolean;
  student_parent_ai_assistant: boolean;
}

export interface PackageFeatureQuotas {
  personalityAnalyses: number;
  timeManagementAssistants: number;
  supportiveOnlinePrograms: number;
  aiQuestionQuota: number;
  trialAiQuestionQuota: number;
}

export interface SubscriptionEntitlementSnapshot {
  packageId: string;
  packageName: string;
  templateKey: SubscriptionTemplateKey | 'custom';
  isTrial: boolean;
  durationDays: number;
  features: PackageFeatureFlags;
  quotas: PackageFeatureQuotas;
}

export interface SubscriptionPackageDefinition {
  id: string;
  templateKey: SubscriptionTemplateKey | 'custom';
  name: string;
  badgeText?: string;
  description: string;
  listPrice: number;
  minSystemDeduction: number;
  durationDays: number;
  features: PackageFeatureFlags;
  quotas: PackageFeatureQuotas;
  isActive: boolean;
  isCustom?: boolean;
}

export interface DualWalletFinancialPolicy {
  systemDeductionRate: number;
  minSystemDeductionBronze: number;
  minSystemDeductionSilver: number;
  minSystemDeductionGold: number;
  discountPayer: DiscountPayerPolicy;
  criticalCoachBalanceThreshold: number;
  subscriptionDurationDays: number;
  trialDurationDays: number;
  subscriptionDaysBeforeReminder: number;
}

export interface CoachPricingOverrides {
  specialDeductionRate?: number | null;
  specialMinDeductionBronze?: number | null;
  specialMinDeductionSilver?: number | null;
  specialMinDeductionGold?: number | null;
}

export interface CalculateStudentPackagePricingInput {
  coachOriginalPrice: number;
  studentSpecialDiscountPercent?: number;
  systemDeductionRate: number;
  minSystemDeduction: number;
  couponDiscountType?: 'fixed' | 'percent' | null;
  couponDiscountValue?: number;
  discountPayer?: DiscountPayerPolicy;
}

export interface CalculatedStudentPackagePricing {
  coachOriginalPrice: number;
  studentSpecialDiscountPercent: number;
  studentSpecialDiscountAmount: number;
  studentPriceBeforeCoupon: number;
  couponDiscountAmount: number;
  finalStudentPrice: number;
  systemDeductionRate: number;
  minSystemDeduction: number;
  percentageBasedDeduction: number;
  basePlatformDeduction: number;
  discountPayer: DiscountPayerPolicy;
  totalCoachDeduction: number;
  coachEstimatedNetMargin: number;
}

export interface DualWalletLedgerTransactionLike {
  coachId?: string | null;
  studentId?: string | null;
  type?: 'DEPOSIT' | 'WITHDRAWAL' | string | null;
  transactionType?: string | null;
  amount: number;
  coachDeductionAmount?: number | null;
}

export interface CoachLedgerFinancialSummary {
  totalSystemDeposits: number;
  totalStudentDeposits: number;
  totalSystemDeductions: number;
  coachNetEarnings: number;
}

export interface StudentEntitlementEvaluationInput {
  activeCourseOrgId?: string | null;
  activeCoachOrgId?: string | null;
  activeCoachId?: string | null;
  subscriptionStatus?: string | null;
  subscriptionPlan?: string | null;
  subscriptionEndDate?: number | { toMillis?: () => number } | string | Date | null;
  isTrial?: boolean | null;
  askedAiQuestionsCount?: number | null;
  entitlementSnapshot?: SubscriptionEntitlementSnapshot | null;
}

export type StudentEntitlementDenyReason =
  | 'no_coach_assigned'
  | 'subscription_expired'
  | 'feature_not_in_plan'
  | 'ai_quota_exhausted';

export interface StudentEntitlementEvaluationResult {
  allowed: boolean;
  reason:
    | 'institution_exempt'
    | 'always_open_route'
    | 'caba_always_open'
    | 'active_entitlement'
    | StudentEntitlementDenyReason;
  remainingAiQuestions?: number | null;
}

export const DEFAULT_DUAL_WALLET_FINANCIAL_POLICY: DualWalletFinancialPolicy = {
  systemDeductionRate: 20,
  minSystemDeductionBronze: 1000,
  minSystemDeductionSilver: 1500,
  minSystemDeductionGold: 2000,
  discountPayer: 'system',
  criticalCoachBalanceThreshold: 500,
  subscriptionDurationDays: 28,
  trialDurationDays: 7,
  subscriptionDaysBeforeReminder: 5,
};

export const DEFAULT_SUBSCRIPTION_FEATURE_CATALOG: readonly SubscriptionFeatureCatalogItem[] =
  [
    {
      key: 'weekly_monthly_tracking',
      label: 'Haftalık ve Aylık Program Takibi',
      description: 'Koç ile haftalık/aylık ödev ve çalışma planı takibi.',
      kind: 'boolean',
      category: 'core',
      baseMinDeduction28d: 500,
      unitMinDeduction28d: 0,
      unitStep: 1,
      maxQuota: 1,
      isActive: true,
    },
    {
      key: 'basic_exam_tracking',
      label: 'Temel Deneme Takibi',
      description: 'Deneme sonuç girişi ve genel net gelişim grafikleri.',
      kind: 'boolean',
      category: 'core',
      baseMinDeduction28d: 300,
      unitMinDeduction28d: 0,
      unitStep: 1,
      maxQuota: 1,
      isActive: true,
    },
    {
      key: 'monthly_parent_report',
      label: 'Aylık Veli İlerleme Raporu',
      description: 'Her ay düzenli veli özet raporu paylaşımı.',
      kind: 'boolean',
      category: 'core',
      baseMinDeduction28d: 200,
      unitMinDeduction28d: 0,
      unitStep: 1,
      maxQuota: 1,
      isActive: true,
    },
    {
      key: 'institutional_detailed_exam',
      label: 'Detaylı Konu Bazlı Deneme Analizi',
      description: 'Kazanım ve konu kırılımlı kapsamlı hata analizi.',
      kind: 'boolean',
      category: 'analytics',
      baseMinDeduction28d: 150,
      unitMinDeduction28d: 0,
      unitStep: 1,
      maxQuota: 1,
      isActive: true,
    },
    {
      key: 'weekly_parent_report',
      label: 'Haftalık ve Aylık Veli Raporu',
      description: 'Haftalık otomatik veli bilgilendirme ve gelişim özeti.',
      kind: 'boolean',
      category: 'guidance',
      baseMinDeduction28d: 100,
      unitMinDeduction28d: 0,
      unitStep: 1,
      maxQuota: 1,
      isActive: true,
    },
    {
      key: 'personality_analyses',
      label: 'Kişilik ve Yetenek Analizleri',
      description: 'Dönemlik ölçme ve envanter analiz kotası (ÇABA her zaman ücretsiz).',
      kind: 'quota',
      category: 'guidance',
      baseMinDeduction28d: 0,
      unitMinDeduction28d: 100,
      unitStep: 10,
      maxQuota: 60,
      isActive: true,
    },
    {
      key: 'time_management_assistants',
      label: 'Zaman Yönetimi Asistanları',
      description: 'Odaklanma, pomodoro ve sınav metronomu asistan araçları.',
      kind: 'quota',
      category: 'guidance',
      baseMinDeduction28d: 0,
      unitMinDeduction28d: 50,
      unitStep: 1,
      maxQuota: 10,
      isActive: true,
    },
    {
      key: 'supportive_online_programs',
      label: 'Destekleyici Online Eğitim Programları',
      description: 'Dönemlik erişilebilir destekleyici video/ders programı kotası.',
      kind: 'quota',
      category: 'guidance',
      baseMinDeduction28d: 0,
      unitMinDeduction28d: 50,
      unitStep: 9,
      maxQuota: 36,
      isActive: true,
    },
    {
      key: 'auto_error_remediation_test',
      label: 'Otomatik Hata Telafi Testi',
      description: 'Yanlış yapılan kazanımlardan kişiselleştirilmiş telafi setleri.',
      kind: 'boolean',
      category: 'analytics',
      baseMinDeduction28d: 150,
      unitMinDeduction28d: 0,
      unitStep: 1,
      maxQuota: 1,
      isActive: true,
    },
    {
      key: 'comprehensive_parent_report',
      label: 'Kapsamlı Veli ve Koç Raporu',
      description: 'Tüm sınav, davranış ve hedef analizlerini içeren derinlikli rapor.',
      kind: 'boolean',
      category: 'guidance',
      baseMinDeduction28d: 100,
      unitMinDeduction28d: 0,
      unitStep: 1,
      maxQuota: 1,
      isActive: true,
    },
    {
      key: 'student_parent_ai_assistant',
      label: 'Öğrenci ve Veli Yapay Zeka Asistanı',
      description: '7/24 Sokratik ders asistanı ve veli gelişim yapay zeka desteği.',
      kind: 'boolean',
      category: 'ai',
      baseMinDeduction28d: 150,
      unitMinDeduction28d: 0,
      unitStep: 1,
      maxQuota: 1,
      isActive: true,
    },
    {
      key: 'ai_question_quota',
      label: 'Yapay Zeka Soru Çözüm Kotası',
      description: '28 günlük yapay zeka destekli soru çözüm hakkı.',
      kind: 'quota',
      category: 'ai',
      baseMinDeduction28d: 0,
      unitMinDeduction28d: 50,
      unitStep: 35,
      maxQuota: 500,
      isActive: true,
    },
  ];

export const DEFAULT_SUBSCRIPTION_TEMPLATES: Record<
  SubscriptionTemplateKey,
  SubscriptionPackageDefinition
> = {
  bronze: {
    id: 'bronze',
    templateKey: 'bronze',
    name: 'Akademik Kıvılcım (Bronz)',
    badgeText: 'Başlangıç',
    description:
      'Haftalık ve aylık koçluk takibi, temel deneme analizi ve aylık veli raporu.',
    listPrice: 3000,
    minSystemDeduction: 1000,
    durationDays: 28,
    features: {
      weekly_monthly_tracking: true,
      basic_exam_tracking: true,
      monthly_parent_report: true,
      institutional_detailed_exam: false,
      weekly_parent_report: false,
      auto_error_remediation_test: false,
      comprehensive_parent_report: false,
      student_parent_ai_assistant: false,
    },
    quotas: {
      personalityAnalyses: 0,
      timeManagementAssistants: 0,
      supportiveOnlinePrograms: 0,
      aiQuestionQuota: 0,
      trialAiQuestionQuota: 0,
    },
    isActive: true,
    isCustom: false,
  },
  silver: {
    id: 'silver',
    templateKey: 'silver',
    name: 'Akademik Momentum (Gümüş)',
    badgeText: 'En Popüler',
    description:
      'Detaylı deneme analizi, haftalık/aylık veli raporu, 10 kişilik analizi, 2 zaman yönetimi asistanı ve 9 destekleyici online program.',
    listPrice: 4500,
    minSystemDeduction: 1500,
    durationDays: 28,
    features: {
      weekly_monthly_tracking: true,
      basic_exam_tracking: true,
      monthly_parent_report: true,
      institutional_detailed_exam: true,
      weekly_parent_report: true,
      auto_error_remediation_test: false,
      comprehensive_parent_report: false,
      student_parent_ai_assistant: false,
    },
    quotas: {
      personalityAnalyses: 10,
      timeManagementAssistants: 2,
      supportiveOnlinePrograms: 9,
      aiQuestionQuota: 0,
      trialAiQuestionQuota: 0,
    },
    isActive: true,
    isCustom: false,
  },
  gold: {
    id: 'gold',
    templateKey: 'gold',
    name: 'Sınırsız Zirve VIP (Altın)',
    badgeText: 'VIP Yapay Zeka',
    description:
      '45 kişilik analizi, 3 zaman yönetimi asistanı, 18 online program, otomatik hata telafi testi, kapsamlı veli raporu, Öğrenci & Veli AI Asistanı ve 140 AI soru kotası.',
    listPrice: 6000,
    minSystemDeduction: 2000,
    durationDays: 28,
    features: {
      weekly_monthly_tracking: true,
      basic_exam_tracking: true,
      monthly_parent_report: true,
      institutional_detailed_exam: true,
      weekly_parent_report: true,
      auto_error_remediation_test: true,
      comprehensive_parent_report: true,
      student_parent_ai_assistant: true,
    },
    quotas: {
      personalityAnalyses: 45,
      timeManagementAssistants: 3,
      supportiveOnlinePrograms: 18,
      aiQuestionQuota: 140,
      trialAiQuestionQuota: 21,
    },
    isActive: true,
    isCustom: false,
  },
};

export function clampNonNegativeInt(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

export function resolveEffectiveDeductionParams(params: {
  templateKey: SubscriptionTemplateKey | 'custom';
  customMinDeduction?: number | null;
  globalPolicy: DualWalletFinancialPolicy;
  coachOverrides?: CoachPricingOverrides | null;
}): { rate: number; minSystemDeduction: number } {
  const rate =
    typeof params.coachOverrides?.specialDeductionRate === 'number' &&
    Number.isFinite(params.coachOverrides.specialDeductionRate) &&
    params.coachOverrides.specialDeductionRate >= 0
      ? params.coachOverrides.specialDeductionRate
      : params.globalPolicy.systemDeductionRate;

  let minSystemDeduction = params.globalPolicy.minSystemDeductionBronze;

  if (params.templateKey === 'bronze') {
    minSystemDeduction =
      typeof params.coachOverrides?.specialMinDeductionBronze === 'number' &&
      Number.isFinite(params.coachOverrides.specialMinDeductionBronze)
        ? Math.max(0, Math.floor(params.coachOverrides.specialMinDeductionBronze))
        : params.globalPolicy.minSystemDeductionBronze;
  } else if (params.templateKey === 'silver') {
    minSystemDeduction =
      typeof params.coachOverrides?.specialMinDeductionSilver === 'number' &&
      Number.isFinite(params.coachOverrides.specialMinDeductionSilver)
        ? Math.max(0, Math.floor(params.coachOverrides.specialMinDeductionSilver))
        : params.globalPolicy.minSystemDeductionSilver;
  } else if (params.templateKey === 'gold') {
    minSystemDeduction =
      typeof params.coachOverrides?.specialMinDeductionGold === 'number' &&
      Number.isFinite(params.coachOverrides.specialMinDeductionGold)
        ? Math.max(0, Math.floor(params.coachOverrides.specialMinDeductionGold))
        : params.globalPolicy.minSystemDeductionGold;
  } else {
    minSystemDeduction = Math.max(
      0,
      Math.floor(params.customMinDeduction ?? params.globalPolicy.minSystemDeductionBronze)
    );
  }

  return { rate, minSystemDeduction };
}

/**
 * Özel koç paketleri için seçili özellik + kota setinden 28 günlük minimum FocusON sistem kesintisini hesaplar.
 */
export function calculateFeaturePackageMinDeduction(
  selection: {
    features: Partial<PackageFeatureFlags>;
    quotas: Partial<PackageFeatureQuotas>;
  },
  catalog: readonly SubscriptionFeatureCatalogItem[] = DEFAULT_SUBSCRIPTION_FEATURE_CATALOG
): number {
  let total = 0;

  for (const item of catalog) {
    if (!item.isActive) continue;
    if (item.kind === 'boolean') {
      const enabled = Boolean(
        selection.features[item.key as keyof PackageFeatureFlags]
      );
      if (enabled) {
        total += Math.max(0, Math.floor(item.baseMinDeduction28d));
      }
      continue;
    }

    let quotaVal = 0;
    if (item.key === 'personality_analyses') {
      quotaVal = clampNonNegativeInt(selection.quotas.personalityAnalyses ?? 0);
    } else if (item.key === 'time_management_assistants') {
      quotaVal = clampNonNegativeInt(selection.quotas.timeManagementAssistants ?? 0);
    } else if (item.key === 'supportive_online_programs') {
      quotaVal = clampNonNegativeInt(selection.quotas.supportiveOnlinePrograms ?? 0);
    } else if (item.key === 'ai_question_quota') {
      quotaVal = clampNonNegativeInt(selection.quotas.aiQuestionQuota ?? 0);
    }

    if (quotaVal > 0) {
      const step = Math.max(1, Math.floor(item.unitStep || 1));
      const units = Math.ceil(quotaVal / step);
      total +=
        Math.max(0, Math.floor(item.baseMinDeduction28d)) +
        units * Math.max(0, Math.floor(item.unitMinDeduction28d));
    }
  }

  return total;
}

/**
 * 4 Adımlı İndirim ve Kesinti Matematiği:
 * 1) Koç öğrenciye özel % indirim -> ogrenciFiyati = max(0, coachOriginalPrice - floor(coachOriginalPrice * %))
 * 2) Platform % kesintisi indirimsiz coachOriginalPrice üzerinden hesaplanır ve minTabanKesinti'nin altına düşmez.
 * 3) Kupon/Referans indirimi ogrenciFiyati üzerinden düşülür -> finalStudentPrice.
 * 4) discountPayer ('system' | 'coach' | 'proportional') kuralına göre totalCoachDeduction belirlenir.
 */
export function calculateStudentPackagePricing(
  input: CalculateStudentPackagePricingInput
): CalculatedStudentPackagePricing {
  const coachOriginalPrice = Math.max(0, Math.floor(input.coachOriginalPrice || 0));
  const studentSpecialDiscountPercent = Math.min(
    100,
    Math.max(0, Number(input.studentSpecialDiscountPercent ?? 0) || 0)
  );
  const systemDeductionRate = Math.max(
    0,
    Math.min(100, Number(input.systemDeductionRate ?? 20) || 0)
  );
  const minSystemDeduction = Math.max(0, Math.floor(input.minSystemDeduction || 0));
  const discountPayer: DiscountPayerPolicy = input.discountPayer ?? 'system';

  const studentSpecialDiscountAmount = Math.floor(
    coachOriginalPrice * (studentSpecialDiscountPercent / 100)
  );
  const studentPriceBeforeCoupon = Math.max(
    0,
    coachOriginalPrice - studentSpecialDiscountAmount
  );

  // Kritik kural: Platform yüzdelik kesintisi indirim ÖNCESİ coachOriginalPrice üzerinden hesaplanır
  const percentageBasedDeduction = Math.floor(
    coachOriginalPrice * (systemDeductionRate / 100)
  );
  const basePlatformDeduction = Math.max(
    percentageBasedDeduction,
    minSystemDeduction
  );

  let rawCouponDiscount = 0;
  if (input.couponDiscountType === 'percent' && (input.couponDiscountValue ?? 0) > 0) {
    const pct = Math.min(100, Math.max(0, Number(input.couponDiscountValue) || 0));
    rawCouponDiscount = Math.floor(studentPriceBeforeCoupon * (pct / 100));
  } else if (
    input.couponDiscountType === 'fixed' &&
    (input.couponDiscountValue ?? 0) > 0
  ) {
    rawCouponDiscount = Math.floor(Number(input.couponDiscountValue) || 0);
  }

  const couponDiscountAmount = Math.min(
    studentPriceBeforeCoupon,
    Math.max(0, rawCouponDiscount)
  );
  const finalStudentPrice = Math.max(
    0,
    studentPriceBeforeCoupon - couponDiscountAmount
  );

  const totalCouponDiscount = studentPriceBeforeCoupon - finalStudentPrice;
  let totalCoachDeduction = basePlatformDeduction;

  if (discountPayer === 'system') {
    totalCoachDeduction = Math.max(0, basePlatformDeduction - totalCouponDiscount);
  } else if (discountPayer === 'coach') {
    totalCoachDeduction = basePlatformDeduction;
  } else if (discountPayer === 'proportional') {
    totalCoachDeduction =
      studentPriceBeforeCoupon > 0
        ? Math.round(
            basePlatformDeduction * (finalStudentPrice / studentPriceBeforeCoupon)
          )
        : 0;
  }

  const coachEstimatedNetMargin = finalStudentPrice - totalCoachDeduction;

  return {
    coachOriginalPrice,
    studentSpecialDiscountPercent,
    studentSpecialDiscountAmount,
    studentPriceBeforeCoupon,
    couponDiscountAmount,
    finalStudentPrice,
    systemDeductionRate,
    minSystemDeduction,
    percentageBasedDeduction,
    basePlatformDeduction,
    discountPayer,
    totalCoachDeduction,
    coachEstimatedNetMargin,
  };
}

export function resolveTrialAiQuestionQuota(pkg: SubscriptionPackageDefinition): number {
  if (pkg.quotas.aiQuestionQuota <= 0) return 0;
  if (pkg.quotas.trialAiQuestionQuota > 0) {
    return pkg.quotas.trialAiQuestionQuota;
  }
  return Math.max(1, Math.round(pkg.quotas.aiQuestionQuota * 0.15));
}

export function buildEntitlementSnapshotFromPackage(
  pkg: SubscriptionPackageDefinition,
  isTrial: boolean
): SubscriptionEntitlementSnapshot {
  return {
    packageId: pkg.id,
    packageName: pkg.name,
    templateKey: pkg.templateKey,
    isTrial,
    durationDays: isTrial ? 7 : pkg.durationDays || 28,
    features: { ...pkg.features },
    quotas: {
      personalityAnalyses: pkg.quotas.personalityAnalyses,
      timeManagementAssistants: pkg.quotas.timeManagementAssistants,
      supportiveOnlinePrograms: pkg.quotas.supportiveOnlinePrograms,
      aiQuestionQuota: isTrial
        ? resolveTrialAiQuestionQuota(pkg)
        : pkg.quotas.aiQuestionQuota,
      trialAiQuestionQuota: resolveTrialAiQuestionQuota(pkg),
    },
  };
}

export function extractTimestampMillis(
  value: number | { toMillis?: () => number } | string | Date | null | undefined
): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === 'object' && typeof value.toMillis === 'function') {
    const ms = value.toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function isSubscriptionActive(
  userData: Pick<
    StudentEntitlementEvaluationInput,
    'subscriptionStatus' | 'subscriptionEndDate'
  > | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!userData) return false;
  const status = String(userData.subscriptionStatus ?? '').toLowerCase();
  if (status !== 'active' && status !== 'trial') {
    return false;
  }
  const endMs = extractTimestampMillis(userData.subscriptionEndDate);
  if (endMs === null) return false;
  return endMs > nowMs;
}

const ALWAYS_OPEN_STUDENT_ROUTES = new Set<string>([
  '/ogrenci/ozet',
  '/ogrenci/abonelikler',
  '/ogrenci/profil',
  '/ogrenci/bildirimler',
  '/ogrenci/kesif',
  '/ogrenci/veli-onaylari',
  '/ogrenci/guvenlik',
  '/ogrenci/mesajlar',
  '/ogrenci/destek',
  '/ogrenci/online-egitimler',
  '/ogrenci/etkinlikler',
  '/ogrenci/kutuphane',
  '/ogrenci/magaza',
  '/ogrenci/siparislerim',
]);

export function evaluateStudentEntitlementAccess(
  userData: StudentEntitlementEvaluationInput | null | undefined,
  routeOrFeatureKey: string,
  nowMs: number = Date.now()
): StudentEntitlementEvaluationResult {
  // Kurumsal koçluk alan öğrenciler (Senaryo 2, 4, 5: activeCoachOrgId != null)
  // bireysel çift katmanlı abonelik kilidinden muaftır; Senaryo 3 (OrgA + bağımsız koç) muaf DEĞİLDİR!
  if (userData?.activeCoachOrgId && userData.activeCoachOrgId.trim().length > 0) {
    return { allowed: true, reason: 'institution_exempt' };
  }

  const key = routeOrFeatureKey.trim();

  // ÇABA Kişilik Envanteri istisnası: rota daima açık
  if (key === '/ogrenci/kisilik-analizleri' || key === 'caba_personality_test') {
    return { allowed: true, reason: 'caba_always_open' };
  }

  if (ALWAYS_OPEN_STUDENT_ROUTES.has(key)) {
    return { allowed: true, reason: 'always_open_route' };
  }

  if (!userData?.activeCoachId || userData.activeCoachId.trim().length === 0) {
    return { allowed: false, reason: 'no_coach_assigned' };
  }

  if (!isSubscriptionActive(userData, nowMs)) {
    return { allowed: false, reason: 'subscription_expired' };
  }

  const snapshot = userData.entitlementSnapshot;
  if (!snapshot) {
    // Eski kayıt geriye dönük uyumluluk: plan adına göre şablon çöz
    const planKey = String(userData.subscriptionPlan ?? '').toLowerCase();
    if (planKey === 'gold' || planKey === 'silver' || planKey === 'bronze') {
      return evaluateSnapshotForFeature(
        buildEntitlementSnapshotFromPackage(
          DEFAULT_SUBSCRIPTION_TEMPLATES[planKey],
          userData.isTrial === true
        ),
        key,
        Number(userData.askedAiQuestionsCount ?? 0)
      );
    }
    return { allowed: false, reason: 'feature_not_in_plan' };
  }

  return evaluateSnapshotForFeature(
    snapshot,
    key,
    Number(userData.askedAiQuestionsCount ?? 0)
  );
}

function evaluateSnapshotForFeature(
  snapshot: SubscriptionEntitlementSnapshot,
  key: string,
  askedAiCount: number
): StudentEntitlementEvaluationResult {
  const { features, quotas } = snapshot;

  // AI Özellikleri
  if (
    key === '/ogrenci/yapay-zeka' ||
    key === '/ogrenci/soru-kasasi' ||
    key === 'student_parent_ai_assistant' ||
    key === 'ai_question_quota'
  ) {
    if (!features.student_parent_ai_assistant || quotas.aiQuestionQuota <= 0) {
      return { allowed: false, reason: 'feature_not_in_plan', remainingAiQuestions: 0 };
    }
    const remaining = Math.max(0, quotas.aiQuestionQuota - Math.max(0, askedAiCount));
    if (key === 'ai_question_quota' && remaining <= 0) {
      return { allowed: false, reason: 'ai_quota_exhausted', remainingAiQuestions: 0 };
    }
    return {
      allowed: true,
      reason: 'active_entitlement',
      remainingAiQuestions: remaining,
    };
  }

  if (key === 'institutional_detailed_exam') {
    return features.institutional_detailed_exam
      ? { allowed: true, reason: 'active_entitlement' }
      : { allowed: false, reason: 'feature_not_in_plan' };
  }

  if (key === 'auto_error_remediation_test') {
    return features.auto_error_remediation_test
      ? { allowed: true, reason: 'active_entitlement' }
      : { allowed: false, reason: 'feature_not_in_plan' };
  }

  if (key === 'comprehensive_parent_report') {
    return features.comprehensive_parent_report
      ? { allowed: true, reason: 'active_entitlement' }
      : { allowed: false, reason: 'feature_not_in_plan' };
  }

  if (key === 'weekly_parent_report') {
    return features.weekly_parent_report
      ? { allowed: true, reason: 'active_entitlement' }
      : { allowed: false, reason: 'feature_not_in_plan' };
  }

  if (key === 'time_management_assistants' || key === '/ogrenci/calisma-araclari') {
    return quotas.timeManagementAssistants > 0
      ? { allowed: true, reason: 'active_entitlement' }
      : { allowed: false, reason: 'feature_not_in_plan' };
  }

  if (key === 'supportive_online_programs') {
    return quotas.supportiveOnlinePrograms > 0
      ? { allowed: true, reason: 'active_entitlement' }
      : { allowed: false, reason: 'feature_not_in_plan' };
  }

  if (key === 'personality_analyses') {
    return quotas.personalityAnalyses > 0
      ? { allowed: true, reason: 'active_entitlement' }
      : { allowed: false, reason: 'feature_not_in_plan' };
  }

  // Temel paket özellikleri (haftalık program, temel deneme, aylık rapor)
  if (
    key === '/ogrenci/haftalik-program' ||
    key === '/ogrenci/deneme-analiz' ||
    key === '/ogrenci/raporlar' ||
    key === 'weekly_monthly_tracking' ||
    key === 'basic_exam_tracking' ||
    key === 'monthly_parent_report'
  ) {
    return features.weekly_monthly_tracking || features.basic_exam_tracking
      ? { allowed: true, reason: 'active_entitlement' }
      : { allowed: false, reason: 'feature_not_in_plan' };
  }

  return { allowed: true, reason: 'active_entitlement' };
}

/**
 * Muhasebe Ayrımı (Koç Sistem Kasası vs Öğrenci Tahsilatı):
 * - coachId === 'SYSTEM' && type === 'DEPOSIT' => Platform sistem kredi yüklemesi
 * - coachId !== 'SYSTEM' && type === 'DEPOSIT' => Koçun öğrenciden tahsilatı (öğrenci cüzdanına işlenen)
 * - coachId !== 'SYSTEM' && type === 'WITHDRAWAL' => Öğrenci paket harcaması (koçtan düşen: coachDeductionAmount)
 * Koç Net Kazancı = Öğrenci Tahsilatları - Platform Kesintileri
 */
export function computeCoachLedgerFinancialSummary(
  transactions: readonly DualWalletLedgerTransactionLike[]
): CoachLedgerFinancialSummary {
  let totalSystemDeposits = 0;
  let totalStudentDeposits = 0;
  let totalSystemDeductions = 0;

  for (const tx of transactions) {
    const amount = Math.abs(Number(tx.amount) || 0);
    const txType = String(tx.type ?? '').toUpperCase();
    const legacyType = String(tx.transactionType ?? '').toLowerCase();
    const coachId = tx.coachId ? String(tx.coachId) : null;

    const studentId = tx.studentId ? String(tx.studentId) : null;

    if (
      (coachId === 'SYSTEM' && txType === 'DEPOSIT') ||
      (studentId === 'SYSTEM' && txType === 'DEPOSIT') ||
      legacyType === 'welcome_bonus_1500' ||
      legacyType === 'admin_system_deposit' ||
      (!txType && (legacyType === 'topup' || legacyType === 'deposit'))
    ) {
      totalSystemDeposits += amount;
      continue;
    }

    if (coachId && coachId !== 'SYSTEM' && txType === 'DEPOSIT') {
      totalStudentDeposits += amount;
      continue;
    }

    if (
      (coachId && coachId !== 'SYSTEM' && txType === 'WITHDRAWAL') ||
      (!txType && legacyType === 'coach_28d_activation')
    ) {
      const deduction =
        typeof tx.coachDeductionAmount === 'number' &&
        Number.isFinite(tx.coachDeductionAmount)
          ? Math.max(0, tx.coachDeductionAmount)
          : amount;
      totalSystemDeductions += deduction;
    }
  }

  return {
    totalSystemDeposits: Math.round(totalSystemDeposits * 100) / 100,
    totalStudentDeposits: Math.round(totalStudentDeposits * 100) / 100,
    totalSystemDeductions: Math.round(totalSystemDeductions * 100) / 100,
    coachNetEarnings:
      Math.round((totalStudentDeposits - totalSystemDeductions) * 100) / 100,
  };
}
