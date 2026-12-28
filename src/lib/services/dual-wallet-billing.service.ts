// FILE: src/lib/services/dual-wallet-billing.service.ts
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import type { WalletDoc, WalletTransactionDoc } from '@/lib/types/domains/commerce';
import type { ProviderProfileDoc, UserDoc } from '@/lib/types/domains/identity';
import { resolveBestProviderDisplayName } from '@/lib/utils/provider-display-name';
import {
  calculateFeaturePackageMinDeduction,
  DEFAULT_DUAL_WALLET_FINANCIAL_POLICY,
  DEFAULT_SUBSCRIPTION_FEATURE_CATALOG,
  DEFAULT_SUBSCRIPTION_TEMPLATES,
  type CoachPricingOverrides,
  type DiscountPayerPolicy,
  type DualWalletFinancialPolicy,
  type SubscriptionEntitlementSnapshot,
  type SubscriptionFeatureCatalogItem,
  type SubscriptionPackageDefinition,
  type SubscriptionTemplateKey,
} from '@/lib/utils/dual-wallet-pricing';

export interface CoachAccountFinancialRow {
  uid: string;
  fullName: string;
  email: string;
  city: string;
  approvalStatus: string;
  cashBalance: number;
  bonusBalance: number;
  systemBalance: number;
  overrides: CoachPricingOverrides;
}

export interface CoachPortfolioStudentWalletRow {
  studentId: string;
  fullName: string;
  email: string;
  walletBalance: number;
  subscriptionStatus: string;
  subscriptionPlan: string | null;
  subscriptionPackageId: string | null;
  subscriptionEndDateMs: number | null;
  isTrial: boolean;
  autoRenew: boolean;
  specialDiscounts: Record<string, number>;
}

export interface StudentDualWalletViewBundle {
  studentProfile: UserDoc | null;
  walletBalance: number;
  activeCoachId: string | null;
  activeCoachName: string | null;
  activeCoachOrgId: string | null;
  activeCoachOrgName: string | null;
  subscriptionStatus: string;
  subscriptionPlan: string | null;
  subscriptionPackageId: string | null;
  subscriptionEndDateMs: number | null;
  isTrial: boolean;
  hasUsedTrial: boolean;
  autoRenew: boolean;
  askedAiQuestionsCount: number;
  entitlementSnapshot: SubscriptionEntitlementSnapshot | null;
  specialDiscounts: Record<string, number>;
  subscriptionHistory: Array<{
    action: string;
    packageId: string;
    packageName?: string;
    dateIso: string;
    amountPaid?: number;
    couponCode?: string | null;
  }>;
  packages: SubscriptionPackageDefinition[];
  globalPolicy: DualWalletFinancialPolicy;
  coachOverrides: CoachPricingOverrides;
  transactions: WalletTransactionDoc[];
}

function toMillisSafe(val: unknown): number | null {
  if (!val) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (
    typeof val === 'object' &&
    val !== null &&
    'toMillis' in val &&
    typeof (val as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

class DualWalletBillingService {
  async getGlobalFinancialPolicy(): Promise<DualWalletFinancialPolicy> {
    const snap = await getDoc(doc(db, 'system_settings', 'financial')).catch(() => null);
    if (!snap || !snap.exists()) {
      return { ...DEFAULT_DUAL_WALLET_FINANCIAL_POLICY };
    }
    const raw = snap.data() as Record<string, unknown>;
    const cfg = (raw.config && typeof raw.config === 'object'
      ? raw.config
      : raw) as Record<string, unknown>;

    const discountPayerRaw = String(cfg.discountPayer ?? 'system');
    const discountPayer: DiscountPayerPolicy =
      discountPayerRaw === 'coach' || discountPayerRaw === 'proportional'
        ? discountPayerRaw
        : 'system';

    return {
      systemDeductionRate:
        typeof cfg.systemDeductionRate === 'number'
          ? cfg.systemDeductionRate
          : DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.systemDeductionRate,
      minSystemDeductionBronze:
        typeof cfg.minSystemDeductionBronze === 'number'
          ? cfg.minSystemDeductionBronze
          : DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.minSystemDeductionBronze,
      minSystemDeductionSilver:
        typeof cfg.minSystemDeductionSilver === 'number'
          ? cfg.minSystemDeductionSilver
          : DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.minSystemDeductionSilver,
      minSystemDeductionGold:
        typeof cfg.minSystemDeductionGold === 'number'
          ? cfg.minSystemDeductionGold
          : DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.minSystemDeductionGold,
      discountPayer,
      criticalCoachBalanceThreshold:
        typeof cfg.criticalCoachBalanceThreshold === 'number'
          ? cfg.criticalCoachBalanceThreshold
          : DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.criticalCoachBalanceThreshold,
      subscriptionDurationDays:
        typeof cfg.subscriptionDurationDays === 'number'
          ? cfg.subscriptionDurationDays
          : DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.subscriptionDurationDays,
      trialDurationDays:
        typeof cfg.trialDurationDays === 'number'
          ? cfg.trialDurationDays
          : DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.trialDurationDays,
      subscriptionDaysBeforeReminder:
        typeof cfg.subscriptionDaysBeforeReminder === 'number'
          ? cfg.subscriptionDaysBeforeReminder
          : DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.subscriptionDaysBeforeReminder,
    };
  }

  async getFeatureCatalog(): Promise<SubscriptionFeatureCatalogItem[]> {
    const snap = await getDoc(doc(db, 'system_settings', 'subscription_features')).catch(
      () => null
    );
    if (!snap || !snap.exists()) {
      return DEFAULT_SUBSCRIPTION_FEATURE_CATALOG.map((item) => ({ ...item }));
    }
    const raw = snap.data() as Record<string, unknown>;
    const cfg = (raw.config && typeof raw.config === 'object'
      ? raw.config
      : raw) as Record<string, unknown>;
    const list = Array.isArray(cfg.features) ? cfg.features : null;
    if (!list || list.length === 0) {
      return DEFAULT_SUBSCRIPTION_FEATURE_CATALOG.map((item) => ({ ...item }));
    }
    return list.map((entry) => {
      const item = (entry ?? {}) as Partial<SubscriptionFeatureCatalogItem>;
      const fallback =
        DEFAULT_SUBSCRIPTION_FEATURE_CATALOG.find((d) => d.key === item.key) ??
        DEFAULT_SUBSCRIPTION_FEATURE_CATALOG[0];
      return {
        ...fallback,
        ...item,
        key: fallback.key,
        kind: fallback.kind,
        category: fallback.category,
      };
    });
  }

  async saveAdminFeatureCatalogAndPolicy(params: {
    actorUid: string;
    features: SubscriptionFeatureCatalogItem[];
    policy: DualWalletFinancialPolicy;
  }): Promise<void> {
    const now = serverTimestamp();

    await setDoc(
      doc(db, 'system_settings', 'subscription_features'),
      {
        id: 'subscription_features',
        config: {
          features: params.features,
        },
        updatedAt: now,
        updatedBy: params.actorUid,
      },
      { merge: true }
    );

    const existingFin = await getDoc(doc(db, 'system_settings', 'financial')).catch(
      () => null
    );
    const prevCfg = ((existingFin?.data()?.config ?? {}) as Record<string, unknown>);

    await setDoc(
      doc(db, 'system_settings', 'financial'),
      {
        id: 'financial',
        config: {
          ...prevCfg,
          systemDeductionRate: params.policy.systemDeductionRate,
          minSystemDeductionBronze: params.policy.minSystemDeductionBronze,
          minSystemDeductionSilver: params.policy.minSystemDeductionSilver,
          minSystemDeductionGold: params.policy.minSystemDeductionGold,
          discountPayer: params.policy.discountPayer,
          criticalCoachBalanceThreshold: params.policy.criticalCoachBalanceThreshold,
          subscriptionDaysBeforeReminder: params.policy.subscriptionDaysBeforeReminder,
        },
        updatedAt: now,
        updatedBy: params.actorUid,
      },
      { merge: true }
    );
  }

  async listCoachesForAdminFinance(maxRows = 50): Promise<CoachAccountFinancialRow[]> {
    const providerSnap = await getDocs(
      query(
        collection(db, 'provider_profiles'),
        where('isDeleted', '==', false),
        limit(maxRows)
      )
    );

    const rows: CoachAccountFinancialRow[] = [];
    for (const pDoc of providerSnap.docs) {
      const uid = pDoc.id;
      const [uSnap, wSnap] = await Promise.all([
        getDoc(doc(db, 'users', uid)).catch(() => null),
        getDoc(doc(db, 'wallets', uid)).catch(() => null),
      ]);
      const uData = (uSnap?.data() ?? {}) as Record<string, unknown>;
      const wData = (wSnap?.data() ?? {}) as Partial<WalletDoc>;
      const cash = Number(wData.cashBalance ?? 0) || 0;
      const bonus = Number(wData.bonusBalance ?? 0) || 0;
      const sysBal =
        wSnap?.exists()
          ? Math.round((cash + bonus) * 100) / 100
          : Number(uData.systemBalance ?? 0) || 0;

      const fullName =
        `${String(uData.firstName ?? '')} ${String(uData.lastName ?? '')}`.trim() ||
        String(uData.email ?? 'Eğitim Koçu');

      rows.push({
        uid,
        fullName,
        email: String(uData.email ?? ''),
        city: String(uData.city ?? pDoc.data()?.city ?? ''),
        approvalStatus: String(uData.approvalStatus ?? 'approved'),
        cashBalance: cash,
        bonusBalance: bonus,
        systemBalance: sysBal,
        overrides: {
          specialDeductionRate:
            typeof uData.specialDeductionRate === 'number'
              ? uData.specialDeductionRate
              : null,
          specialMinDeductionBronze:
            typeof uData.specialMinDeductionBronze === 'number'
              ? uData.specialMinDeductionBronze
              : null,
          specialMinDeductionSilver:
            typeof uData.specialMinDeductionSilver === 'number'
              ? uData.specialMinDeductionSilver
              : null,
          specialMinDeductionGold:
            typeof uData.specialMinDeductionGold === 'number'
              ? uData.specialMinDeductionGold
              : null,
        },
      });
    }

    rows.sort((a, b) => a.fullName.localeCompare(b.fullName, 'tr'));
    return rows;
  }

  resolveCoachPackages(params: {
    providerData: Record<string, unknown> | null | undefined;
    globalPolicy: DualWalletFinancialPolicy;
    featureCatalog: readonly SubscriptionFeatureCatalogItem[];
  }): SubscriptionPackageDefinition[] {
    const templatePrices = (params.providerData?.subscriptionTemplatePrices ?? {}) as Record<
      string,
      unknown
    >;

    const templates: SubscriptionPackageDefinition[] = (
      ['bronze', 'silver', 'gold'] as SubscriptionTemplateKey[]
    ).map((key) => {
      const base = DEFAULT_SUBSCRIPTION_TEMPLATES[key];
      const minDed =
        key === 'bronze'
          ? params.globalPolicy.minSystemDeductionBronze
          : key === 'silver'
            ? params.globalPolicy.minSystemDeductionSilver
            : params.globalPolicy.minSystemDeductionGold;
      const overridePrice = templatePrices[key];
      const listPrice =
        typeof overridePrice === 'number' &&
        Number.isFinite(overridePrice) &&
        overridePrice >= minDed
          ? Math.floor(overridePrice)
          : base.listPrice;
      return {
        ...base,
        listPrice,
        minSystemDeduction: minDed,
      };
    });

    const rawCustom = Array.isArray(params.providerData?.customPackages)
      ? (params.providerData?.customPackages as Array<Record<string, unknown>>)
      : [];

    const customs: SubscriptionPackageDefinition[] = [];
    for (const item of rawCustom) {
      if (!item || item.isActive === false) continue;
      const id = typeof item.id === 'string' ? item.id : '';
      const name = typeof item.name === 'string' ? item.name : '';
      if (!id || !name) continue;
      const featuresObj = (item.features ?? {}) as Record<string, unknown>;
      const quotasObj = (item.quotas ?? {}) as Record<string, unknown>;

      const features = {
        weekly_monthly_tracking: featuresObj.weekly_monthly_tracking !== false,
        basic_exam_tracking: featuresObj.basic_exam_tracking !== false,
        monthly_parent_report: featuresObj.monthly_parent_report === true,
        institutional_detailed_exam: featuresObj.institutional_detailed_exam === true,
        weekly_parent_report: featuresObj.weekly_parent_report === true,
        auto_error_remediation_test: featuresObj.auto_error_remediation_test === true,
        comprehensive_parent_report: featuresObj.comprehensive_parent_report === true,
        student_parent_ai_assistant: featuresObj.student_parent_ai_assistant === true,
      };
      const aiQuota = Math.max(0, Math.floor(Number(quotasObj.aiQuestionQuota ?? 0) || 0));
      const quotas = {
        personalityAnalyses: Math.max(
          0,
          Math.floor(Number(quotasObj.personalityAnalyses ?? 0) || 0)
        ),
        timeManagementAssistants: Math.max(
          0,
          Math.floor(Number(quotasObj.timeManagementAssistants ?? 0) || 0)
        ),
        supportiveOnlinePrograms: Math.max(
          0,
          Math.floor(Number(quotasObj.supportiveOnlinePrograms ?? 0) || 0)
        ),
        aiQuestionQuota: aiQuota,
        trialAiQuestionQuota:
          aiQuota > 0
            ? Math.max(
                1,
                Math.floor(
                  Number(quotasObj.trialAiQuestionQuota ?? Math.round(aiQuota * 0.15)) ||
                    Math.round(aiQuota * 0.15)
                )
              )
            : 0,
      };

      const computedMin = calculateFeaturePackageMinDeduction(
        { features, quotas },
        params.featureCatalog
      );
      const minSystemDeduction = Math.max(
        computedMin,
        Math.floor(Number(item.minSystemDeduction ?? 0) || 0)
      );
      const listPrice = Math.max(
        minSystemDeduction,
        Math.floor(Number(item.listPrice ?? minSystemDeduction) || minSystemDeduction)
      );

      customs.push({
        id,
        templateKey: 'custom',
        name,
        badgeText: typeof item.badgeText === 'string' ? item.badgeText : 'Özel Paket',
        description: typeof item.description === 'string' ? item.description : '',
        listPrice,
        minSystemDeduction,
        durationDays: 28,
        features,
        quotas,
        isActive: true,
        isCustom: true,
      });
    }

    return [...templates, ...customs];
  }

  async getCoachPackagesAndPolicy(coachUid: string): Promise<{
    packages: SubscriptionPackageDefinition[];
    globalPolicy: DualWalletFinancialPolicy;
    featureCatalog: SubscriptionFeatureCatalogItem[];
    coachOverrides: CoachPricingOverrides;
  }> {
    const [pSnap, uSnap, globalPolicy, featureCatalog] = await Promise.all([
      getDoc(doc(db, 'provider_profiles', coachUid)).catch(() => null),
      getDoc(doc(db, 'users', coachUid)).catch(() => null),
      this.getGlobalFinancialPolicy(),
      this.getFeatureCatalog(),
    ]);

    const uData = (uSnap?.data() ?? {}) as Record<string, unknown>;
    const coachOverrides: CoachPricingOverrides = {
      specialDeductionRate:
        typeof uData.specialDeductionRate === 'number' ? uData.specialDeductionRate : null,
      specialMinDeductionBronze:
        typeof uData.specialMinDeductionBronze === 'number'
          ? uData.specialMinDeductionBronze
          : null,
      specialMinDeductionSilver:
        typeof uData.specialMinDeductionSilver === 'number'
          ? uData.specialMinDeductionSilver
          : null,
      specialMinDeductionGold:
        typeof uData.specialMinDeductionGold === 'number'
          ? uData.specialMinDeductionGold
          : null,
    };

    const packages = this.resolveCoachPackages({
      providerData: pSnap?.exists() ? (pSnap.data() as Record<string, unknown>) : null,
      globalPolicy,
      featureCatalog,
    });

    return { packages, globalPolicy, featureCatalog, coachOverrides };
  }

  async listCoachStudentWallets(
    coachUid: string
  ): Promise<CoachPortfolioStudentWalletRow[]> {
    const linksSnap = await getDocs(
      query(
        collection(db, 'student_provider_links'),
        where('providerId', '==', coachUid),
        where('providerRole', '==', 'coach'),
        where('isDeleted', '==', false),
        limit(100)
      )
    );

    const activeLinks = linksSnap.docs.filter((d) => {
      const status = String(d.data()?.accessStatus ?? '');
      return status === 'active' || status === 'grace_period' || status === 'frozen_locked';
    });

    const rows: CoachPortfolioStudentWalletRow[] = [];
    for (const lDoc of activeLinks) {
      const lData = lDoc.data() as Record<string, unknown>;
      const studentId = String(lData.studentId ?? '');
      if (!studentId) continue;

      const sSnap = await getDoc(doc(db, 'users', studentId)).catch(() => null);
      const sData = (sSnap?.data() ?? {}) as Record<string, unknown>;
      const snapInfo = (lData.studentSnapshot ?? {}) as Record<string, unknown>;
      const fullName =
        `${String(sData.firstName ?? '')} ${String(sData.lastName ?? '')}`.trim() ||
        String(snapInfo.fullName ?? 'Öğrenci');

      rows.push({
        studentId,
        fullName,
        email: String(sData.email ?? snapInfo.email ?? ''),
        walletBalance: Number(sData.walletBalance ?? 0) || 0,
        subscriptionStatus: String(sData.subscriptionStatus ?? 'none'),
        subscriptionPlan:
          typeof sData.subscriptionPlan === 'string' ? sData.subscriptionPlan : null,
        subscriptionPackageId:
          typeof sData.subscriptionPackageId === 'string'
            ? sData.subscriptionPackageId
            : null,
        subscriptionEndDateMs: toMillisSafe(sData.subscriptionEndDate),
        isTrial: sData.isTrial === true,
        autoRenew: sData.autoRenew !== false,
        specialDiscounts: ((sData.specialDiscounts ?? {}) as Record<string, number>),
      });
    }

    rows.sort((a, b) => a.fullName.localeCompare(b.fullName, 'tr'));
    return rows;
  }

  async listCoachDualWalletTransactions(
    coachUid: string,
    maxRows = 50
  ): Promise<WalletTransactionDoc[]> {
    const [byWallet, byCoach] = await Promise.all([
      getDocs(
        query(
          collection(db, 'wallet_transactions'),
          where('walletId', '==', coachUid),
          orderBy('createdAt', 'desc'),
          limit(maxRows)
        )
      ).catch(() => null),
      getDocs(
        query(
          collection(db, 'wallet_transactions'),
          where('coachId', '==', coachUid),
          orderBy('createdAt', 'desc'),
          limit(maxRows)
        )
      ).catch(() => null),
    ]);

    const map = new Map<string, WalletTransactionDoc>();
    for (const snap of [byWallet, byCoach]) {
      if (!snap) continue;
      for (const d of snap.docs) {
        map.set(d.id, { id: d.id, ...(d.data() as Omit<WalletTransactionDoc, 'id'>) });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      const aMs = toMillisSafe(a.createdAt) ?? 0;
      const bMs = toMillisSafe(b.createdAt) ?? 0;
      return bMs - aMs;
    });
  }

  async getStudentDualWalletBundle(
    studentUid: string
  ): Promise<StudentDualWalletViewBundle> {
    const [sSnap, globalPolicy, featureCatalog, studentTxSnap] = await Promise.all([
      getDoc(doc(db, 'users', studentUid)).catch(() => null),
      this.getGlobalFinancialPolicy(),
      this.getFeatureCatalog(),
      getDocs(
        query(
          collection(db, 'wallet_transactions'),
          where('studentId', '==', studentUid),
          orderBy('createdAt', 'desc'),
          limit(30)
        )
      ).catch(() => null),
    ]);

    const sData = (sSnap?.data() ?? null) as UserDoc | null;
    const activeCoachId = sData?.activeCoachId ?? null;
    const activeCoachOrgId = sData?.activeCoachOrgId ?? null;

    let activeCoachOrgName: string | null = null;
    if (activeCoachOrgId) {
      const orgSnap = await getDoc(doc(db, 'organizations', activeCoachOrgId)).catch(
        () => null
      );
      if (orgSnap?.exists()) {
        const orgData = orgSnap.data() as Record<string, unknown>;
        activeCoachOrgName =
          typeof orgData.name === 'string' && orgData.name.trim()
            ? orgData.name.trim()
            : null;
      }
    }

    let activeCoachName: string | null = null;
    let packages: SubscriptionPackageDefinition[] = [];
    let coachOverrides: CoachPricingOverrides = {};

    if (activeCoachId) {
      const [cUserSnap, cProviderSnap] = await Promise.all([
        getDoc(doc(db, 'users', activeCoachId)).catch(() => null),
        getDoc(doc(db, 'provider_profiles', activeCoachId)).catch(() => null),
      ]);
      const cUser = (cUserSnap?.data() ?? {}) as Record<string, unknown>;
      const cProvider = cProviderSnap?.exists()
        ? (cProviderSnap.data() as ProviderProfileDoc)
        : null;
      activeCoachName = resolveBestProviderDisplayName({
        user: cUser,
        profile: cProvider,
        role: 'coach',
      });
      coachOverrides = {
        specialDeductionRate:
          typeof cUser.specialDeductionRate === 'number'
            ? cUser.specialDeductionRate
            : null,
        specialMinDeductionBronze:
          typeof cUser.specialMinDeductionBronze === 'number'
            ? cUser.specialMinDeductionBronze
            : null,
        specialMinDeductionSilver:
          typeof cUser.specialMinDeductionSilver === 'number'
            ? cUser.specialMinDeductionSilver
            : null,
        specialMinDeductionGold:
          typeof cUser.specialMinDeductionGold === 'number'
            ? cUser.specialMinDeductionGold
            : null,
      };
      packages = this.resolveCoachPackages({
        providerData: cProviderSnap?.exists()
          ? (cProviderSnap.data() as Record<string, unknown>)
          : null,
        globalPolicy,
        featureCatalog,
      });
    } else {
      // Koçu henüz yoksa platformun varsayılan referans paketlerini göster
      packages = this.resolveCoachPackages({
        providerData: null,
        globalPolicy,
        featureCatalog,
      });
    }

    const transactions: WalletTransactionDoc[] = studentTxSnap
      ? studentTxSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<WalletTransactionDoc, 'id'>),
        }))
      : [];

    const rawHistory = Array.isArray(sData?.subscriptionHistory)
      ? sData.subscriptionHistory
      : [];
    const subscriptionHistory = rawHistory
      .map((entry) => ({
        action: String(entry.action ?? 'started'),
        packageId: String(entry.packageId ?? ''),
        packageName:
          typeof entry.packageName === 'string' ? entry.packageName : undefined,
        dateIso: String(entry.dateIso ?? ''),
        amountPaid: typeof entry.amountPaid === 'number' ? entry.amountPaid : 0,
        couponCode:
          typeof entry.couponCode === 'string' ? entry.couponCode : null,
      }))
      .reverse();

    return {
      studentProfile: sData,
      walletBalance: Number(sData?.walletBalance ?? 0) || 0,
      activeCoachId,
      activeCoachName,
      activeCoachOrgId,
      activeCoachOrgName,
      subscriptionStatus: String(sData?.subscriptionStatus ?? 'none'),
      subscriptionPlan: sData?.subscriptionPlan ?? null,
      subscriptionPackageId: sData?.subscriptionPackageId ?? null,
      subscriptionEndDateMs: toMillisSafe(sData?.subscriptionEndDate),
      isTrial: sData?.isTrial === true,
      hasUsedTrial: sData?.hasUsedTrial === true,
      autoRenew: sData?.autoRenew !== false,
      askedAiQuestionsCount: Number(sData?.askedAiQuestionsCount ?? 0) || 0,
      entitlementSnapshot:
        (sData?.entitlementSnapshot as SubscriptionEntitlementSnapshot | null) ?? null,
      specialDiscounts: (sData?.specialDiscounts ?? {}) as Record<string, number>,
      subscriptionHistory,
      packages,
      globalPolicy,
      coachOverrides,
      transactions,
    };
  }
}

export const dualWalletBillingService = new DualWalletBillingService();
