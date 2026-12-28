"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertValidSegment = assertValidSegment;
exports.buildDeterministicLinkId = buildDeterministicLinkId;
exports.addDaysToTimestamp = addDaysToTimestamp;
exports.buildTtlTimestamp = buildTtlTimestamp;
exports.getCoachCyclePricing = getCoachCyclePricing;
exports.getDiscoveryMaskingEnabled = getDiscoveryMaskingEnabled;
exports.assertNoAntiPoachingViolation = assertNoAntiPoachingViolation;
// FILE: functions/src/utils/link-guards.ts
const https_1 = require("firebase-functions/v2/https");
const firestore_1 = require("firebase-admin/firestore");
const DEFAULT_PRICING = {
    currency: 'TRY',
    coachPrepaid28dPerStudent: 250,
    gracePeriodDays: 7,
    prepaidTiers: {
        bronze: 250,
        silver: 450,
        gold: 750,
    },
};
function assertValidSegment(value, label, allowUnderscore = false) {
    if (typeof value !== 'string') {
        throw new https_1.HttpsError('invalid-argument', `${label} metin olmalıdır.`);
    }
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 128) {
        throw new https_1.HttpsError('invalid-argument', `${label} geçerli uzunlukta olmalıdır.`);
    }
    if (trimmed.includes('/')) {
        throw new https_1.HttpsError('invalid-argument', `${label} "/" karakteri içeremez.`);
    }
    if (!allowUnderscore && trimmed.includes('_')) {
        throw new https_1.HttpsError('invalid-argument', `${label} "_" karakteri içeremez.`);
    }
    return trimmed;
}
function buildDeterministicLinkId(studentId, providerId, providerRole, contextKey) {
    const s = assertValidSegment(studentId, 'studentId');
    const p = assertValidSegment(providerId, 'providerId');
    const r = assertValidSegment(providerRole, 'providerRole', true);
    const c = assertValidSegment(contextKey, 'contextKey');
    return `${s}_${p}_${r}_${c}`;
}
function addDaysToTimestamp(baseTs, days) {
    const ms = baseTs.toMillis() + Math.max(0, days) * 86_400_000;
    return firestore_1.Timestamp.fromMillis(ms);
}
function buildTtlTimestamp(days) {
    return firestore_1.Timestamp.fromMillis(Date.now() + Math.max(1, days) * 86_400_000);
}
async function getCoachCyclePricing(db, tx) {
    const ref = db.collection('system_settings').doc('financial');
    const snap = tx ? await tx.get(ref) : await ref.get();
    if (!snap.exists) {
        return DEFAULT_PRICING;
    }
    const rawData = snap.data() ?? {};
    const config = (rawData.config ?? {});
    const rawTiers = (config.prepaidTiers ?? {});
    const baseFeeCandidate = typeof config.coachPrepaid28dPerStudent === 'number'
        ? config.coachPrepaid28dPerStudent
        : typeof config.perStudentCycleFee === 'number'
            ? config.perStudentCycleFee
            : DEFAULT_PRICING.coachPrepaid28dPerStudent;
    const graceCandidate = typeof config.gracePeriodDays === 'number' && config.gracePeriodDays >= 1
        ? Math.round(config.gracePeriodDays)
        : DEFAULT_PRICING.gracePeriodDays;
    const bronze = typeof rawTiers.bronze === 'number' && rawTiers.bronze >= 0
        ? rawTiers.bronze
        : baseFeeCandidate;
    const silver = typeof rawTiers.silver === 'number' && rawTiers.silver >= 0
        ? rawTiers.silver
        : DEFAULT_PRICING.prepaidTiers.silver;
    const gold = typeof rawTiers.gold === 'number' && rawTiers.gold >= 0
        ? rawTiers.gold
        : DEFAULT_PRICING.prepaidTiers.gold;
    return {
        currency: typeof config.currency === 'string' && config.currency.trim()
            ? config.currency.trim()
            : DEFAULT_PRICING.currency,
        coachPrepaid28dPerStudent: Math.max(0, baseFeeCandidate),
        gracePeriodDays: graceCandidate,
        prepaidTiers: { bronze, silver, gold },
    };
}
async function getDiscoveryMaskingEnabled(db, tx) {
    const ref = db.collection('system_settings').doc('security');
    const snap = tx ? await tx.get(ref) : await ref.get();
    if (!snap.exists) {
        return true;
    }
    const config = (snap.data()?.config ?? {});
    return config.discoveryContactMaskingEnabled !== false;
}
/**
 * Kurum İçi Engelleme (Anti-Poaching — Faz 6.13 Çift Yönlü):
 * Öğrencinin dershane/okul kurumu (`activeCourseOrgId`) VEYA dış kurumsal koçluk kurumu
 * (`activeCoachOrgId`) `antiPoachingEnabled === true` ise ve hedef eğitimci o kurumla
 * ilişkiliyse (`affiliatedOrgIds` veya aktif üyelik) bağımsız (`independent`) kanaldan
 * bağ talebi, kod bağlantısı ve onay kesin olarak reddedilir.
 */
async function assertNoAntiPoachingViolation(db, studentDoc, providerId, contextType, tx) {
    if (contextType !== 'independent') {
        return;
    }
    const orgIdsSet = new Set();
    for (const rawId of [studentDoc.activeCourseOrgId, studentDoc.activeCoachOrgId]) {
        if (typeof rawId === 'string' && rawId.trim()) {
            orgIdsSet.add(rawId.trim());
        }
    }
    const orgIdsToCheck = Array.from(orgIdsSet);
    if (orgIdsToCheck.length === 0) {
        return;
    }
    const providerRef = db.collection('provider_profiles').doc(providerId);
    const providerSnap = tx ? await tx.get(providerRef) : await providerRef.get();
    const providerData = providerSnap.exists ? providerSnap.data() ?? {} : {};
    const affiliatedOrgIds = Array.isArray(providerData.affiliatedOrgIds)
        ? providerData.affiliatedOrgIds.filter((item) => typeof item === 'string')
        : [];
    for (const orgId of orgIdsToCheck) {
        const orgRef = db.collection('organizations').doc(orgId);
        const membershipRef = db.collection('memberships').doc(`${orgId}_${providerId}`);
        const [orgSnap, membershipSnap] = tx
            ? await Promise.all([tx.get(orgRef), tx.get(membershipRef)])
            : await Promise.all([orgRef.get(), membershipRef.get()]);
        if (!orgSnap.exists) {
            continue;
        }
        const orgData = orgSnap.data() ?? {};
        if (orgData.isDeleted === true || orgData.antiPoachingEnabled !== true) {
            continue;
        }
        const isAffiliated = affiliatedOrgIds.includes(orgId);
        const memData = membershipSnap.exists ? membershipSnap.data() ?? {} : {};
        const isActiveOrgMember = membershipSnap.exists &&
            memData.isDeleted !== true &&
            memData.status === 'active';
        if (isAffiliated || isActiveOrgMember) {
            throw new https_1.HttpsError('permission-denied', 'ANTI_POACHING_BLOCKED: Aktif olarak kayıtlı olduğunuz kurumun eğitimcisine bağımsız kanaldan bağlanamazsınız.');
        }
    }
}
//# sourceMappingURL=link-guards.js.map