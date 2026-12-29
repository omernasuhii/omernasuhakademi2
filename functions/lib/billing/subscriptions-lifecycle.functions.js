"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.toggleStudentAutoRenew = exports.checkAndRenewStudentSubscription = exports.purchaseOrUpgradeStudentSubscription = exports.startStudentFreeTrial = void 0;
exports.isAdminAuthToken = isAdminAuthToken;
exports.loadGlobalFinancialPolicy = loadGlobalFinancialPolicy;
exports.loadFeatureCatalog = loadFeatureCatalog;
exports.resolveCoachPackagesFromDocs = resolveCoachPackagesFromDocs;
exports.extractCoachOverrides = extractCoachOverrides;
exports.readCoachBalances = readCoachBalances;
exports.deductFromCoachBuckets = deductFromCoachBuckets;
exports.runAutoRenewIfDue = runAutoRenewIfDue;
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const pricing_engine_js_1 = require("./pricing-engine.js");
const REGION = 'europe-west1';
const DAY_MS = 24 * 60 * 60 * 1000;
function isAdminAuthToken(token) {
    if (!token)
        return false;
    const bootstrapEmail = process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
    const email = typeof token.email === 'string' ? token.email.trim().toLowerCase() : '';
    return (token.isSuperAdmin === true ||
        token.isHqAdmin === true ||
        token.role === 'super_admin' ||
        token.role === 'hq_admin' ||
        (bootstrapEmail.length > 0 &&
            email === bootstrapEmail &&
            token.email_verified === true));
}
async function loadGlobalFinancialPolicy(database, tx) {
    const ref = database.collection('system_settings').doc('financial');
    const snap = tx ? await tx.get(ref) : await ref.get();
    if (!snap.exists) {
        return { ...pricing_engine_js_1.DEFAULT_DUAL_WALLET_FINANCIAL_POLICY };
    }
    const raw = snap.data() ?? {};
    const cfg = (raw.config && typeof raw.config === 'object'
        ? raw.config
        : raw);
    const discountPayerRaw = String(cfg.discountPayer ?? 'system');
    const discountPayer = discountPayerRaw === 'coach' || discountPayerRaw === 'proportional'
        ? discountPayerRaw
        : 'system';
    return {
        systemDeductionRate: typeof cfg.systemDeductionRate === 'number' && Number.isFinite(cfg.systemDeductionRate)
            ? cfg.systemDeductionRate
            : pricing_engine_js_1.DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.systemDeductionRate,
        minSystemDeductionBronze: typeof cfg.minSystemDeductionBronze === 'number' &&
            Number.isFinite(cfg.minSystemDeductionBronze)
            ? cfg.minSystemDeductionBronze
            : pricing_engine_js_1.DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.minSystemDeductionBronze,
        minSystemDeductionSilver: typeof cfg.minSystemDeductionSilver === 'number' &&
            Number.isFinite(cfg.minSystemDeductionSilver)
            ? cfg.minSystemDeductionSilver
            : pricing_engine_js_1.DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.minSystemDeductionSilver,
        minSystemDeductionGold: typeof cfg.minSystemDeductionGold === 'number' &&
            Number.isFinite(cfg.minSystemDeductionGold)
            ? cfg.minSystemDeductionGold
            : pricing_engine_js_1.DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.minSystemDeductionGold,
        discountPayer,
        criticalCoachBalanceThreshold: typeof cfg.criticalCoachBalanceThreshold === 'number' &&
            Number.isFinite(cfg.criticalCoachBalanceThreshold)
            ? cfg.criticalCoachBalanceThreshold
            : pricing_engine_js_1.DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.criticalCoachBalanceThreshold,
        subscriptionDurationDays: typeof cfg.subscriptionDurationDays === 'number' &&
            Number.isFinite(cfg.subscriptionDurationDays) &&
            cfg.subscriptionDurationDays > 0
            ? cfg.subscriptionDurationDays
            : pricing_engine_js_1.DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.subscriptionDurationDays,
        trialDurationDays: typeof cfg.trialDurationDays === 'number' &&
            Number.isFinite(cfg.trialDurationDays) &&
            cfg.trialDurationDays > 0
            ? cfg.trialDurationDays
            : pricing_engine_js_1.DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.trialDurationDays,
        subscriptionDaysBeforeReminder: typeof cfg.subscriptionDaysBeforeReminder === 'number' &&
            Number.isFinite(cfg.subscriptionDaysBeforeReminder) &&
            cfg.subscriptionDaysBeforeReminder > 0
            ? cfg.subscriptionDaysBeforeReminder
            : pricing_engine_js_1.DEFAULT_DUAL_WALLET_FINANCIAL_POLICY.subscriptionDaysBeforeReminder,
    };
}
async function loadFeatureCatalog(database, tx) {
    const ref = database.collection('system_settings').doc('subscription_features');
    const snap = tx ? await tx.get(ref) : await ref.get();
    if (!snap.exists) {
        return pricing_engine_js_1.DEFAULT_SUBSCRIPTION_FEATURE_CATALOG.map((item) => ({ ...item }));
    }
    const raw = snap.data() ?? {};
    const cfg = (raw.config && typeof raw.config === 'object'
        ? raw.config
        : raw);
    const list = Array.isArray(cfg.features) ? cfg.features : null;
    if (!list || list.length === 0) {
        return pricing_engine_js_1.DEFAULT_SUBSCRIPTION_FEATURE_CATALOG.map((item) => ({ ...item }));
    }
    return list.map((entry) => {
        const item = (entry ?? {});
        const fallback = pricing_engine_js_1.DEFAULT_SUBSCRIPTION_FEATURE_CATALOG.find((d) => d.key === item.key) ??
            pricing_engine_js_1.DEFAULT_SUBSCRIPTION_FEATURE_CATALOG[0];
        return {
            key: fallback.key,
            label: typeof item.label === 'string' && item.label.trim() ? item.label : fallback.label,
            description: typeof item.description === 'string' ? item.description : fallback.description,
            kind: fallback.kind,
            category: fallback.category,
            baseMinDeduction28d: typeof item.baseMinDeduction28d === 'number' &&
                Number.isFinite(item.baseMinDeduction28d)
                ? Math.max(0, Math.floor(item.baseMinDeduction28d))
                : fallback.baseMinDeduction28d,
            unitMinDeduction28d: typeof item.unitMinDeduction28d === 'number' &&
                Number.isFinite(item.unitMinDeduction28d)
                ? Math.max(0, Math.floor(item.unitMinDeduction28d))
                : fallback.unitMinDeduction28d,
            unitStep: typeof item.unitStep === 'number' && item.unitStep > 0
                ? Math.floor(item.unitStep)
                : fallback.unitStep,
            maxQuota: typeof item.maxQuota === 'number' && item.maxQuota > 0
                ? Math.floor(item.maxQuota)
                : fallback.maxQuota,
            isActive: item.isActive !== false,
        };
    });
}
function resolveCoachPackagesFromDocs(params) {
    const templatePrices = (params.providerData?.subscriptionTemplatePrices ?? {});
    const templates = ['bronze', 'silver', 'gold'].map((key) => {
        const base = pricing_engine_js_1.DEFAULT_SUBSCRIPTION_TEMPLATES[key];
        const customPriceRaw = templatePrices[key];
        const minDed = key === 'bronze'
            ? params.globalPolicy.minSystemDeductionBronze
            : key === 'silver'
                ? params.globalPolicy.minSystemDeductionSilver
                : params.globalPolicy.minSystemDeductionGold;
        const listPrice = typeof customPriceRaw === 'number' && Number.isFinite(customPriceRaw) && customPriceRaw >= minDed
            ? Math.floor(customPriceRaw)
            : base.listPrice;
        return {
            ...base,
            listPrice,
            minSystemDeduction: minDed,
        };
    });
    const rawCustom = Array.isArray(params.providerData?.customPackages)
        ? params.providerData?.customPackages
        : [];
    const customPackages = [];
    for (const item of rawCustom) {
        if (!item || item.isActive === false)
            continue;
        const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
        const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : '';
        if (!id || !name)
            continue;
        const featuresObj = (item.features ?? {});
        const quotasObj = (item.quotas ?? {});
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
            personalityAnalyses: Math.max(0, Math.floor(Number(quotasObj.personalityAnalyses ?? 0) || 0)),
            timeManagementAssistants: Math.max(0, Math.floor(Number(quotasObj.timeManagementAssistants ?? 0) || 0)),
            supportiveOnlinePrograms: Math.max(0, Math.floor(Number(quotasObj.supportiveOnlinePrograms ?? 0) || 0)),
            aiQuestionQuota: aiQuota,
            trialAiQuestionQuota: aiQuota > 0
                ? Math.max(1, Math.floor(Number(quotasObj.trialAiQuestionQuota ?? Math.round(aiQuota * 0.15)) ||
                    Math.round(aiQuota * 0.15)))
                : 0,
        };
        const computedMin = (0, pricing_engine_js_1.calculateFeaturePackageMinDeduction)({ features, quotas }, params.featureCatalog);
        const minSystemDeduction = Math.max(computedMin, Math.floor(Number(item.minSystemDeduction ?? 0) || 0));
        const listPrice = Math.max(minSystemDeduction, Math.floor(Number(item.listPrice ?? minSystemDeduction) || minSystemDeduction));
        customPackages.push({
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
    return [...templates, ...customPackages];
}
function extractCoachOverrides(coachUserData) {
    return {
        specialDeductionRate: typeof coachUserData?.specialDeductionRate === 'number'
            ? coachUserData.specialDeductionRate
            : null,
        specialMinDeductionBronze: typeof coachUserData?.specialMinDeductionBronze === 'number'
            ? coachUserData.specialMinDeductionBronze
            : null,
        specialMinDeductionSilver: typeof coachUserData?.specialMinDeductionSilver === 'number'
            ? coachUserData.specialMinDeductionSilver
            : null,
        specialMinDeductionGold: typeof coachUserData?.specialMinDeductionGold === 'number'
            ? coachUserData.specialMinDeductionGold
            : null,
    };
}
function readCoachBalances(walletData, coachUserData) {
    const cash = Number(walletData?.cashBalance ?? 0);
    const bonus = Number(walletData?.bonusBalance ?? 0);
    const safeCash = Number.isFinite(cash) ? Math.max(0, cash) : 0;
    const safeBonus = Number.isFinite(bonus) ? Math.max(0, bonus) : 0;
    if (walletData) {
        return {
            cashBalance: safeCash,
            bonusBalance: safeBonus,
            totalSystemBalance: Math.round((safeCash + safeBonus) * 100) / 100,
        };
    }
    const userSysBal = Number(coachUserData?.systemBalance ?? 0);
    const fallbackBal = Number.isFinite(userSysBal) ? Math.max(0, userSysBal) : 0;
    return {
        cashBalance: fallbackBal,
        bonusBalance: 0,
        totalSystemBalance: fallbackBal,
    };
}
function deductFromCoachBuckets(cashBalance, bonusBalance, deductionAmount) {
    // Önce hoş geldin / referans bonus bakiyesinden, kalan kısım nakit bakiyeden düşülür
    const fromBonus = Math.min(bonusBalance, deductionAmount);
    const remaining = Math.max(0, deductionAmount - fromBonus);
    const nextBonus = Math.round((bonusBalance - fromBonus) * 100) / 100;
    const nextCash = Math.round((cashBalance - remaining) * 100) / 100;
    return {
        nextCash,
        nextBonus,
        nextTotal: Math.round((nextCash + nextBonus) * 100) / 100,
    };
}
/**
 * Tekil kaynaklı otomatik yenileme motoru.
 * Öğrenci giriş yaptığında, koç öğrenci cüzdanına TL yüklediğinde veya manuel çağrıda çalışır.
 */
async function runAutoRenewIfDue(database, studentId) {
    const studentRef = database.collection('users').doc(studentId);
    const preSnap = await studentRef.get();
    if (!preSnap.exists) {
        return { status: 'exempt', reason: 'student_not_found' };
    }
    const preData = preSnap.data() ?? {};
    if (typeof preData.activeCoachOrgId === 'string' && preData.activeCoachOrgId.trim()) {
        return { status: 'exempt', reason: 'institution_student' };
    }
    const coachId = typeof preData.activeCoachId === 'string' && preData.activeCoachId.trim()
        ? preData.activeCoachId.trim()
        : null;
    if (!coachId) {
        return { status: 'exempt', reason: 'no_coach_assigned' };
    }
    const nowMs = Date.now();
    if ((0, pricing_engine_js_1.isSubscriptionActiveMillis)(preData.subscriptionStatus, preData.subscriptionEndDate, nowMs)) {
        return { status: 'still_active' };
    }
    const currentStatus = String(preData.subscriptionStatus ?? 'none');
    if (currentStatus === 'none' || !preData.subscriptionEndDate) {
        return { status: 'expired', reason: 'no_active_subscription' };
    }
    let coachInsufficientAlert = null;
    let coachCriticalAlert = null;
    let studentExpiredAlert = null;
    const outcome = await database.runTransaction(async (tx) => {
        const coachUserRef = database.collection('users').doc(coachId);
        const coachWalletRef = database.collection('wallets').doc(coachId);
        const providerRef = database.collection('provider_profiles').doc(coachId);
        const coachLinkId = typeof preData.activeCoachLinkId === 'string' && preData.activeCoachLinkId.trim()
            ? preData.activeCoachLinkId.trim()
            : `${studentId}_${coachId}_coach_independent`;
        const coachLinkRef = database.collection('student_provider_links').doc(coachLinkId);
        const [sSnap, cUserSnap, cWalletSnap, pSnap, coachLinkSnap, globalPolicy, featureCatalog] = await Promise.all([
            tx.get(studentRef),
            tx.get(coachUserRef),
            tx.get(coachWalletRef),
            tx.get(providerRef),
            tx.get(coachLinkRef),
            loadGlobalFinancialPolicy(database, tx),
            loadFeatureCatalog(database, tx),
        ]);
        if (!sSnap.exists) {
            return { status: 'exempt', reason: 'student_not_found' };
        }
        const sData = sSnap.data() ?? {};
        const txNowMs = Date.now();
        const nowTs = firebase_admin_js_1.Timestamp.fromMillis(txNowMs);
        if ((0, pricing_engine_js_1.isSubscriptionActiveMillis)(sData.subscriptionStatus, sData.subscriptionEndDate, txNowMs)) {
            return { status: 'still_active' };
        }
        const canSyncCoachLink = coachLinkSnap.exists &&
            coachLinkSnap.data()?.isDeleted !== true &&
            coachLinkSnap.data()?.contextType !== 'organization';
        const freezeCoachLinkIfNeeded = () => {
            if (canSyncCoachLink && coachLinkSnap.data()?.accessStatus !== 'frozen_locked') {
                tx.update(coachLinkRef, {
                    accessStatus: 'frozen_locked',
                    lockedAt: nowTs,
                    lockedFeatures: ['subscription_expired'],
                    updatedAt: nowTs,
                });
            }
        };
        const studentFullName = `${String(sData.firstName ?? '')} ${String(sData.lastName ?? '')}`.trim() ||
            'Öğrenci';
        const history = Array.isArray(sData.subscriptionHistory)
            ? [...sData.subscriptionHistory].slice(-24)
            : [];
        // Deneme süresi bittiyse otomatik ücretli tahsilat yapılmaz, expired olur
        if (sData.isTrial === true) {
            history.push({
                action: 'trial_ended',
                packageId: String(sData.subscriptionPackageId ?? sData.subscriptionPlan ?? 'trial'),
                dateIso: new Date(txNowMs).toISOString(),
                amountPaid: 0,
            });
            tx.update(studentRef, {
                subscriptionStatus: 'expired',
                isTrial: false,
                subscriptionHistory: history,
                updatedAt: nowTs,
            });
            freezeCoachLinkIfNeeded();
            studentExpiredAlert = {
                studentId,
                title: '7 Günlük Ücretsiz Deneme Süreniz Sona Erdi',
                body: 'Kesintisiz koçluk ve analiz araçlarına devam etmek için Abonelikler sayfasından 28 günlük paketinizi seçebilirsiniz.',
            };
            return { status: 'expired', reason: 'trial_ended' };
        }
        if (sData.autoRenew === false) {
            if (sData.subscriptionStatus !== 'expired') {
                tx.update(studentRef, {
                    subscriptionStatus: 'expired',
                    updatedAt: nowTs,
                });
                studentExpiredAlert = {
                    studentId,
                    title: 'Abonelik Süreniz Doldu',
                    body: 'Otomatik yenileme kapalı olduğu için aboneliğiniz sona erdi. Abonelikler sayfasından dilediğiniz zaman yenileyebilirsiniz.',
                };
            }
            freezeCoachLinkIfNeeded();
            return { status: 'expired', reason: 'auto_renew_disabled' };
        }
        const targetPackageId = String(sData.subscriptionPackageId ?? sData.subscriptionPlan ?? 'bronze');
        const coachPackages = resolveCoachPackagesFromDocs({
            providerData: pSnap.exists ? pSnap.data() : undefined,
            globalPolicy,
            featureCatalog,
        });
        const pkg = coachPackages.find((p) => p.id === targetPackageId) ??
            coachPackages.find((p) => p.templateKey === targetPackageId) ??
            coachPackages[0];
        const overrides = extractCoachOverrides(cUserSnap.exists ? cUserSnap.data() : undefined);
        const { rate, minSystemDeduction } = (0, pricing_engine_js_1.resolveEffectiveDeductionParams)({
            templateKey: pkg.templateKey,
            customMinDeduction: pkg.minSystemDeduction,
            globalPolicy,
            coachOverrides: overrides,
        });
        const specialDiscounts = (sData.specialDiscounts ?? {});
        const rawDiscount = typeof specialDiscounts[pkg.id] === 'number'
            ? specialDiscounts[pkg.id]
            : typeof specialDiscounts[pkg.templateKey] === 'number'
                ? specialDiscounts[pkg.templateKey]
                : 0;
        const pricing = (0, pricing_engine_js_1.calculateStudentPackagePricing)({
            coachOriginalPrice: pkg.listPrice,
            studentSpecialDiscountPercent: rawDiscount,
            systemDeductionRate: rate,
            minSystemDeduction,
            discountPayer: globalPolicy.discountPayer,
        });
        const studentBalance = Math.max(0, Number(sData.walletBalance ?? 0) || 0);
        const coachBalances = readCoachBalances(cWalletSnap.exists ? cWalletSnap.data() : undefined, cUserSnap.exists ? cUserSnap.data() : undefined);
        if (studentBalance < pricing.finalStudentPrice) {
            if (sData.subscriptionStatus !== 'expired') {
                tx.update(studentRef, {
                    subscriptionStatus: 'expired',
                    updatedAt: nowTs,
                });
            }
            freezeCoachLinkIfNeeded();
            studentExpiredAlert = {
                studentId,
                title: 'Abonelik Yenileme İçin Cüzdan Bakiyesi Yetersiz',
                body: `${pkg.name} yenilemesi için ${pricing.finalStudentPrice} TL gerekiyor; mevcut bakiyeniz ${studentBalance} TL.`,
            };
            return { status: 'expired', reason: 'insufficient_student_balance' };
        }
        if (coachBalances.totalSystemBalance < pricing.totalCoachDeduction) {
            if (sData.subscriptionStatus !== 'expired') {
                tx.update(studentRef, {
                    subscriptionStatus: 'expired',
                    updatedAt: nowTs,
                });
            }
            freezeCoachLinkIfNeeded();
            coachInsufficientAlert = {
                coachId,
                studentName: studentFullName,
                required: pricing.totalCoachDeduction,
                available: coachBalances.totalSystemBalance,
            };
            return { status: 'expired', reason: 'coach_system_balance_insufficient' };
        }
        // ATOMİK ÇİFT KESİNTİ (Öğrenci TL Cüzdanı + Koç Sistem Kasası)
        const nextStudentBalance = Math.round((studentBalance - pricing.finalStudentPrice) * 100) / 100;
        const { nextCash, nextBonus, nextTotal } = deductFromCoachBuckets(coachBalances.cashBalance, coachBalances.bonusBalance, pricing.totalCoachDeduction);
        const newEndMs = txNowMs + globalPolicy.subscriptionDurationDays * DAY_MS;
        const newEndTs = firebase_admin_js_1.Timestamp.fromMillis(newEndMs);
        const snapshot = (0, pricing_engine_js_1.buildEntitlementSnapshotFromPackage)(pkg, false);
        history.push({
            action: 'auto_renewed',
            packageId: pkg.id,
            packageName: pkg.name,
            dateIso: new Date(txNowMs).toISOString(),
            amountPaid: pricing.finalStudentPrice,
            coachDeductionAmount: pricing.totalCoachDeduction,
        });
        tx.update(studentRef, {
            walletBalance: nextStudentBalance,
            subscriptionStatus: 'active',
            subscriptionPlan: pkg.templateKey,
            subscriptionPackageId: pkg.id,
            subscriptionStartDate: nowTs,
            subscriptionEndDate: newEndTs,
            isTrial: false,
            askedAiQuestionsCount: 0,
            entitlementSnapshot: snapshot,
            subscriptionHistory: history,
            updatedAt: nowTs,
        });
        if (canSyncCoachLink) {
            tx.update(coachLinkRef, {
                accessStatus: 'active',
                currentPeriodStart: nowTs,
                currentPeriodEnd: newEndTs,
                gracePeriodEnd: newEndTs,
                lockedAt: null,
                lockedFeatures: [],
                updatedAt: nowTs,
            });
        }
        if (cWalletSnap.exists) {
            tx.update(coachWalletRef, {
                cashBalance: nextCash,
                bonusBalance: nextBonus,
                updatedAt: nowTs,
            });
        }
        else {
            tx.set(coachWalletRef, {
                id: coachId,
                ownerType: 'user',
                ownerUserId: coachId,
                ownerOrgId: null,
                cashBalance: nextCash,
                bonusBalance: nextBonus,
                currency: 'TRY',
                updatedAt: nowTs,
            });
        }
        tx.set(coachUserRef, {
            systemBalance: nextTotal,
            updatedAt: nowTs,
        }, { merge: true });
        const txDocRef = database.collection('wallet_transactions').doc();
        tx.set(txDocRef, {
            id: txDocRef.id,
            walletId: coachId,
            studentId,
            coachId,
            type: 'WITHDRAWAL',
            transactionType: 'coach_28d_activation',
            balanceBucket: 'cash',
            amount: pricing.finalStudentPrice,
            coachDeductionAmount: pricing.totalCoachDeduction,
            balanceAfter: nextStudentBalance,
            coachBalanceAfter: nextTotal,
            packageId: pkg.id,
            packageName: pkg.name,
            referenceType: 'subscription_auto_renew',
            referenceId: studentId,
            description: `${studentFullName} — ${pkg.name} (28 Gün Otomatik Yenileme)`,
            createdAt: nowTs,
        });
        const auditRef = database.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            performedBy: studentId,
            actionType: 'subscription_auto_renewed',
            targetCollection: 'users',
            targetDocId: studentId,
            changesDiff: {
                packageId: { before: targetPackageId, after: pkg.id },
                studentWalletBalance: { before: studentBalance, after: nextStudentBalance },
                coachSystemBalance: { before: coachBalances.totalSystemBalance, after: nextTotal },
            },
            createdAt: nowTs,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        if (nextTotal < globalPolicy.criticalCoachBalanceThreshold) {
            coachCriticalAlert = { coachId, remainingBalance: nextTotal };
        }
        return {
            status: 'renewed',
            packageId: pkg.id,
            finalStudentPrice: pricing.finalStudentPrice,
            totalCoachDeduction: pricing.totalCoachDeduction,
            subscriptionEndDateIso: new Date(newEndMs).toISOString(),
        };
    });
    // Transaction sonrası bildirimler
    const notifNow = firebase_admin_js_1.Timestamp.now();
    const notifTtl = (0, link_guards_js_1.buildTtlTimestamp)(90);
    if (coachInsufficientAlert) {
        const alert = coachInsufficientAlert;
        const nRef = database.collection('notifications').doc();
        await nRef.set({
            id: nRef.id,
            userId: alert.coachId,
            orgId: null,
            notifType: 'coach_system_balance_insufficient',
            title: 'Yetersiz Sistem Bakiyesi',
            body: `${alert.studentName} öğrencisinin paket yenilemesi için ${alert.required} TL sistem bakiyesi gerekiyor (mevcut: ${alert.available} TL). Lütfen sistem cüzdanınıza bakiye yükleyin.`,
            actionUrl: '/koc/cuzdan-kazanc',
            isRead: false,
            createdAt: notifNow,
            expiresAt: notifTtl,
        });
    }
    if (coachCriticalAlert) {
        const alert = coachCriticalAlert;
        const nRef = database.collection('notifications').doc();
        await nRef.set({
            id: nRef.id,
            userId: alert.coachId,
            orgId: null,
            notifType: 'coach_critical_balance',
            title: 'Kritik Bakiye Uyarısı',
            body: `Sistem kasanız 500 TL kritik sınırının altına düştü (güncel bakiye: ${alert.remainingBalance} TL). Öğrenci yenilemelerinin aksamaması için kredi yükleyin.`,
            actionUrl: '/koc/cuzdan-kazanc',
            isRead: false,
            createdAt: notifNow,
            expiresAt: notifTtl,
        });
    }
    if (studentExpiredAlert) {
        const alert = studentExpiredAlert;
        const nRef = database.collection('notifications').doc();
        await nRef.set({
            id: nRef.id,
            userId: alert.studentId,
            orgId: null,
            notifType: 'subscription_status',
            title: alert.title,
            body: alert.body,
            actionUrl: '/ogrenci/abonelikler',
            isRead: false,
            createdAt: notifNow,
            expiresAt: notifTtl,
        });
    }
    return outcome;
}
/**
 * 1) startStudentFreeTrial — 7 Günlük Ücretsiz Deneme (0 TL kesinti, tek kullanımlık)
 */
exports.startStudentFreeTrial = (0, https_1.onCall)({ region: REGION, cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const studentUid = request.auth.uid;
    const data = (request.data ?? {});
    const requestedPackageId = typeof data.packageId === 'string' && data.packageId.trim()
        ? data.packageId.trim()
        : 'gold';
    const studentRef = firebase_admin_js_1.db.collection('users').doc(studentUid);
    const preSnap = await studentRef.get();
    if (!preSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Öğrenci profili bulunamadı.');
    }
    const preData = preSnap.data() ?? {};
    const coachId = typeof preData.activeCoachId === 'string' && preData.activeCoachId.trim()
        ? preData.activeCoachId.trim()
        : null;
    if (!coachId) {
        throw new https_1.HttpsError('failed-precondition', 'NO_COACH_ASSIGNED: Ücretsiz deneme başlatmak için önce bir eğitim koçuna bağlı olmalısınız.');
    }
    const result = await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const providerRef = firebase_admin_js_1.db.collection('provider_profiles').doc(coachId);
        const coachLinkId = typeof preData.activeCoachLinkId === 'string' && preData.activeCoachLinkId.trim()
            ? preData.activeCoachLinkId.trim()
            : `${studentUid}_${coachId}_coach_independent`;
        const coachLinkRef = firebase_admin_js_1.db.collection('student_provider_links').doc(coachLinkId);
        const [sSnap, pSnap, coachLinkSnap, globalPolicy, featureCatalog] = await Promise.all([
            tx.get(studentRef),
            tx.get(providerRef),
            tx.get(coachLinkRef),
            loadGlobalFinancialPolicy(firebase_admin_js_1.db, tx),
            loadFeatureCatalog(firebase_admin_js_1.db, tx),
        ]);
        if (!sSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Öğrenci hesabı bulunamadı.');
        }
        const sData = sSnap.data() ?? {};
        const roleId = String(sData.activeRoleContext?.roleId ?? 'student');
        if (roleId !== 'student') {
            throw new https_1.HttpsError('permission-denied', '7 günlük ücretsiz deneme yalnızca öğrenci hesapları için geçerlidir.');
        }
        if (typeof sData.activeCoachOrgId === 'string' && sData.activeCoachOrgId.trim()) {
            throw new https_1.HttpsError('failed-precondition', 'Kurumsal koçluk öğrencileri bireysel abonelik/deneme akışından muaftır.');
        }
        if (sData.hasUsedTrial === true) {
            throw new https_1.HttpsError('failed-precondition', 'TRIAL_ALREADY_USED: 7 günlük ücretsiz deneme hakkınızı daha önce kullandınız.');
        }
        if ((0, pricing_engine_js_1.isSubscriptionActiveMillis)(sData.subscriptionStatus, sData.subscriptionEndDate)) {
            throw new https_1.HttpsError('failed-precondition', 'SUBSCRIPTION_ALREADY_ACTIVE: Zaten aktif bir aboneliğiniz bulunuyor.');
        }
        const coachPackages = resolveCoachPackagesFromDocs({
            providerData: pSnap.exists ? pSnap.data() : undefined,
            globalPolicy,
            featureCatalog,
        });
        const pkg = coachPackages.find((p) => p.id === requestedPackageId) ??
            coachPackages.find((p) => p.templateKey === requestedPackageId) ??
            pricing_engine_js_1.DEFAULT_SUBSCRIPTION_TEMPLATES.gold;
        const nowMs = Date.now();
        const nowTs = firebase_admin_js_1.Timestamp.fromMillis(nowMs);
        const endMs = nowMs + globalPolicy.trialDurationDays * DAY_MS;
        const endTs = firebase_admin_js_1.Timestamp.fromMillis(endMs);
        const snapshot = (0, pricing_engine_js_1.buildEntitlementSnapshotFromPackage)(pkg, true);
        const history = Array.isArray(sData.subscriptionHistory)
            ? [...sData.subscriptionHistory].slice(-24)
            : [];
        history.push({
            action: 'trial_started',
            packageId: pkg.id,
            packageName: pkg.name,
            dateIso: new Date(nowMs).toISOString(),
            amountPaid: 0,
            coachDeductionAmount: 0,
        });
        tx.update(studentRef, {
            subscriptionStatus: 'trial',
            subscriptionPlan: pkg.templateKey,
            subscriptionPackageId: pkg.id,
            subscriptionStartDate: nowTs,
            subscriptionEndDate: endTs,
            isTrial: true,
            hasUsedTrial: true,
            askedAiQuestionsCount: 0,
            entitlementSnapshot: snapshot,
            subscriptionHistory: history,
            updatedAt: nowTs,
        });
        if (coachLinkSnap.exists &&
            coachLinkSnap.data()?.isDeleted !== true &&
            coachLinkSnap.data()?.contextType !== 'organization') {
            tx.update(coachLinkRef, {
                accessStatus: 'active',
                currentPeriodStart: nowTs,
                currentPeriodEnd: endTs,
                gracePeriodEnd: endTs,
                lockedAt: null,
                lockedFeatures: [],
                updatedAt: nowTs,
            });
        }
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            performedBy: studentUid,
            actionType: 'student_trial_started',
            targetCollection: 'users',
            targetDocId: studentUid,
            changesDiff: {
                packageId: { before: null, after: pkg.id },
                trialAiQuestionQuota: { before: 0, after: snapshot.quotas.aiQuestionQuota },
            },
            createdAt: nowTs,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        const studentFullName = `${String(sData.firstName ?? '')} ${String(sData.lastName ?? '')}`.trim() ||
            'Öğrenci';
        return {
            packageId: pkg.id,
            packageName: pkg.name,
            studentFullName,
            subscriptionEndDateIso: new Date(endMs).toISOString(),
            entitlementSnapshot: snapshot,
        };
    });
    const notifNow = firebase_admin_js_1.Timestamp.now();
    const notifTtl = (0, link_guards_js_1.buildTtlTimestamp)(90);
    const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
    const coachNotifRef = firebase_admin_js_1.db.collection('notifications').doc();
    await Promise.all([
        notifRef.set({
            id: notifRef.id,
            userId: studentUid,
            orgId: null,
            notifType: 'trial_started',
            title: '7 Günlük Ücretsiz Denemeniz Başladı',
            body: `${result.packageName} paketi 7 gün boyunca ücretsiz olarak tanımlandı. Yapay zeka soru kotanız: ${result.entitlementSnapshot.quotas.aiQuestionQuota} soru.`,
            actionUrl: '/ogrenci/abonelikler',
            isRead: false,
            createdAt: notifNow,
            expiresAt: notifTtl,
        }),
        coachNotifRef.set({
            id: coachNotifRef.id,
            userId: coachId,
            orgId: null,
            notifType: 'student_subscription_activated',
            title: 'Öğrenci 7 Günlük Deneme Başlattı',
            body: `${result.studentFullName} adlı öğrenciniz 7 günlük ücretsiz denemesini başlattı. Öğrenci çalışma alanı ve tüm koçluk işlemleri artık açıktır.`,
            actionUrl: `/koc/ogrenciler/${studentUid}/ozet`,
            isRead: false,
            createdAt: notifNow,
            expiresAt: notifTtl,
        }),
    ]);
    return {
        packageId: result.packageId,
        packageName: result.packageName,
        subscriptionEndDateIso: result.subscriptionEndDateIso,
        entitlementSnapshot: result.entitlementSnapshot,
    };
});
/**
 * 2) purchaseOrUpgradeStudentSubscription — 28 Günlük Satın Alma / Yükseltme (Atomik Çift Kesinti)
 */
exports.purchaseOrUpgradeStudentSubscription = (0, https_1.onCall)({ region: REGION, cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const studentUid = request.auth.uid;
    const data = (request.data ?? {});
    const packageId = typeof data.packageId === 'string' && data.packageId.trim()
        ? data.packageId.trim()
        : '';
    const couponCodeRaw = typeof data.couponCode === 'string' && data.couponCode.trim()
        ? data.couponCode.trim().toUpperCase()
        : null;
    if (!packageId) {
        throw new https_1.HttpsError('invalid-argument', 'Satın alınacak paket seçilmelidir.');
    }
    const studentRef = firebase_admin_js_1.db.collection('users').doc(studentUid);
    const preSnap = await studentRef.get();
    if (!preSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Öğrenci hesabı bulunamadı.');
    }
    const preData = preSnap.data() ?? {};
    if (typeof preData.activeCoachOrgId === 'string' && preData.activeCoachOrgId.trim()) {
        throw new https_1.HttpsError('failed-precondition', 'Kurumsal koçluk öğrencileri bireysel abonelik satın alma akışından muaftır.');
    }
    const coachId = typeof preData.activeCoachId === 'string' && preData.activeCoachId.trim()
        ? preData.activeCoachId.trim()
        : null;
    if (!coachId) {
        throw new https_1.HttpsError('failed-precondition', 'NO_COACH_ASSIGNED: Paket satın almak için önce bir eğitim koçuna bağlı olmalısınız.');
    }
    // Kupon ön sorgusu (varsa)
    let matchedCouponDocId = null;
    if (couponCodeRaw) {
        const cSnap = await firebase_admin_js_1.db
            .collection('coupons')
            .where('code', '==', couponCodeRaw)
            .where('isActive', '==', true)
            .limit(1)
            .get();
        if (cSnap.empty) {
            throw new https_1.HttpsError('invalid-argument', 'INVALID_COUPON: Girilen kupon kodu geçersiz veya aktif değil.');
        }
        matchedCouponDocId = cSnap.docs[0].id;
    }
    let coachInsufficientPayload = null;
    let postTxNotifications = null;
    let txResult;
    try {
        txResult = await firebase_admin_js_1.db.runTransaction(async (tx) => {
            const coachUserRef = firebase_admin_js_1.db.collection('users').doc(coachId);
            const coachWalletRef = firebase_admin_js_1.db.collection('wallets').doc(coachId);
            const providerRef = firebase_admin_js_1.db.collection('provider_profiles').doc(coachId);
            const coachLinkId = typeof preData.activeCoachLinkId === 'string' && preData.activeCoachLinkId.trim()
                ? preData.activeCoachLinkId.trim()
                : `${studentUid}_${coachId}_coach_independent`;
            const coachLinkRef = firebase_admin_js_1.db.collection('student_provider_links').doc(coachLinkId);
            const couponRef = matchedCouponDocId
                ? firebase_admin_js_1.db.collection('coupons').doc(matchedCouponDocId)
                : null;
            const [sSnap, cUserSnap, cWalletSnap, pSnap, coachLinkSnap, globalPolicy, featureCatalog, couponSnap,] = await Promise.all([
                tx.get(studentRef),
                tx.get(coachUserRef),
                tx.get(coachWalletRef),
                tx.get(providerRef),
                tx.get(coachLinkRef),
                loadGlobalFinancialPolicy(firebase_admin_js_1.db, tx),
                loadFeatureCatalog(firebase_admin_js_1.db, tx),
                couponRef ? tx.get(couponRef) : Promise.resolve(null),
            ]);
            if (!sSnap.exists) {
                throw new https_1.HttpsError('not-found', 'Öğrenci hesabı bulunamadı.');
            }
            const sData = sSnap.data() ?? {};
            const nowMs = Date.now();
            const nowTs = firebase_admin_js_1.Timestamp.fromMillis(nowMs);
            const coachPackages = resolveCoachPackagesFromDocs({
                providerData: pSnap.exists ? pSnap.data() : undefined,
                globalPolicy,
                featureCatalog,
            });
            const pkg = coachPackages.find((p) => p.id === packageId) ??
                coachPackages.find((p) => p.templateKey === packageId);
            if (!pkg) {
                throw new https_1.HttpsError('not-found', 'Seçilen abonelik paketi koç kataloğunda bulunamadı.');
            }
            // Kupon doğrulama (transaction içinde atomik)
            let couponDiscountType = null;
            let couponDiscountValue = 0;
            let appliedCouponId = null;
            if (couponSnap && couponSnap.exists) {
                const cData = couponSnap.data() ?? {};
                const maxUsage = typeof cData.maxUsage === 'number' && Number.isFinite(cData.maxUsage)
                    ? cData.maxUsage
                    : null;
                const currentUsage = Number(cData.currentUsage ?? 0);
                const endsAtMs = cData.endsAt && typeof cData.endsAt.toMillis === 'function'
                    ? cData.endsAt.toMillis()
                    : null;
                if (cData.isActive !== true) {
                    throw new https_1.HttpsError('invalid-argument', 'INVALID_COUPON: Kupon artık aktif değil.');
                }
                if (endsAtMs !== null && endsAtMs < nowMs) {
                    throw new https_1.HttpsError('invalid-argument', 'INVALID_COUPON: Kuponun süresi dolmuş.');
                }
                if (maxUsage !== null && currentUsage >= maxUsage) {
                    throw new https_1.HttpsError('invalid-argument', 'INVALID_COUPON: Kupon kullanım kotası dolmuştur.');
                }
                const rawType = String(cData.discountType ?? 'fixed').toLowerCase();
                couponDiscountType =
                    rawType === 'percent' || rawType === 'percentage' ? 'percent' : 'fixed';
                couponDiscountValue = Math.max(0, Number(cData.discountValue ?? 0) || 0);
                appliedCouponId = couponSnap.id;
            }
            const overrides = extractCoachOverrides(cUserSnap.exists ? cUserSnap.data() : undefined);
            const { rate, minSystemDeduction } = (0, pricing_engine_js_1.resolveEffectiveDeductionParams)({
                templateKey: pkg.templateKey,
                customMinDeduction: pkg.minSystemDeduction,
                globalPolicy,
                coachOverrides: overrides,
            });
            const specialDiscounts = (sData.specialDiscounts ?? {});
            const rawDiscount = typeof specialDiscounts[pkg.id] === 'number'
                ? specialDiscounts[pkg.id]
                : typeof specialDiscounts[pkg.templateKey] === 'number'
                    ? specialDiscounts[pkg.templateKey]
                    : 0;
            const pricing = (0, pricing_engine_js_1.calculateStudentPackagePricing)({
                coachOriginalPrice: pkg.listPrice,
                studentSpecialDiscountPercent: rawDiscount,
                systemDeductionRate: rate,
                minSystemDeduction,
                couponDiscountType,
                couponDiscountValue,
                discountPayer: globalPolicy.discountPayer,
            });
            const studentBalance = Math.max(0, Number(sData.walletBalance ?? 0) || 0);
            const coachBalances = readCoachBalances(cWalletSnap.exists ? cWalletSnap.data() : undefined, cUserSnap.exists ? cUserSnap.data() : undefined);
            const studentFullName = `${String(sData.firstName ?? '')} ${String(sData.lastName ?? '')}`.trim() ||
                'Öğrenci';
            if (studentBalance < pricing.finalStudentPrice) {
                throw new https_1.HttpsError('failed-precondition', `INSUFFICIENT_STUDENT_BALANCE: Öğrenci TL cüzdan bakiyeniz yetersiz (Gerekli: ${pricing.finalStudentPrice} TL, Mevcut: ${studentBalance} TL). Koçunuzla iletişime geçerek cüzdanınıza bakiye tanımlatabilirsiniz.`);
            }
            if (coachBalances.totalSystemBalance < pricing.totalCoachDeduction) {
                coachInsufficientPayload = {
                    coachId,
                    studentName: studentFullName,
                    required: pricing.totalCoachDeduction,
                    available: coachBalances.totalSystemBalance,
                };
                throw new https_1.HttpsError('failed-precondition', 'COACH_SYSTEM_BALANCE_INSUFFICIENT: Koçunuzun platform sistem bakiyesi şu anda yetersiz olduğu için aktivasyon tamamlanamadı. Koçunuza acil bildirim iletildi.');
            }
            // ATOMİK ÇİFT KESİNTİ
            const nextStudentBalance = Math.round((studentBalance - pricing.finalStudentPrice) * 100) / 100;
            const { nextCash, nextBonus, nextTotal } = deductFromCoachBuckets(coachBalances.cashBalance, coachBalances.bonusBalance, pricing.totalCoachDeduction);
            const wasActive = (0, pricing_engine_js_1.isSubscriptionActiveMillis)(sData.subscriptionStatus, sData.subscriptionEndDate, nowMs);
            const action = wasActive ? 'upgraded' : 'started';
            const endMs = nowMs + globalPolicy.subscriptionDurationDays * DAY_MS;
            const endTs = firebase_admin_js_1.Timestamp.fromMillis(endMs);
            const snapshot = (0, pricing_engine_js_1.buildEntitlementSnapshotFromPackage)(pkg, false);
            const history = Array.isArray(sData.subscriptionHistory)
                ? [...sData.subscriptionHistory].slice(-24)
                : [];
            history.push({
                action,
                packageId: pkg.id,
                packageName: pkg.name,
                dateIso: new Date(nowMs).toISOString(),
                amountPaid: pricing.finalStudentPrice,
                coachDeductionAmount: pricing.totalCoachDeduction,
                couponCode: couponCodeRaw,
            });
            tx.update(studentRef, {
                walletBalance: nextStudentBalance,
                subscriptionStatus: 'active',
                subscriptionPlan: pkg.templateKey,
                subscriptionPackageId: pkg.id,
                subscriptionStartDate: nowTs,
                subscriptionEndDate: endTs,
                isTrial: false,
                autoRenew: sData.autoRenew !== false,
                askedAiQuestionsCount: 0,
                entitlementSnapshot: snapshot,
                subscriptionHistory: history,
                updatedAt: nowTs,
            });
            if (coachLinkSnap.exists &&
                coachLinkSnap.data()?.isDeleted !== true &&
                coachLinkSnap.data()?.contextType !== 'organization') {
                tx.update(coachLinkRef, {
                    accessStatus: 'active',
                    currentPeriodStart: nowTs,
                    currentPeriodEnd: endTs,
                    gracePeriodEnd: endTs,
                    lockedAt: null,
                    lockedFeatures: [],
                    updatedAt: nowTs,
                });
            }
            if (cWalletSnap.exists) {
                tx.update(coachWalletRef, {
                    cashBalance: nextCash,
                    bonusBalance: nextBonus,
                    updatedAt: nowTs,
                });
            }
            else {
                tx.set(coachWalletRef, {
                    id: coachId,
                    ownerType: 'user',
                    ownerUserId: coachId,
                    ownerOrgId: null,
                    cashBalance: nextCash,
                    bonusBalance: nextBonus,
                    currency: 'TRY',
                    updatedAt: nowTs,
                });
            }
            tx.set(coachUserRef, {
                systemBalance: nextTotal,
                updatedAt: nowTs,
            }, { merge: true });
            if (appliedCouponId && couponRef) {
                tx.update(couponRef, {
                    currentUsage: firebase_admin_js_1.FieldValue.increment(1),
                });
            }
            const txDocRef = firebase_admin_js_1.db.collection('wallet_transactions').doc();
            tx.set(txDocRef, {
                id: txDocRef.id,
                walletId: coachId,
                studentId: studentUid,
                coachId,
                type: 'WITHDRAWAL',
                transactionType: 'coach_28d_activation',
                balanceBucket: 'cash',
                amount: pricing.finalStudentPrice,
                coachDeductionAmount: pricing.totalCoachDeduction,
                balanceAfter: nextStudentBalance,
                coachBalanceAfter: nextTotal,
                packageId: pkg.id,
                packageName: pkg.name,
                couponCode: couponCodeRaw,
                referenceType: 'subscription_purchase',
                referenceId: studentUid,
                description: `${studentFullName} — ${pkg.name} (${action === 'upgraded' ? 'Paket Geçişi' : '28 Günlük Aktivasyon'})`,
                createdAt: nowTs,
            });
            const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
            tx.set(auditRef, {
                id: auditRef.id,
                orgId: null,
                performedBy: studentUid,
                actionType: action === 'upgraded' ? 'subscription_upgraded' : 'subscription_started',
                targetCollection: 'users',
                targetDocId: studentUid,
                changesDiff: {
                    packageId: { before: sData.subscriptionPackageId ?? null, after: pkg.id },
                    studentWalletBalance: { before: studentBalance, after: nextStudentBalance },
                    coachSystemBalance: { before: coachBalances.totalSystemBalance, after: nextTotal },
                    totalCoachDeduction: { before: 0, after: pricing.totalCoachDeduction },
                },
                createdAt: nowTs,
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
            });
            postTxNotifications = {
                coachId,
                studentName: studentFullName,
                packageName: pkg.name,
                pricing,
                nextCoachBalance: nextTotal,
                criticalThreshold: globalPolicy.criticalCoachBalanceThreshold,
                isUpgrade: action === 'upgraded',
            };
            return {
                packageId: pkg.id,
                packageName: pkg.name,
                pricing,
                newStudentBalance: nextStudentBalance,
                subscriptionEndDateIso: new Date(endMs).toISOString(),
                transactionId: txDocRef.id,
                action,
            };
        });
    }
    catch (err) {
        if (coachInsufficientPayload) {
            const alert = coachInsufficientPayload;
            const nRef = firebase_admin_js_1.db.collection('notifications').doc();
            await nRef.set({
                id: nRef.id,
                userId: alert.coachId,
                orgId: null,
                notifType: 'coach_system_balance_insufficient',
                title: 'Yetersiz Sistem Bakiyesi',
                body: `${alert.studentName} öğrencisi paket aktivasyonu denedi ancak sistem kasanızda ${alert.required} TL yerine ${alert.available} TL bulunuyor. Lütfen bakiye yükleyin.`,
                actionUrl: '/koc/cuzdan-kazanc',
                isRead: false,
                createdAt: firebase_admin_js_1.Timestamp.now(),
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
            });
        }
        throw err;
    }
    // İşlem sonrası bildirimler
    if (postTxNotifications) {
        const info = postTxNotifications;
        const notifNow = firebase_admin_js_1.Timestamp.now();
        const notifTtl = (0, link_guards_js_1.buildTtlTimestamp)(90);
        const batch = firebase_admin_js_1.db.batch();
        const studentNotifRef = firebase_admin_js_1.db.collection('notifications').doc();
        batch.set(studentNotifRef, {
            id: studentNotifRef.id,
            userId: studentUid,
            orgId: null,
            notifType: 'subscription_activated',
            title: info.isUpgrade
                ? 'Paket Geçişiniz Tamamlandı'
                : '28 Günlük Aboneliğiniz Aktifleştirildi',
            body: `${info.packageName} paketiniz aktif! Cüzdanınızdan ${info.pricing.finalStudentPrice} TL tahsil edildi.`,
            actionUrl: '/ogrenci/abonelikler',
            isRead: false,
            createdAt: notifNow,
            expiresAt: notifTtl,
        });
        const coachNotifRef = firebase_admin_js_1.db.collection('notifications').doc();
        batch.set(coachNotifRef, {
            id: coachNotifRef.id,
            userId: info.coachId,
            orgId: null,
            notifType: 'coach_subscription_deduction',
            title: 'Öğrenci Aboneliği Aktifleştirildi',
            body: `${info.studentName} — ${info.packageName} paketini aktifleştirdi. Sistem kasanızdan ${info.pricing.totalCoachDeduction} TL kesildi (Kalan: ${info.nextCoachBalance} TL).`,
            actionUrl: '/koc/cuzdan-kazanc',
            isRead: false,
            createdAt: notifNow,
            expiresAt: notifTtl,
        });
        if (info.nextCoachBalance < info.criticalThreshold) {
            const critRef = firebase_admin_js_1.db.collection('notifications').doc();
            batch.set(critRef, {
                id: critRef.id,
                userId: info.coachId,
                orgId: null,
                notifType: 'coach_critical_balance',
                title: 'Kritik Bakiye Uyarısı',
                body: `Sistem kasanız 500 TL kritik sınırının altına düştü (güncel bakiye: ${info.nextCoachBalance} TL).`,
                actionUrl: '/koc/cuzdan-kazanc',
                isRead: false,
                createdAt: notifNow,
                expiresAt: notifTtl,
            });
        }
        await batch.commit();
    }
    return txResult;
});
/**
 * 3) checkAndRenewStudentSubscription — Öğrenci / Koç / Yönetici için otomatik yenileme denetimi
 */
exports.checkAndRenewStudentSubscription = (0, https_1.onCall)({ region: REGION, cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const callerUid = request.auth.uid;
    const data = (request.data ?? {});
    const targetStudentId = typeof data.studentId === 'string' && data.studentId.trim()
        ? data.studentId.trim()
        : callerUid;
    if (targetStudentId !== callerUid && !isAdminAuthToken(request.auth.token)) {
        const targetSnap = await firebase_admin_js_1.db.collection('users').doc(targetStudentId).get();
        if (!targetSnap.exists || targetSnap.data()?.activeCoachId !== callerUid) {
            throw new https_1.HttpsError('permission-denied', 'Yalnızca kendi hesabınız veya aktif koçluk öğrenciniz için yenileme kontrolü çalıştırabilirsiniz.');
        }
    }
    return runAutoRenewIfDue(firebase_admin_js_1.db, targetStudentId);
});
/**
 * 4) toggleStudentAutoRenew — Öğrencinin otomatik yenileme tercihini sunucuda günceller
 */
exports.toggleStudentAutoRenew = (0, https_1.onCall)({ region: REGION, cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const uid = request.auth.uid;
    const data = (request.data ?? {});
    if (typeof data.autoRenew !== 'boolean') {
        throw new https_1.HttpsError('invalid-argument', 'autoRenew boolean değeri zorunludur.');
    }
    const nowTs = firebase_admin_js_1.Timestamp.now();
    const userRef = firebase_admin_js_1.db.collection('users').doc(uid);
    const snap = await userRef.get();
    if (!snap.exists) {
        throw new https_1.HttpsError('not-found', 'Kullanıcı hesabı bulunamadı.');
    }
    const prev = snap.data()?.autoRenew !== false;
    const batch = firebase_admin_js_1.db.batch();
    batch.update(userRef, {
        autoRenew: data.autoRenew,
        updatedAt: nowTs,
    });
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId: null,
        performedBy: uid,
        actionType: 'student_auto_renew_toggled',
        targetCollection: 'users',
        targetDocId: uid,
        changesDiff: {
            autoRenew: { before: prev, after: data.autoRenew },
        },
        createdAt: nowTs,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    await batch.commit();
    return { autoRenew: data.autoRenew };
});
//# sourceMappingURL=subscriptions-lifecycle.functions.js.map