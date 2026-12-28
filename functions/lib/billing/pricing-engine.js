"use strict";
// FILE: functions/src/billing/pricing-engine.ts
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_SUBSCRIPTION_TEMPLATES = exports.DEFAULT_SUBSCRIPTION_FEATURE_CATALOG = exports.DEFAULT_DUAL_WALLET_FINANCIAL_POLICY = void 0;
exports.clampNonNegativeInt = clampNonNegativeInt;
exports.resolveEffectiveDeductionParams = resolveEffectiveDeductionParams;
exports.calculateFeaturePackageMinDeduction = calculateFeaturePackageMinDeduction;
exports.calculateStudentPackagePricing = calculateStudentPackagePricing;
exports.resolveTrialAiQuestionQuota = resolveTrialAiQuestionQuota;
exports.buildEntitlementSnapshotFromPackage = buildEntitlementSnapshotFromPackage;
exports.isSubscriptionActiveMillis = isSubscriptionActiveMillis;
exports.DEFAULT_DUAL_WALLET_FINANCIAL_POLICY = {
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
exports.DEFAULT_SUBSCRIPTION_FEATURE_CATALOG = [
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
exports.DEFAULT_SUBSCRIPTION_TEMPLATES = {
    bronze: {
        id: 'bronze',
        templateKey: 'bronze',
        name: 'Akademik Kıvılcım (Bronz)',
        badgeText: 'Başlangıç',
        description: 'Haftalık ve aylık koçluk takibi, temel deneme analizi ve aylık veli raporu.',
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
        description: 'Detaylı deneme analizi, haftalık/aylık veli raporu, 10 kişilik analizi, 2 zaman yönetimi asistanı ve 9 destekleyici online program.',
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
        description: '45 kişilik analizi, 3 zaman yönetimi asistanı, 18 online program, otomatik hata telafi testi, kapsamlı veli raporu, Öğrenci & Veli AI Asistanı ve 140 AI soru kotası.',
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
function clampNonNegativeInt(value) {
    if (!Number.isFinite(value) || value <= 0)
        return 0;
    return Math.floor(value);
}
function resolveEffectiveDeductionParams(params) {
    const rate = typeof params.coachOverrides?.specialDeductionRate === 'number' &&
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
    }
    else if (params.templateKey === 'silver') {
        minSystemDeduction =
            typeof params.coachOverrides?.specialMinDeductionSilver === 'number' &&
                Number.isFinite(params.coachOverrides.specialMinDeductionSilver)
                ? Math.max(0, Math.floor(params.coachOverrides.specialMinDeductionSilver))
                : params.globalPolicy.minSystemDeductionSilver;
    }
    else if (params.templateKey === 'gold') {
        minSystemDeduction =
            typeof params.coachOverrides?.specialMinDeductionGold === 'number' &&
                Number.isFinite(params.coachOverrides.specialMinDeductionGold)
                ? Math.max(0, Math.floor(params.coachOverrides.specialMinDeductionGold))
                : params.globalPolicy.minSystemDeductionGold;
    }
    else {
        minSystemDeduction = Math.max(0, Math.floor(params.customMinDeduction ?? params.globalPolicy.minSystemDeductionBronze));
    }
    return { rate, minSystemDeduction };
}
function calculateFeaturePackageMinDeduction(selection, catalog = exports.DEFAULT_SUBSCRIPTION_FEATURE_CATALOG) {
    let total = 0;
    for (const item of catalog) {
        if (!item.isActive)
            continue;
        if (item.kind === 'boolean') {
            const enabled = Boolean(selection.features[item.key]);
            if (enabled) {
                total += Math.max(0, Math.floor(item.baseMinDeduction28d));
            }
            continue;
        }
        let quotaVal = 0;
        if (item.key === 'personality_analyses') {
            quotaVal = clampNonNegativeInt(selection.quotas.personalityAnalyses ?? 0);
        }
        else if (item.key === 'time_management_assistants') {
            quotaVal = clampNonNegativeInt(selection.quotas.timeManagementAssistants ?? 0);
        }
        else if (item.key === 'supportive_online_programs') {
            quotaVal = clampNonNegativeInt(selection.quotas.supportiveOnlinePrograms ?? 0);
        }
        else if (item.key === 'ai_question_quota') {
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
function calculateStudentPackagePricing(input) {
    const coachOriginalPrice = Math.max(0, Math.floor(input.coachOriginalPrice || 0));
    const studentSpecialDiscountPercent = Math.min(100, Math.max(0, Number(input.studentSpecialDiscountPercent ?? 0) || 0));
    const systemDeductionRate = Math.max(0, Math.min(100, Number(input.systemDeductionRate ?? 20) || 0));
    const minSystemDeduction = Math.max(0, Math.floor(input.minSystemDeduction || 0));
    const discountPayer = input.discountPayer ?? 'system';
    const studentSpecialDiscountAmount = Math.floor(coachOriginalPrice * (studentSpecialDiscountPercent / 100));
    const studentPriceBeforeCoupon = Math.max(0, coachOriginalPrice - studentSpecialDiscountAmount);
    const percentageBasedDeduction = Math.floor(coachOriginalPrice * (systemDeductionRate / 100));
    const basePlatformDeduction = Math.max(percentageBasedDeduction, minSystemDeduction);
    let rawCouponDiscount = 0;
    if (input.couponDiscountType === 'percent' && (input.couponDiscountValue ?? 0) > 0) {
        const pct = Math.min(100, Math.max(0, Number(input.couponDiscountValue) || 0));
        rawCouponDiscount = Math.floor(studentPriceBeforeCoupon * (pct / 100));
    }
    else if (input.couponDiscountType === 'fixed' &&
        (input.couponDiscountValue ?? 0) > 0) {
        rawCouponDiscount = Math.floor(Number(input.couponDiscountValue) || 0);
    }
    const couponDiscountAmount = Math.min(studentPriceBeforeCoupon, Math.max(0, rawCouponDiscount));
    const finalStudentPrice = Math.max(0, studentPriceBeforeCoupon - couponDiscountAmount);
    const totalCouponDiscount = studentPriceBeforeCoupon - finalStudentPrice;
    let totalCoachDeduction = basePlatformDeduction;
    if (discountPayer === 'system') {
        totalCoachDeduction = Math.max(0, basePlatformDeduction - totalCouponDiscount);
    }
    else if (discountPayer === 'coach') {
        totalCoachDeduction = basePlatformDeduction;
    }
    else if (discountPayer === 'proportional') {
        totalCoachDeduction =
            studentPriceBeforeCoupon > 0
                ? Math.round(basePlatformDeduction * (finalStudentPrice / studentPriceBeforeCoupon))
                : 0;
    }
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
        coachEstimatedNetMargin: finalStudentPrice - totalCoachDeduction,
    };
}
function resolveTrialAiQuestionQuota(pkg) {
    if (pkg.quotas.aiQuestionQuota <= 0)
        return 0;
    if (pkg.quotas.trialAiQuestionQuota > 0) {
        return pkg.quotas.trialAiQuestionQuota;
    }
    return Math.max(1, Math.round(pkg.quotas.aiQuestionQuota * 0.15));
}
function buildEntitlementSnapshotFromPackage(pkg, isTrial) {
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
function isSubscriptionActiveMillis(statusRaw, endDateRaw, nowMs = Date.now()) {
    const status = String(statusRaw ?? '').toLowerCase();
    if (status !== 'active' && status !== 'trial')
        return false;
    if (!endDateRaw)
        return false;
    if (typeof endDateRaw === 'number')
        return endDateRaw > nowMs;
    if (typeof endDateRaw === 'object' &&
        endDateRaw !== null &&
        'toMillis' in endDateRaw &&
        typeof endDateRaw.toMillis === 'function') {
        return endDateRaw.toMillis() > nowMs;
    }
    if (typeof endDateRaw === 'string') {
        const ms = Date.parse(endDateRaw);
        return Number.isFinite(ms) && ms > nowMs;
    }
    return false;
}
//# sourceMappingURL=pricing-engine.js.map