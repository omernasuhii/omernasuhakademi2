"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.commitCatalogImportBatch = exports.previewCatalogImportDryRun = void 0;
// FILE: functions/src/catalog/catalog-import.functions.ts
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const catalog_import_sanitizer_js_1 = require("./catalog-import-sanitizer.js");
const REGION = 'europe-west1';
const VALID_DOMAINS = new Set(['curriculum', 'youtube', 'tercih', 'rag']);
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
async function assertCanImportCatalog(auth, domain) {
    if (!auth?.uid)
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    const claims = (auth.token ?? {});
    if (claims['isSuperAdmin'] === true || claims['roleId'] === 'super_admin' || (0, staff_permissions_js_1.isSuperAdminClaims)(claims)) {
        return { actorUid: auth.uid, actorRoleId: 'super_admin', isSuperAdmin: true };
    }
    try {
        if (domain === 'curriculum' || domain === 'rag') {
            const res = await (0, staff_permissions_js_1.assertStaffPermission)(firebase_admin_js_1.db, auth.uid, claims, 'curriculum.manage');
            return { actorUid: res.actorUid, actorRoleId: res.roleId, isSuperAdmin: res.isSuperAdmin };
        }
        try {
            const res = await (0, staff_permissions_js_1.assertStaffPermission)(firebase_admin_js_1.db, auth.uid, claims, 'catalog.approve');
            return { actorUid: res.actorUid, actorRoleId: res.roleId, isSuperAdmin: res.isSuperAdmin };
        }
        catch (err) {
            if (err instanceof https_1.HttpsError && err.code === 'permission-denied') {
                const res = await (0, staff_permissions_js_1.assertStaffPermission)(firebase_admin_js_1.db, auth.uid, claims, 'curriculum.manage');
                return { actorUid: res.actorUid, actorRoleId: res.roleId, isSuperAdmin: res.isSuperAdmin };
            }
            throw err;
        }
    }
    catch (err) {
        if (err instanceof https_1.HttpsError && err.code === 'permission-denied')
            throw new https_1.HttpsError('permission-denied', 'CATALOG_IMPORT_FORBIDDEN');
        throw err;
    }
}
function parseCatalogImportRequest(rawData) {
    if (!isPlain(rawData))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_IMPORT_PAYLOAD');
    const domain = rawData['domain'];
    if (typeof domain !== 'string' || !VALID_DOMAINS.has(domain)) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_CATALOG_DOMAIN');
    }
    const typedDomain = domain;
    const curObj = isPlain(rawData['curriculum']) ? rawData['curriculum'] : {};
    const ytObj = isPlain(rawData['youtube']) ? rawData['youtube'] : {};
    const terObj = isPlain(rawData['tercih']) ? rawData['tercih'] : {};
    const ragObj = isPlain(rawData['rag']) ? rawData['rag'] : {};
    const levels = Array.isArray(curObj['levels']) ? curObj['levels'] : [];
    const subjects = Array.isArray(curObj['subjects']) ? curObj['subjects'] : [];
    const topics = Array.isArray(curObj['topics']) ? curObj['topics'] : [];
    const youtubeItems = Array.isArray(ytObj['items']) ? ytObj['items'] : [];
    const tercihItems = Array.isArray(terObj['items']) ? terObj['items'] : [];
    const ragChunks = Array.isArray(ragObj['chunks']) ? ragObj['chunks'] : [];
    const totalCount = typedDomain === 'curriculum' ? levels.length + subjects.length + topics.length
        : typedDomain === 'youtube' ? youtubeItems.length
            : typedDomain === 'tercih' ? tercihItems.length : ragChunks.length;
    if (totalCount === 0)
        throw new https_1.HttpsError('invalid-argument', 'EMPTY_IMPORT_BATCH');
    if (totalCount > catalog_import_sanitizer_js_1.MAX_RECORDS_PER_REQUEST) {
        throw new https_1.HttpsError('invalid-argument', `MAX_RECORDS_PER_REQUEST_EXCEEDED: Tek çağrıda en fazla ${catalog_import_sanitizer_js_1.MAX_RECORDS_PER_REQUEST} kayıt gönderilebilir.`);
    }
    const rawLabel = typeof rawData['sourceLabel'] === 'string' ? rawData['sourceLabel'].replace(/[<>]/g, '').trim() : '';
    const rawDigest = typeof rawData['expectedPreviewDigest'] === 'string' ? rawData['expectedPreviewDigest'].trim() : '';
    const chunkIndex = typeof rawData['chunkIndex'] === 'number' && Number.isFinite(rawData['chunkIndex']) ? Math.max(1, Math.trunc(rawData['chunkIndex'])) : null;
    const totalChunks = typeof rawData['totalChunks'] === 'number' && Number.isFinite(rawData['totalChunks']) ? Math.max(1, Math.trunc(rawData['totalChunks'])) : null;
    return {
        domain: typedDomain, levels, subjects, topics, youtubeItems, tercihItems, ragChunks,
        sourceLabel: rawLabel ? rawLabel.slice(0, 120) : null,
        expectedPreviewDigest: rawDigest ? rawDigest.slice(0, 64) : null, chunkIndex, totalChunks,
    };
}
/** Yalnızca `contentHash` ve `isDeleted` projeksiyonuyla mevcut koleksiyon özetini okur. */
async function loadCollectionContentHashMap(collectionName) {
    const snap = await firebase_admin_js_1.db.collection(collectionName).select('contentHash', 'isDeleted').get();
    const map = new Map();
    for (const doc of snap.docs) {
        const data = doc.data();
        if (data.isDeleted !== true && typeof data.contentHash === 'string' && data.contentHash.length > 0)
            map.set(doc.id, data.contentHash);
    }
    return map;
}
async function buildServerPreviewPlan(parsed) {
    const plans = [];
    let issues = [];
    if (parsed.domain === 'curriculum') {
        const san = (0, catalog_import_sanitizer_js_1.sanitizeCurriculumBatch)({ levels: parsed.levels, subjects: parsed.subjects, topics: parsed.topics });
        issues = san.issues;
        const countCol = (col) => issues.filter((i) => i.collectionName === col).length;
        const [lvlMap, subMap, topMap] = await Promise.all([
            loadCollectionContentHashMap(catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.curriculumLevels),
            loadCollectionContentHashMap(catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.curriculumSubjects),
            loadCollectionContentHashMap(catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.curriculumTopics),
        ]);
        plans.push({ collectionName: catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.curriculumLevels, diff: (0, catalog_import_sanitizer_js_1.computeServerCollectionDiff)(san.levels, lvlMap, countCol(catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.curriculumLevels)) }, { collectionName: catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.curriculumSubjects, diff: (0, catalog_import_sanitizer_js_1.computeServerCollectionDiff)(san.subjects, subMap, countCol(catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.curriculumSubjects)) }, { collectionName: catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.curriculumTopics, diff: (0, catalog_import_sanitizer_js_1.computeServerCollectionDiff)(san.topics, topMap, countCol(catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.curriculumTopics)) });
    }
    else if (parsed.domain === 'youtube') {
        const san = (0, catalog_import_sanitizer_js_1.sanitizeYoutubeBatch)(parsed.youtubeItems);
        issues = san.issues;
        const existing = await loadCollectionContentHashMap(catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.curatedResources);
        plans.push({ collectionName: catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.curatedResources, diff: (0, catalog_import_sanitizer_js_1.computeServerCollectionDiff)(san.items, existing, issues.length) });
    }
    else if (parsed.domain === 'tercih') {
        const san = (0, catalog_import_sanitizer_js_1.sanitizeTercihBatch)(parsed.tercihItems);
        issues = san.issues;
        const existing = await loadCollectionContentHashMap(catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.guidanceDepartments);
        plans.push({
            collectionName: catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.guidanceDepartments,
            diff: (0, catalog_import_sanitizer_js_1.computeServerCollectionDiff)(san.items, existing, issues.length, (i) => `${i.universityName} - ${i.departmentName}`),
        });
    }
    else {
        const san = (0, catalog_import_sanitizer_js_1.sanitizeRagBatch)(parsed.ragChunks);
        issues = san.issues;
        const existing = await loadCollectionContentHashMap(catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.ragKnowledgeChunks);
        plans.push({ collectionName: catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.ragKnowledgeChunks, diff: (0, catalog_import_sanitizer_js_1.computeServerCollectionDiff)(san.items, existing, issues.length) });
    }
    const totals = plans.reduce((acc, p) => ({
        toCreate: acc.toCreate + p.diff.summary.toCreate, toUpdate: acc.toUpdate + p.diff.summary.toUpdate,
        unchanged: acc.unchanged + p.diff.summary.unchanged, invalid: acc.invalid + p.diff.summary.invalid,
        totalIncoming: acc.totalIncoming + p.diff.summary.totalIncoming,
    }), { toCreate: 0, toUpdate: 0, unchanged: 0, invalid: 0, totalIncoming: 0 });
    const previewDigest = (0, catalog_import_sanitizer_js_1.computePreviewDigest)(parsed.domain, plans);
    const collections = plans.map((p) => ({
        collectionName: p.collectionName, summary: p.diff.summary, sampleCreates: p.diff.sampleCreates, sampleUpdates: p.diff.sampleUpdates,
    }));
    return {
        plans,
        preview: {
            domain: parsed.domain, previewDigest, totals, collections,
            invalidCount: issues.length, issues: issues.slice(0, catalog_import_sanitizer_js_1.MAX_RETURNED_ISSUES), hasMoreIssues: issues.length > catalog_import_sanitizer_js_1.MAX_RETURNED_ISSUES,
        },
    };
}
/** 1) Firestore'a yazmadan sunucu doğrulaması, SHA-256 diff ve `previewDigest` üretir. */
exports.previewCatalogImportDryRun = (0, https_1.onCall)({ region: REGION, memory: '512MiB', timeoutSeconds: 120, maxInstances: 10, cors: true }, async (request) => {
    const parsed = parseCatalogImportRequest(request.data);
    await assertCanImportCatalog(request.auth, parsed.domain);
    const { preview } = await buildServerPreviewPlan(parsed);
    return preview;
});
/** 2) Değişmeyenleri atlayıp yalnızca yeni/değişen kayıtları 400'lü atomik WriteBatch ile yazar. */
exports.commitCatalogImportBatch = (0, https_1.onCall)({ region: REGION, memory: '512MiB', timeoutSeconds: 120, maxInstances: 5, cors: true }, async (request) => {
    const parsed = parseCatalogImportRequest(request.data);
    const actor = await assertCanImportCatalog(request.auth, parsed.domain);
    const { plans, preview } = await buildServerPreviewPlan(parsed);
    if (parsed.expectedPreviewDigest && parsed.expectedPreviewDigest !== preview.previewDigest) {
        throw new https_1.HttpsError('aborted', 'PREVIEW_DIGEST_MISMATCH: Önizlemeden sonra katalog verisi değişmiş; lütfen yeniden önizleme alın.');
    }
    const collectionResults = [];
    for (const plan of plans) {
        const work = [
            ...plan.diff.createItems.map((record) => ({ record, isCreate: true })),
            ...plan.diff.updateItems.map((record) => ({ record, isCreate: false })),
        ];
        let written = 0;
        let batchCount = 0;
        for (let i = 0; i < work.length; i += catalog_import_sanitizer_js_1.MAX_BATCH_SIZE) {
            const chunk = work.slice(i, i + catalog_import_sanitizer_js_1.MAX_BATCH_SIZE);
            const batch = firebase_admin_js_1.db.batch();
            for (const { record, isCreate } of chunk) {
                const clean = (0, catalog_import_sanitizer_js_1.stripUndefinedDeepServer)(record);
                const ragExtras = parsed.domain === 'rag'
                    ? isCreate
                        ? { embeddingStatus: 'pending', embeddingModel: null, embeddingVector: null, vectorRefId: null, embeddingUpdatedAt: null, lastIndexedAt: firebase_admin_js_1.FieldValue.serverTimestamp(), expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365) }
                        : { embeddingStatus: 'pending', embeddingUpdatedAt: null, lastIndexedAt: firebase_admin_js_1.FieldValue.serverTimestamp(), expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365) }
                    : {};
                const payload = isCreate
                    ? { ...clean, ...ragExtras, importSourceLabel: parsed.sourceLabel, updatedByUid: actor.actorUid, createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(), updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp() }
                    : { ...clean, ...ragExtras, importSourceLabel: parsed.sourceLabel, updatedByUid: actor.actorUid, updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp() };
                batch.set(firebase_admin_js_1.db.collection(plan.collectionName).doc(record.id), payload, { merge: true });
            }
            await batch.commit();
            written += chunk.length;
            batchCount += 1;
        }
        collectionResults.push({
            collectionName: plan.collectionName, created: plan.diff.summary.toCreate, updated: plan.diff.summary.toUpdate,
            unchanged: plan.diff.summary.unchanged, invalid: plan.diff.summary.invalid, written, batchCount,
        });
    }
    const totals = collectionResults.reduce((acc, c) => ({
        created: acc.created + c.created, updated: acc.updated + c.updated,
        unchanged: acc.unchanged + c.unchanged, invalid: acc.invalid + c.invalid, written: acc.written + c.written,
    }), { created: 0, updated: 0, unchanged: 0, invalid: 0, written: 0 });
    let auditLogId = null;
    if (totals.written > 0) {
        const auditRef = firebase_admin_js_1.db.collection(catalog_import_sanitizer_js_1.CATALOG_COLLECTIONS.auditLogs).doc();
        auditLogId = auditRef.id;
        await auditRef.set({
            id: auditRef.id, orgId: null, action: 'catalog_import_committed', actionType: 'catalog_import_committed',
            actorUid: actor.actorUid, actorRoleId: actor.actorRoleId, performedBy: actor.actorUid,
            domain: parsed.domain, sourceLabel: parsed.sourceLabel, chunkIndex: parsed.chunkIndex, totalChunks: parsed.totalChunks,
            previewDigest: preview.previewDigest, totals, collections: collectionResults,
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(), expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
    }
    return {
        committed: true, domain: parsed.domain, previewDigest: preview.previewDigest, totals,
        collections: collectionResults, invalidCount: preview.invalidCount, issues: preview.issues, auditLogId,
    };
});
//# sourceMappingURL=catalog-import.functions.js.map