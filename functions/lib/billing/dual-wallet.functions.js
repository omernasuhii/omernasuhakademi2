"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.coachUpsertPackageOrDiscount = exports.coachDepositStudentWallet = exports.adminUpdateCoachPricingOverrides = exports.adminDepositCoachSystemBalance = void 0;
exports.processCoachDepositReferral = processCoachDepositReferral;
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const pricing_engine_js_1 = require("./pricing-engine.js");
const subscriptions_lifecycle_functions_js_1 = require("./subscriptions-lifecycle.functions.js");
const REGION = 'europe-west1';
function sanitizeText(value, maxLen) {
    if (typeof value !== 'string')
        return '';
    return value.trim().slice(0, maxLen);
}
/**
 * İdempotent Koç İlk Sistem Yükleme Referans Ödülü:
 * Davet edilen koç ilk kez nakit sistem bakiyesi yüklediğinde davet eden koçun
 * bonus sistem bakiyesine tek seferlik ödül tanımlar.
 */
async function processCoachDepositReferral(params) {
    const { database, coachId, depositAmount, referenceId } = params;
    if (!coachId || depositAmount <= 0) {
        return { rewarded: false };
    }
    const refQuery = await database
        .collection('referrals')
        .where('refereeUserId', '==', coachId)
        .where('status', '==', 'registered')
        .limit(1)
        .get();
    if (refQuery.empty) {
        return { rewarded: false };
    }
    const referralDoc = refQuery.docs[0];
    const refData = referralDoc.data() ?? {};
    const referrerUserId = String(refData.referrerUserId ?? '').trim();
    if (!referrerUserId || referrerUserId === coachId) {
        return { rewarded: false };
    }
    const settingsSnap = await database.collection('system_settings').doc('referral').get();
    const rawCfg = (settingsSnap.data()?.config ?? settingsSnap.data() ?? {});
    if (rawCfg.isEnabled === false) {
        return { rewarded: false };
    }
    const configuredBonus = typeof rawCfg.inviterBonusAmount === 'number' && rawCfg.inviterBonusAmount > 0
        ? Math.floor(rawCfg.inviterBonusAmount)
        : Math.min(1500, Math.floor(depositAmount * 0.2));
    if (configuredBonus <= 0) {
        return { rewarded: false };
    }
    const txId = `coach_ref_bonus_${referralDoc.id}`;
    const txRef = database.collection('wallet_transactions').doc(txId);
    const referrerWalletRef = database.collection('wallets').doc(referrerUserId);
    const referrerUserRef = database.collection('users').doc(referrerUserId);
    const rewarded = await database.runTransaction(async (tx) => {
        const [existingTx, freshRefSnap, walletSnap, userSnap] = await Promise.all([
            tx.get(txRef),
            tx.get(referralDoc.ref),
            tx.get(referrerWalletRef),
            tx.get(referrerUserRef),
        ]);
        if (existingTx.exists || !freshRefSnap.exists) {
            return false;
        }
        if (String(freshRefSnap.data()?.status ?? '') !== 'registered') {
            return false;
        }
        const nowTs = firebase_admin_js_1.Timestamp.now();
        const balances = (0, subscriptions_lifecycle_functions_js_1.readCoachBalances)(walletSnap.exists ? walletSnap.data() : undefined, userSnap.exists ? userSnap.data() : undefined);
        const nextBonus = Math.round((balances.bonusBalance + configuredBonus) * 100) / 100;
        const nextTotal = Math.round((balances.cashBalance + nextBonus) * 100) / 100;
        if (walletSnap.exists) {
            tx.update(referrerWalletRef, {
                bonusBalance: nextBonus,
                updatedAt: nowTs,
            });
        }
        else {
            tx.set(referrerWalletRef, {
                id: referrerUserId,
                ownerType: 'user',
                ownerUserId: referrerUserId,
                ownerOrgId: null,
                cashBalance: balances.cashBalance,
                bonusBalance: nextBonus,
                currency: 'TRY',
                updatedAt: nowTs,
            });
        }
        tx.set(referrerUserRef, {
            systemBalance: nextTotal,
            updatedAt: nowTs,
        }, { merge: true });
        tx.set(txRef, {
            id: txId,
            walletId: referrerUserId,
            studentId: referrerUserId,
            coachId: 'SYSTEM',
            type: 'DEPOSIT',
            transactionType: 'referral_bonus',
            balanceBucket: 'bonus',
            amount: configuredBonus,
            balanceAfter: nextTotal,
            referenceType: 'coach_deposit_referral',
            referenceId,
            description: `Davet edilen eğitimcinin ilk bakiye yükleme ödülü (+${configuredBonus} TL)`,
            createdAt: nowTs,
        });
        tx.update(referralDoc.ref, {
            status: 'rewarded',
            rewardAmount: configuredBonus,
            rewardedAt: nowTs,
        });
        return true;
    });
    if (rewarded) {
        const nRef = database.collection('notifications').doc();
        await nRef.set({
            id: nRef.id,
            userId: referrerUserId,
            orgId: null,
            notifType: 'coach_referral_bonus',
            title: 'Koç Referans Ödülünüz Tanımlandı',
            body: `Davet ettiğiniz eğitimcinin ilk sistem bakiye yüklemesiyle sistem kasanıza +${configuredBonus} TL bonus eklendi.`,
            actionUrl: '/koc/cuzdan-kazanc',
            isRead: false,
            createdAt: firebase_admin_js_1.Timestamp.now(),
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
        });
        return { rewarded: true, referrerUserId, bonusAmount: configuredBonus };
    }
    return { rewarded: false };
}
/**
 * 1) adminDepositCoachSystemBalance — Katman 1 Koç Sistem Kasasına Yönetici Yüklemesi
 */
exports.adminDepositCoachSystemBalance = (0, https_1.onCall)({ region: REGION, cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    await (0, staff_permissions_js_1.assertStaffPermission)(firebase_admin_js_1.db, request.auth.uid, request.auth.token, 'finance.deposit_coach_balance');
    const data = (request.data ?? {});
    const coachId = sanitizeText(data.coachId, 128);
    const amount = Number(data.amount ?? 0);
    const bucket = data.bucket === 'bonus' ? 'bonus' : 'cash';
    const note = sanitizeText(data.note, 220) || 'Yönetici tarafından sistem bakiyesi yüklemesi';
    if (!coachId) {
        throw new https_1.HttpsError('invalid-argument', 'Hedef koç hesabı seçilmelidir.');
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 500000) {
        throw new https_1.HttpsError('invalid-argument', 'Yükleme tutarı 1 TL ile 500.000 TL arasında olmalıdır.');
    }
    const roundedAmount = Math.round(amount * 100) / 100;
    const actorUid = request.auth.uid;
    const result = await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const coachUserRef = firebase_admin_js_1.db.collection('users').doc(coachId);
        const coachWalletRef = firebase_admin_js_1.db.collection('wallets').doc(coachId);
        const [cUserSnap, cWalletSnap] = await Promise.all([
            tx.get(coachUserRef),
            tx.get(coachWalletRef),
        ]);
        if (!cUserSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Hedef koç hesabı bulunamadı.');
        }
        const nowTs = firebase_admin_js_1.Timestamp.now();
        const balances = (0, subscriptions_lifecycle_functions_js_1.readCoachBalances)(cWalletSnap.exists ? cWalletSnap.data() : undefined, cUserSnap.data());
        const nextCash = bucket === 'cash'
            ? Math.round((balances.cashBalance + roundedAmount) * 100) / 100
            : balances.cashBalance;
        const nextBonus = bucket === 'bonus'
            ? Math.round((balances.bonusBalance + roundedAmount) * 100) / 100
            : balances.bonusBalance;
        const nextTotal = Math.round((nextCash + nextBonus) * 100) / 100;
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
        tx.update(coachUserRef, {
            systemBalance: nextTotal,
            updatedAt: nowTs,
        });
        const txRef = firebase_admin_js_1.db.collection('wallet_transactions').doc();
        tx.set(txRef, {
            id: txRef.id,
            walletId: coachId,
            studentId: coachId,
            coachId: 'SYSTEM',
            type: 'DEPOSIT',
            transactionType: 'deposit',
            balanceBucket: bucket,
            amount: roundedAmount,
            balanceAfter: nextTotal,
            referenceType: 'admin_deposit',
            referenceId: actorUid,
            description: note,
            createdAt: nowTs,
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            performedBy: actorUid,
            actionType: 'admin_coach_system_deposit',
            targetCollection: 'wallets',
            targetDocId: coachId,
            changesDiff: {
                systemBalance: { before: balances.totalSystemBalance, after: nextTotal },
                amount: { before: 0, after: roundedAmount },
                bucket: { before: null, after: bucket },
            },
            createdAt: nowTs,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        return {
            coachId,
            newSystemBalance: nextTotal,
            cashBalance: nextCash,
            bonusBalance: nextBonus,
            transactionId: txRef.id,
        };
    });
    const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
    await notifRef.set({
        id: notifRef.id,
        userId: coachId,
        orgId: null,
        notifType: 'coach_system_deposit',
        title: 'Sistem Kasanıza Bakiye Yüklendi',
        body: `Yönetici tarafından sistem kasanıza +${roundedAmount} TL tanımlandı. Güncel bakiye: ${result.newSystemBalance} TL.`,
        actionUrl: '/koc/cuzdan-kazanc',
        isRead: false,
        createdAt: firebase_admin_js_1.Timestamp.now(),
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
    });
    let referralReward = { rewarded: false };
    if (bucket === 'cash') {
        referralReward = await processCoachDepositReferral({
            database: firebase_admin_js_1.db,
            coachId,
            depositAmount: roundedAmount,
            referenceId: result.transactionId,
        });
    }
    return {
        ...result,
        referralReward,
    };
});
/**
 * 2) adminUpdateCoachPricingOverrides — Koça Özel Komisyon Oranı ve Taban Kesinti İstisnaları
 */
exports.adminUpdateCoachPricingOverrides = (0, https_1.onCall)({ region: REGION, cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    if (!(0, subscriptions_lifecycle_functions_js_1.isAdminAuthToken)(request.auth.token)) {
        throw new https_1.HttpsError('permission-denied', 'Bu işlem yalnızca Süper Yönetici veya Genel Merkez Yöneticisi yetkisine açıktır.');
    }
    const data = (request.data ?? {});
    const coachId = sanitizeText(data.coachId, 128);
    if (!coachId) {
        throw new https_1.HttpsError('invalid-argument', 'Koç kimliği zorunludur.');
    }
    const parseNullableNumber = (val, min, max) => {
        if (val === null || val === undefined || val === '')
            return null;
        const num = Number(val);
        if (!Number.isFinite(num) || num < min || num > max) {
            throw new https_1.HttpsError('invalid-argument', `Geçersiz sayısal değer (${min}–${max} aralığında olmalıdır).`);
        }
        return Math.round(num * 100) / 100;
    };
    const patch = {
        specialDeductionRate: parseNullableNumber(data.specialDeductionRate, 0, 100),
        specialMinDeductionBronze: parseNullableNumber(data.specialMinDeductionBronze, 0, 50000),
        specialMinDeductionSilver: parseNullableNumber(data.specialMinDeductionSilver, 0, 50000),
        specialMinDeductionGold: parseNullableNumber(data.specialMinDeductionGold, 0, 50000),
        updatedAt: firebase_admin_js_1.Timestamp.now(),
    };
    const coachRef = firebase_admin_js_1.db.collection('users').doc(coachId);
    const snap = await coachRef.get();
    if (!snap.exists) {
        throw new https_1.HttpsError('not-found', 'Koç hesabı bulunamadı.');
    }
    const batch = firebase_admin_js_1.db.batch();
    batch.update(coachRef, patch);
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId: null,
        performedBy: request.auth.uid,
        actionType: 'admin_coach_pricing_override',
        targetCollection: 'users',
        targetDocId: coachId,
        changesDiff: { after: patch },
        createdAt: patch.updatedAt,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    await batch.commit();
    return { coachId, ...patch };
});
/**
 * 3) coachDepositStudentWallet — Katman 2 Öğrenci TL Cüzdanına Koç Yüklemesi
 * ÖNEMLİ: Bu aşamada koçun `systemBalance` bakiyesinden KESİNTİ YAPILMAZ.
 * Yükleme tamamlandığında süresi dolmuş öğrenci için otomatik yenileme tetiklenir.
 */
exports.coachDepositStudentWallet = (0, https_1.onCall)({ region: REGION, cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const coachUid = request.auth.uid;
    const data = (request.data ?? {});
    const studentId = sanitizeText(data.studentId, 128);
    const amount = Number(data.amount ?? 0);
    const note = sanitizeText(data.note, 220) || 'Koç tarafından öğrenci cüzdanına TL bakiye yüklemesi';
    if (!studentId) {
        throw new https_1.HttpsError('invalid-argument', 'Öğrenci seçilmelidir.');
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 200000) {
        throw new https_1.HttpsError('invalid-argument', 'Yükleme tutarı 1 TL ile 200.000 TL arasında olmalıdır.');
    }
    const roundedAmount = Math.round(amount * 100) / 100;
    const depositResult = await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const coachRef = firebase_admin_js_1.db.collection('users').doc(coachUid);
        const studentRef = firebase_admin_js_1.db.collection('users').doc(studentId);
        const [coachSnap, studentSnap] = await Promise.all([
            tx.get(coachRef),
            tx.get(studentRef),
        ]);
        if (!coachSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Koç hesabı bulunamadı.');
        }
        const coachData = coachSnap.data() ?? {};
        if (coachData.approvalStatus === 'pending' || coachData.approvalStatus === 'rejected') {
            throw new https_1.HttpsError('permission-denied', 'Öğrenci cüzdanına bakiye tanımlamak için eğitimci hesabınızın onaylı olması gerekir.');
        }
        if (!studentSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Öğrenci hesabı bulunamadı.');
        }
        const studentData = studentSnap.data() ?? {};
        if (studentData.activeCoachId !== coachUid) {
            throw new https_1.HttpsError('permission-denied', 'Yalnızca kendi aktif koçluk öğrencinizin TL cüzdanına bakiye tanımlayabilirsiniz.');
        }
        const prevBalance = Math.max(0, Number(studentData.walletBalance ?? 0) || 0);
        const nextBalance = Math.round((prevBalance + roundedAmount) * 100) / 100;
        const nowTs = firebase_admin_js_1.Timestamp.now();
        const studentFullName = `${String(studentData.firstName ?? '')} ${String(studentData.lastName ?? '')}`.trim() ||
            'Öğrenci';
        tx.update(studentRef, {
            walletBalance: nextBalance,
            updatedAt: nowTs,
        });
        const txRef = firebase_admin_js_1.db.collection('wallet_transactions').doc();
        tx.set(txRef, {
            id: txRef.id,
            walletId: coachUid,
            studentId,
            coachId: coachUid,
            type: 'DEPOSIT',
            transactionType: 'student_wallet_deposit',
            balanceBucket: 'cash',
            amount: roundedAmount,
            balanceAfter: nextBalance,
            referenceType: 'coach_student_collection',
            referenceId: studentId,
            description: `${studentFullName} — ${note}`,
            createdAt: nowTs,
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            performedBy: coachUid,
            actionType: 'coach_student_wallet_deposit',
            targetCollection: 'users',
            targetDocId: studentId,
            changesDiff: {
                walletBalance: { before: prevBalance, after: nextBalance },
                amount: { before: 0, after: roundedAmount },
            },
            createdAt: nowTs,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        return {
            studentId,
            newStudentBalance: nextBalance,
            transactionId: txRef.id,
        };
    });
    const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
    await notifRef.set({
        id: notifRef.id,
        userId: studentId,
        orgId: null,
        notifType: 'student_wallet_deposit',
        title: 'Cüzdanınıza Bakiye Tanımlandı',
        body: `Koçunuz cüzdanınıza +${roundedAmount} TL yükledi. Güncel bakiyeniz: ${depositResult.newStudentBalance} TL.`,
        actionUrl: '/ogrenci/abonelikler',
        isRead: false,
        createdAt: firebase_admin_js_1.Timestamp.now(),
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
    });
    // Süresi dolmuş öğrencide otomatik yenilemeyi anında tetikle
    const autoRenewalResult = await (0, subscriptions_lifecycle_functions_js_1.runAutoRenewIfDue)(firebase_admin_js_1.db, studentId);
    // Eğer otomatik yenileme gerçekleştiyse güncel bakiyeyi tekrar oku
    let finalStudentBalance = depositResult.newStudentBalance;
    if (autoRenewalResult.status === 'renewed') {
        const updatedSnap = await firebase_admin_js_1.db.collection('users').doc(studentId).get();
        finalStudentBalance = Number(updatedSnap.data()?.walletBalance ?? finalStudentBalance);
    }
    return {
        studentId,
        transactionId: depositResult.transactionId,
        newStudentBalance: finalStudentBalance,
        autoRenewalResult,
    };
});
/**
 * 4) coachUpsertPackageOrDiscount — Koç Paket Fiyatı / Özel Paket Oluşturucu / Öğrenci Özel % İndirimi
 */
exports.coachUpsertPackageOrDiscount = (0, https_1.onCall)({ region: REGION, cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const coachUid = request.auth.uid;
    const data = (request.data ?? {});
    const action = sanitizeText(data.action, 40);
    const coachUserRef = firebase_admin_js_1.db.collection('users').doc(coachUid);
    const providerRef = firebase_admin_js_1.db.collection('provider_profiles').doc(coachUid);
    const [coachSnap, providerSnap, globalPolicy, featureCatalog] = await Promise.all([
        coachUserRef.get(),
        providerRef.get(),
        (0, subscriptions_lifecycle_functions_js_1.loadGlobalFinancialPolicy)(firebase_admin_js_1.db),
        (0, subscriptions_lifecycle_functions_js_1.loadFeatureCatalog)(firebase_admin_js_1.db),
    ]);
    if (!coachSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Koç hesabı bulunamadı.');
    }
    const coachData = coachSnap.data() ?? {};
    if (coachData.approvalStatus === 'pending' || coachData.approvalStatus === 'rejected') {
        throw new https_1.HttpsError('permission-denied', 'Paket veya indirim tanımlamak için koç hesabınızın onaylı olması gerekir.');
    }
    const overrides = (0, subscriptions_lifecycle_functions_js_1.extractCoachOverrides)(coachData);
    const nowTs = firebase_admin_js_1.Timestamp.now();
    if (action === 'update_template_price') {
        const templateKey = sanitizeText(data.templateKey, 16);
        if (templateKey !== 'bronze' && templateKey !== 'silver' && templateKey !== 'gold') {
            throw new https_1.HttpsError('invalid-argument', 'Geçersiz hazır paket şablonu.');
        }
        const listPrice = Math.floor(Number(data.listPrice ?? 0));
        const { minSystemDeduction } = (0, pricing_engine_js_1.resolveEffectiveDeductionParams)({
            templateKey,
            globalPolicy,
            coachOverrides: overrides,
        });
        if (!Number.isFinite(listPrice) || listPrice < minSystemDeduction || listPrice > 250000) {
            throw new https_1.HttpsError('invalid-argument', `Paket satış fiyatı minimum sistem kesintisi olan ${minSystemDeduction} TL altında olamaz.`);
        }
        const currentPrices = (providerSnap.data()?.subscriptionTemplatePrices ?? {});
        const nextPrices = {
            ...currentPrices,
            [templateKey]: listPrice,
        };
        const batch = firebase_admin_js_1.db.batch();
        batch.set(providerRef, {
            subscriptionTemplatePrices: nextPrices,
            updatedAt: nowTs,
        }, { merge: true });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        batch.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            performedBy: coachUid,
            actionType: 'coach_template_price_updated',
            targetCollection: 'provider_profiles',
            targetDocId: coachUid,
            changesDiff: {
                [templateKey]: { before: currentPrices[templateKey] ?? null, after: listPrice },
            },
            createdAt: nowTs,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        await batch.commit();
        return { action, templateKey, listPrice, minSystemDeduction };
    }
    if (action === 'upsert_custom_package') {
        const pkgInput = (data.packageData ?? {});
        const rawId = sanitizeText(pkgInput.id, 64);
        const pkgId = rawId && /^[a-zA-Z0-9_-]{3,48}$/.test(rawId)
            ? rawId
            : `custom_${Date.now().toString(36)}`;
        const name = sanitizeText(pkgInput.name, 80);
        const description = sanitizeText(pkgInput.description, 280);
        const badgeText = sanitizeText(pkgInput.badgeText, 32) || 'Özel Paket';
        if (name.length < 3) {
            throw new https_1.HttpsError('invalid-argument', 'Paket adı en az 3 karakter olmalıdır.');
        }
        const rawFeatures = (pkgInput.features ?? {});
        const rawQuotas = (pkgInput.quotas ?? {});
        const features = {
            weekly_monthly_tracking: rawFeatures.weekly_monthly_tracking !== false,
            basic_exam_tracking: rawFeatures.basic_exam_tracking !== false,
            monthly_parent_report: rawFeatures.monthly_parent_report === true,
            institutional_detailed_exam: rawFeatures.institutional_detailed_exam === true,
            weekly_parent_report: rawFeatures.weekly_parent_report === true,
            auto_error_remediation_test: rawFeatures.auto_error_remediation_test === true,
            comprehensive_parent_report: rawFeatures.comprehensive_parent_report === true,
            student_parent_ai_assistant: rawFeatures.student_parent_ai_assistant === true,
        };
        const aiQuota = Math.min(500, Math.max(0, Math.floor(Number(rawQuotas.aiQuestionQuota ?? 0) || 0)));
        const quotas = {
            personalityAnalyses: Math.min(60, Math.max(0, Math.floor(Number(rawQuotas.personalityAnalyses ?? 0) || 0))),
            timeManagementAssistants: Math.min(10, Math.max(0, Math.floor(Number(rawQuotas.timeManagementAssistants ?? 0) || 0))),
            supportiveOnlinePrograms: Math.min(36, Math.max(0, Math.floor(Number(rawQuotas.supportiveOnlinePrograms ?? 0) || 0))),
            aiQuestionQuota: aiQuota,
            trialAiQuestionQuota: aiQuota > 0 ? Math.max(1, Math.round(aiQuota * 0.15)) : 0,
        };
        const computedMin = Math.max(500, (0, pricing_engine_js_1.calculateFeaturePackageMinDeduction)({ features, quotas }, featureCatalog));
        const listPrice = Math.floor(Number(pkgInput.listPrice ?? 0));
        if (!Number.isFinite(listPrice) || listPrice < computedMin || listPrice > 250000) {
            throw new https_1.HttpsError('invalid-argument', `Özel paket satış fiyatı hesaplanan minimum FocusON sistem kesintisi (${computedMin} TL) altında olamaz.`);
        }
        const existingCustom = Array.isArray(providerSnap.data()?.customPackages)
            ? ([...providerSnap.data()?.customPackages])
            : [];
        const filtered = existingCustom.filter((item) => item?.id !== pkgId);
        if (filtered.length >= 12) {
            throw new https_1.HttpsError('failed-precondition', 'En fazla 12 adet özel koçluk paketi tanımlayabilirsiniz.');
        }
        const nextPkg = {
            id: pkgId,
            templateKey: 'custom',
            name,
            badgeText,
            description,
            listPrice,
            minSystemDeduction: computedMin,
            durationDays: 28,
            features,
            quotas,
            isActive: true,
            isCustom: true,
            updatedAtIso: new Date().toISOString(),
        };
        filtered.push(nextPkg);
        const batch = firebase_admin_js_1.db.batch();
        batch.set(providerRef, {
            customPackages: filtered,
            updatedAt: nowTs,
        }, { merge: true });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        batch.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            performedBy: coachUid,
            actionType: 'coach_custom_package_upserted',
            targetCollection: 'provider_profiles',
            targetDocId: coachUid,
            changesDiff: { after: nextPkg },
            createdAt: nowTs,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        await batch.commit();
        return { action, packageData: nextPkg };
    }
    if (action === 'delete_custom_package') {
        const pkgId = sanitizeText(data.packageId, 64);
        if (!pkgId) {
            throw new https_1.HttpsError('invalid-argument', 'Silinecek paket kimliği zorunludur.');
        }
        const existingCustom = Array.isArray(providerSnap.data()?.customPackages)
            ? ([...providerSnap.data()?.customPackages])
            : [];
        const updated = existingCustom.map((item) => item?.id === pkgId ? { ...item, isActive: false } : item);
        await providerRef.set({
            customPackages: updated,
            updatedAt: nowTs,
        }, { merge: true });
        return { action, packageId: pkgId, deactivated: true };
    }
    if (action === 'set_student_discount') {
        const studentId = sanitizeText(data.studentId, 128);
        const packageId = sanitizeText(data.packageId, 64);
        const discountPercent = Number(data.discountPercent ?? 0);
        if (!studentId || !packageId) {
            throw new https_1.HttpsError('invalid-argument', 'Öğrenci ve paket bilgisi zorunludur.');
        }
        if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
            throw new https_1.HttpsError('invalid-argument', 'İndirim oranı %0 ile %100 arasında olmalıdır.');
        }
        const studentRef = firebase_admin_js_1.db.collection('users').doc(studentId);
        const studentSnap = await studentRef.get();
        if (!studentSnap.exists || studentSnap.data()?.activeCoachId !== coachUid) {
            throw new https_1.HttpsError('permission-denied', 'Yalnızca kendi aktif koçluk öğrencinize özel indirim tanımlayabilirsiniz.');
        }
        const cleanPct = Math.round(discountPercent * 100) / 100;
        const currentDiscounts = (studentSnap.data()?.specialDiscounts ?? {});
        const nextDiscounts = {
            ...currentDiscounts,
            [packageId]: cleanPct,
        };
        const batch = firebase_admin_js_1.db.batch();
        batch.update(studentRef, {
            specialDiscounts: nextDiscounts,
            updatedAt: nowTs,
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        batch.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            performedBy: coachUid,
            actionType: 'coach_student_discount_updated',
            targetCollection: 'users',
            targetDocId: studentId,
            changesDiff: {
                packageId: { before: null, after: packageId },
                discountPercent: { before: currentDiscounts[packageId] ?? 0, after: cleanPct },
            },
            createdAt: nowTs,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        await batch.commit();
        return { action, studentId, packageId, discountPercent: cleanPct };
    }
    throw new https_1.HttpsError('invalid-argument', `Desteklenmeyen işlem türü: ${action}`);
});
//# sourceMappingURL=dual-wallet.functions.js.map