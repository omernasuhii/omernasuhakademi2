"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isValidCatalogDocId = exports.computeCanonicalSha256Server = exports.MAX_SAMPLE_DIFF_IDS = exports.MAX_RETURNED_ISSUES = exports.MAX_BATCH_SIZE = exports.MAX_RECORDS_PER_REQUEST = exports.CATALOG_COLLECTIONS = void 0;
exports.stableStringifyServer = stableStringifyServer;
exports.stripUndefinedDeepServer = stripUndefinedDeepServer;
exports.isSafeHttpUrlServer = isSafeHttpUrlServer;
exports.isBlockedMarketingRagChunk = isBlockedMarketingRagChunk;
exports.sanitizeCurriculumBatch = sanitizeCurriculumBatch;
exports.sanitizeYoutubeBatch = sanitizeYoutubeBatch;
exports.sanitizeTercihBatch = sanitizeTercihBatch;
exports.sanitizeRagBatch = sanitizeRagBatch;
exports.computeServerCollectionDiff = computeServerCollectionDiff;
exports.computePreviewDigest = computePreviewDigest;
// FILE: functions/src/catalog/catalog-import-sanitizer.ts
const node_crypto_1 = require("node:crypto");
exports.CATALOG_COLLECTIONS = {
    curriculumLevels: 'curriculum_levels', curriculumSubjects: 'curriculum_subjects', curriculumTopics: 'curriculum_topics',
    curatedResources: 'resources_catalog', guidanceDepartments: 'guidance_departments', ragKnowledgeChunks: 'ai_knowledge_index', auditLogs: 'audit_logs',
};
exports.MAX_RECORDS_PER_REQUEST = 1500;
exports.MAX_BATCH_SIZE = 400;
exports.MAX_RETURNED_ISSUES = 50;
exports.MAX_SAMPLE_DIFF_IDS = 20;
const ALL_AUTHENTICATED_RAG_ROLES = [
    'student', 'coach', 'private_tutor', 'parent', 'institution_admin',
    'library_admin', 'store_admin', 'publisher', 'turnstile_desk',
    'hq_admin', 'super_admin', 'demo_user',
];
function resolveAllowedRagRoles(audienceRoles) {
    if (audienceRoles.some((r) => r === 'all_authenticated' || r === 'all' || r === '*')) {
        return [...ALL_AUTHENTICATED_RAG_ROLES];
    }
    const set = new Set(['super_admin', 'hq_admin']);
    for (const r of audienceRoles) {
        if (r && !PUBLIC_ONLY_ROLES.has(r.toLowerCase()))
            set.add(r);
    }
    return Array.from(set);
}
const DEFAULT_TASK_TYPES = ['question_solve', 'topic_study', 'video_watch', 'mock_exam'];
const MARKETING_KEYS = ['marketing', 'landing', 'public-home', 'vitrin', 'promo', 'pricing-public', 'seo', 'ad-copy', 'social-media', 'contact-public', 'hero-banner'];
const PUBLIC_ONLY_ROLES = new Set(['public_visitor', 'anonymous']);
const EXAM_CATS = new Set(['YKS', 'LGS', 'KPSS', 'SCHOOL', 'OTHER']);
const SCORE_TYPES = new Set(['SAY', 'EA', 'SOZ', 'DIL', 'TYT', 'OTHER']);
const UNI_TYPES = new Set(['devlet', 'vakif', 'kktc', 'yurtdisi', 'other']);
const isPlainObj = (v) => {
    if (v === null || typeof v !== 'object' || Array.isArray(v))
        return false;
    const proto = Object.getPrototypeOf(v);
    return (proto === Object.prototype || proto === null) && !('_methodName' in v || typeof v['toMillis'] === 'function');
};
const cleanStr = (v, maxLen) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen) || null : null;
const optStr = (v, maxLen) => (v === null || v === undefined ? null : cleanStr(v, maxLen));
const strArr = (v, maxItems, maxLen = 80) => Array.isArray(v) ? v.map((x) => cleanStr(x, maxLen)).filter((x) => x !== null).slice(0, maxItems) : [];
const intRange = (v, min, max, fb) => typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.trunc(v))) : fb;
const optInt = (v, min, max) => typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.trunc(v))) : null;
const optScore = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v * 1000) / 1000 : null;
const asElective = (v) => (v === 'din_kulturu' || v === 'felsefe_grubu' ? v : null);
const asDiff = (v) => (v === 'easy' || v === 'medium' || v === 'hard' ? v : null);
function resolveCurriculumVersion(codeOrTitle, explicit) {
    const cleanExp = optStr(explicit, 40);
    if (cleanExp)
        return cleanExp;
    const low = codeOrTitle.toLowerCase();
    return low.includes('maarif') || low.includes('yeni mufredat') || low.includes('yeni müfredat') ? '2024_maarif' : '2018_classic';
}
/** Adım 2.1 `stableStringify` ile birebir aynı kanonik JSON serileştirici. */
function stableStringifyServer(value) {
    if (value === null)
        return 'null';
    if (typeof value === 'boolean' || typeof value === 'string')
        return JSON.stringify(value);
    if (typeof value === 'number')
        return Number.isFinite(value) ? JSON.stringify(Object.is(value, -0) ? 0 : value) : 'null';
    if (value instanceof Date)
        return Number.isFinite(value.getTime()) ? JSON.stringify(value.toISOString()) : 'null';
    if (Array.isArray(value))
        return `[${value.map((x) => (x === undefined || typeof x === 'function' || typeof x === 'symbol' ? 'null' : stableStringifyServer(x))).join(',')}]`;
    if (typeof value === 'object') {
        const rec = value;
        const entries = [];
        for (const key of Object.keys(rec).sort()) {
            const entry = rec[key];
            if (entry !== undefined && typeof entry !== 'function' && typeof entry !== 'symbol')
                entries.push(`${JSON.stringify(key)}:${stableStringifyServer(entry)}`);
        }
        return `{${entries.join(',')}}`;
    }
    return 'null';
}
/** `node:crypto` ile Adım 2.1/2.2 uyumlu deterministik SHA-256 hex özeti üretir. */
const computeCanonicalSha256Server = (value) => (0, node_crypto_1.createHash)('sha256').update(stableStringifyServer(value), 'utf8').digest('hex');
exports.computeCanonicalSha256Server = computeCanonicalSha256Server;
/** Plain object ve dizilerdeki `undefined` alanları temizler, sonlu olmayan sayıları `null` yapar. */
function stripUndefinedDeepServer(value) {
    const walk = (v, seen) => {
        if (typeof v === 'number')
            return Number.isFinite(v) ? (Object.is(v, -0) ? 0 : v) : null;
        if (Array.isArray(v)) {
            if (seen.has(v))
                return v;
            seen.add(v);
            const out = v.filter((x) => x !== undefined).map((x) => walk(x, seen));
            seen.delete(v);
            return out;
        }
        if (isPlainObj(v)) {
            if (seen.has(v))
                return v;
            seen.add(v);
            const out = {};
            for (const [k, val] of Object.entries(v))
                if (val !== undefined)
                    out[k] = walk(val, seen);
            seen.delete(v);
            return out;
        }
        return v;
    };
    return walk(value, new WeakSet());
}
const sealServer = (obj, hashInput) => {
    const clean = stripUndefinedDeepServer(obj);
    return stripUndefinedDeepServer({ ...clean, contentHash: (0, exports.computeCanonicalSha256Server)(hashInput ? stripUndefinedDeepServer(hashInput) : clean) });
};
/** Firestore doküman kimliği kalkanı (`2..120`, path traversal ve kontrol karakterleri yasak). */
const isValidCatalogDocId = (id) => typeof id === 'string' && id === id.trim() && id.length >= 2 && id.length <= 120 && /^[a-z0-9][A-Za-z0-9_-]*$/.test(id);
exports.isValidCatalogDocId = isValidCatalogDocId;
/** Yalnızca `https://` veya `http://` URL'leri kabul eder; XSS şemalarını ve boşlukları reddeder. */
function isSafeHttpUrlServer(raw) {
    if (typeof raw !== 'string')
        return false;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 1024 || /[\u0000-\u001F\u007F\s]/.test(trimmed) || /^(?:javascript|data|vbscript|file):/i.test(trimmed))
        return false;
    try {
        const p = new URL(trimmed);
        return (p.protocol === 'https:' || p.protocol === 'http:') && p.hostname.length > 0;
    }
    catch {
        return false;
    }
}
/** Halka açık vitrin/pazarlama metinlerini veya yalnızca anonim rol hedefli RAG kayıtlarını eler. */
function isBlockedMarketingRagChunk(record) {
    if (record.isPublicMarketing === true)
        return true;
    const norm = (v) => (typeof v === 'string' ? v.trim().toLowerCase().replace(/[_\s]+/g, '-') : '');
    const sSlug = norm(record.sourceKey);
    const cSlug = norm(record.category);
    for (const key of MARKETING_KEYS) {
        const re = new RegExp(`(?:^|-)${key}(?:$|-)`);
        if ((sSlug && re.test(sSlug)) || (cSlug && re.test(cSlug)))
            return true;
    }
    const roles = strArr(record.audienceRoles, 20, 48).map((r) => r.toLowerCase());
    return roles.length > 0 && roles.every((r) => PUBLIC_ONLY_ROLES.has(r));
}
function sanitizeCurriculumBatch(payload) {
    const levels = [];
    const subjects = [];
    const topics = [];
    const issues = [];
    const addIssue = (index, collectionName, code, message, rawId) => {
        issues.push({ index, collectionName, code, message, ...(typeof rawId === 'string' ? { recordId: rawId.slice(0, 120) } : {}) });
    };
    (payload.levels ?? []).forEach((item, idx) => {
        if (!isPlainObj(item) || !(0, exports.isValidCatalogDocId)(item['id'])) {
            addIssue(idx, exports.CATALOG_COLLECTIONS.curriculumLevels, 'INVALID_DOC_ID', 'Geçersiz seviye ID.', isPlainObj(item) ? item['id'] : undefined);
            return;
        }
        const code = cleanStr(item['code'] ?? item['shortName'], 32);
        const title = cleanStr(item['title'] ?? item['name'], 120);
        if (!code || !title) {
            addIssue(idx, exports.CATALOG_COLLECTIONS.curriculumLevels, 'MISSING_LEVEL_FIELDS', 'Seviye kodu veya başlığı eksik.', item['id']);
            return;
        }
        const bps = [];
        for (const bp of (Array.isArray(item['subjectBlueprints']) ? item['subjectBlueprints'] : []).slice(0, 60)) {
            if (!isPlainObj(bp) || !(0, exports.isValidCatalogDocId)(bp['subjectId']))
                continue;
            const subjectTitle = cleanStr(bp['subjectTitle'], 120);
            if (subjectTitle)
                bps.push({ subjectId: bp['subjectId'], subjectTitle, questionCount: intRange(bp['questionCount'], 0, 500, 0), applicableTrackIds: strArr(bp['applicableTrackIds'], 16, 32), electiveGroup: asElective(bp['electiveGroup']) });
        }
        const orderIndex = intRange(item['orderIndex'] ?? item['sortOrder'], 1, 500, idx + 1);
        const totalQuestionCount = intRange(item['totalQuestionCount'], 0, 2000, 0);
        const effectiveQuestionsPerStudent = intRange(item['effectiveQuestionsPerStudent'], 0, 2000, totalQuestionCount);
        const defaultDurationMinutes = intRange(item['defaultDurationMinutes'], 0, 600, 0);
        const rhythmTickSeconds = intRange(item['rhythmTickSeconds'], 1, 3600, 60);
        const examCategory = EXAM_CATS.has(item['examCategory']) ? item['examCategory'] : 'OTHER';
        const isActive = item['isActive'] !== false;
        const hashPayload = {
            id: item['id'], code, title, examCategory, orderIndex, totalQuestionCount,
            effectiveQuestionsPerStudent, defaultDurationMinutes, rhythmTickSeconds,
            subjectBlueprints: bps, isActive, isDeleted: false,
        };
        levels.push(sealServer({
            ...hashPayload,
            name: cleanStr(item['name'], 120) ?? title,
            shortName: cleanStr(item['shortName'], 32) ?? code,
            description: optStr(item['description'], 300),
            color: optStr(item['color'], 64) ?? 'var(--accent-primary)',
            sortOrder: orderIndex,
            examRules: {
                wrongToCorrectDivisor: 4,
                defaultDurationMinutes,
                blockAlertMinutes: [30, 15, 5],
                rhythmTickSeconds,
                totalQuestionCount,
                effectiveQuestionsPerStudent,
            },
            curriculumVersion: resolveCurriculumVersion(`${code} ${title}`, item['curriculumVersion']),
        }, hashPayload));
    });
    (payload.subjects ?? []).forEach((item, idx) => {
        if (!isPlainObj(item) || !(0, exports.isValidCatalogDocId)(item['id']) || !(0, exports.isValidCatalogDocId)(item['levelId'])) {
            addIssue(idx, exports.CATALOG_COLLECTIONS.curriculumSubjects, 'INVALID_DOC_ID', 'Geçersiz ders veya seviye ID.', isPlainObj(item) ? item['id'] : undefined);
            return;
        }
        const title = cleanStr(item['title'] ?? item['name'], 120);
        const normalizedTitle = cleanStr(item['normalizedTitle'], 120) ?? (title ? title.toLowerCase() : null);
        if (!title || !normalizedTitle) {
            addIssue(idx, exports.CATALOG_COLLECTIONS.curriculumSubjects, 'MISSING_SUBJECT_FIELDS', 'Ders başlığı eksik.', item['id']);
            return;
        }
        const orderIndex = intRange(item['orderIndex'] ?? item['sortOrder'], 1, 500, idx + 1);
        const questionCount = intRange(item['questionCount'], 0, 500, 0);
        const applicableTrackIds = strArr(item['applicableTrackIds'], 16, 32);
        const electiveGroup = asElective(item['electiveGroup']);
        const isActive = item['isActive'] !== false;
        const levelId = item['levelId'];
        const hashPayload = {
            id: item['id'], levelId, title, normalizedTitle, orderIndex,
            questionCount, applicableTrackIds, electiveGroup, isActive, isDeleted: false,
        };
        const extraLevelIds = strArr(item['levelIds'], 16, 64);
        const levelIds = Array.from(new Set([levelId, ...extraLevelIds]));
        const taskTypes = strArr(item['taskTypeIds'], 16, 48);
        subjects.push(sealServer({
            ...hashPayload,
            name: cleanStr(item['name'], 120) ?? title,
            sortOrder: orderIndex,
            color: optStr(item['color'], 64) ?? 'var(--accent-primary)',
            levelIds,
            taskTypeIds: taskTypes.length > 0 ? taskTypes : [...DEFAULT_TASK_TYPES],
            branchCodesByLevel: { [levelId]: applicableTrackIds.length > 0 ? applicableTrackIds : ['COMMON'] },
            curriculumVersion: resolveCurriculumVersion(`${levelId} ${title}`, item['curriculumVersion']),
        }, hashPayload));
    });
    (payload.topics ?? []).forEach((item, idx) => {
        if (!isPlainObj(item) || !(0, exports.isValidCatalogDocId)(item['id']) || !(0, exports.isValidCatalogDocId)(item['levelId']) || !(0, exports.isValidCatalogDocId)(item['subjectId'])) {
            addIssue(idx, exports.CATALOG_COLLECTIONS.curriculumTopics, 'INVALID_DOC_ID', 'Geçersiz konu/seviye/ders ID.', isPlainObj(item) ? item['id'] : undefined);
            return;
        }
        const title = cleanStr(item['title'] ?? item['name'], 180);
        const normalizedTitle = cleanStr(item['normalizedTitle'], 180) ?? (title ? title.toLowerCase() : null);
        if (!title || !normalizedTitle) {
            addIssue(idx, exports.CATALOG_COLLECTIONS.curriculumTopics, 'MISSING_TOPIC_FIELDS', 'Konu başlığı eksik.', item['id']);
            return;
        }
        const subtopicDetails = [];
        for (const s of (Array.isArray(item['subtopics']) ? item['subtopics'] : []).slice(0, 120)) {
            if (typeof s === 'string') {
                const st = cleanStr(s, 180);
                if (st)
                    subtopicDetails.push({ id: `subtop_${subtopicDetails.length + 1}`, title: st, orderIndex: subtopicDetails.length + 1, estimatedMinutes: null, difficulty: null, isActive: true });
            }
            else if (isPlainObj(s) && (0, exports.isValidCatalogDocId)(s['id'])) {
                const st = cleanStr(s['title'], 180);
                if (st)
                    subtopicDetails.push({ id: s['id'], title: st, orderIndex: intRange(s['orderIndex'], 1, 500, subtopicDetails.length + 1), estimatedMinutes: optInt(s['estimatedMinutes'], 1, 1200), difficulty: asDiff(s['difficulty']), isActive: s['isActive'] !== false });
            }
        }
        const orderIndex = intRange(item['orderIndex'] ?? item['sortOrder'], 1, 2000, idx + 1);
        const applicableTrackIds = strArr(item['applicableTrackIds'], 16, 32);
        const electiveGroup = asElective(item['electiveGroup']);
        const estimatedMinutes = optInt(item['estimatedMinutes'], 1, 5000);
        const isActive = item['isActive'] !== false;
        const hashPayload = {
            id: item['id'], levelId: item['levelId'], subjectId: item['subjectId'], title, normalizedTitle,
            orderIndex, applicableTrackIds, electiveGroup, estimatedMinutes,
            subtopics: subtopicDetails, isActive, isDeleted: false,
        };
        const rawDist = isPlainObj(item['yearlyQuestionDistribution']) ? item['yearlyQuestionDistribution'] : {};
        const yearlyQuestionDistribution = {};
        for (const [yr, cnt] of Object.entries(rawDist)) {
            if (/^\d{4}$/.test(yr) && typeof cnt === 'number' && Number.isFinite(cnt) && cnt >= 0) {
                yearlyQuestionDistribution[yr] = Math.min(200, Math.trunc(cnt));
            }
        }
        topics.push(sealServer({
            ...hashPayload,
            name: cleanStr(item['name'], 180) ?? title,
            sortOrder: orderIndex,
            subtopics: subtopicDetails.map((s) => s.title),
            subtopicDetails,
            outcomes: strArr(item['outcomes'], 30, 240),
            yearlyQuestionDistribution,
            importanceWeight: intRange(item['importanceWeight'], 1, 5, 3),
            curriculumVersion: resolveCurriculumVersion(`${item['levelId']} ${title}`, item['curriculumVersion']),
        }, hashPayload));
    });
    return { levels, subjects, topics, issues };
}
function sanitizeYoutubeBatch(rawItems) {
    const items = [];
    const issues = [];
    rawItems.forEach((item, idx) => {
        if (!isPlainObj(item) || !(0, exports.isValidCatalogDocId)(item['id'])) {
            issues.push({ index: idx, collectionName: exports.CATALOG_COLLECTIONS.curatedResources, code: 'INVALID_DOC_ID', message: 'Geçersiz kaynak ID.' });
            return;
        }
        const rt = item['resourceType'] === 'youtube_channel' || item['resourceType'] === 'youtube_playlist' ? item['resourceType'] : null;
        const title = cleanStr(item['title'], 200);
        const channelName = cleanStr(item['channelName'], 160);
        if (!rt || !title || !channelName) {
            issues.push({ index: idx, collectionName: exports.CATALOG_COLLECTIONS.curatedResources, code: 'MISSING_YOUTUBE_FIELDS', message: 'YouTube tür/başlık/kanal bilgisi eksik.', recordId: item['id'] });
            return;
        }
        if (!isSafeHttpUrlServer(item['url'])) {
            issues.push({ index: idx, collectionName: exports.CATALOG_COLLECTIONS.curatedResources, code: 'UNSAFE_URL', message: 'Yalnızca güvenli http/https URL kabul edilir.', recordId: item['id'] });
            return;
        }
        const cleanUrl = new URL(item['url'].trim()).toString();
        const levelIds = strArr(item['levelIds'], 16, 64);
        const subjectId = optStr(item['subjectId'], 80);
        const rawVideos = Array.isArray(item['videos']) ? item['videos'].slice(0, 300) : [];
        const videos = [];
        rawVideos.forEach((v, vIdx) => {
            if (!isPlainObj(v))
                return;
            const vTitle = cleanStr(v['title'], 200);
            if (!vTitle)
                return;
            const vId = cleanStr(v['id'], 80) ?? `vid_${vIdx + 1}`;
            const rawVUrl = v['videoUrl'] ?? v['url'];
            const vUrl = isSafeHttpUrlServer(rawVUrl) ? new URL(rawVUrl.trim()).toString() : cleanUrl;
            const durMin = optInt(v['durationMinutes'], 0, 10000);
            const durSec = optInt(v['durationSeconds'], 0, 600000) ?? (durMin !== null ? durMin * 60 : 0);
            videos.push({
                id: vId,
                title: vTitle,
                videoUrl: vUrl,
                topicId: optStr(v['topicId'], 120),
                durationSeconds: durSec,
                sortOrder: intRange(v['sortOrder'] ?? v['order'], 1, 1000, vIdx + 1),
            });
        });
        const hashPayload = {
            id: item['id'], resourceType: rt, title, channelName, channelHandle: optStr(item['channelHandle'], 64), channelId: optStr(item['channelId'], 64),
            playlistId: optStr(item['playlistId'], 80), url: cleanUrl, subjectId, subjectTitle: optStr(item['subjectTitle'], 120),
            levelIds, levelCodes: strArr(item['levelCodes'], 16, 32), videoCount: optInt(item['videoCount'], 0, 50000) ?? (videos.length > 0 ? videos.length : null),
            totalDurationMinutes: optInt(item['totalDurationMinutes'], 0, 500000), tags: strArr(item['tags'], 30, 48), description: optStr(item['description'], 1000),
            searchTokens: strArr(item['searchTokens'], 40, 48), orderIndex: intRange(item['orderIndex'], 0, 100000, idx + 1), isActive: item['isActive'] !== false, isDeleted: false,
            ...(videos.length > 0 ? { videos } : {}),
        };
        const rec = {
            id: item['id'],
            publisherOrgId: null,
            isbn: null,
            resourceType: rt,
            title,
            levelId: levelIds[0] ?? null,
            subjectId,
            difficulty: null,
            coveredTopicIds: [],
            topicQuestionCounts: {},
            videos,
            digitalFileUrl: cleanUrl,
            coverImageUrl: null,
            verificationStatus: 'verified',
            isDefault: true,
            channelName,
            channelHandle: hashPayload.channelHandle,
            channelId: hashPayload.channelId,
            playlistId: hashPayload.playlistId,
            url: cleanUrl,
            subjectTitle: hashPayload.subjectTitle,
            levelIds,
            levelCodes: hashPayload.levelCodes,
            videoCount: hashPayload.videoCount,
            totalDurationMinutes: hashPayload.totalDurationMinutes,
            tags: hashPayload.tags,
            description: hashPayload.description,
            searchTokens: hashPayload.searchTokens,
            orderIndex: hashPayload.orderIndex,
            isActive: hashPayload.isActive,
            isDeleted: false,
        };
        items.push(sealServer(rec, hashPayload));
    });
    return { items, issues };
}
function sanitizeTercihBatch(rawItems) {
    const items = [];
    const issues = [];
    rawItems.forEach((item, idx) => {
        if (!isPlainObj(item) || !(0, exports.isValidCatalogDocId)(item['id'])) {
            issues.push({ index: idx, collectionName: exports.CATALOG_COLLECTIONS.guidanceDepartments, code: 'INVALID_DOC_ID', message: 'Geçersiz bölüm ID.' });
            return;
        }
        const universityName = cleanStr(item['universityName'], 180);
        const departmentName = cleanStr(item['departmentName'], 200);
        const city = cleanStr(item['city'], 80);
        if (!universityName || !departmentName || !city) {
            issues.push({ index: idx, collectionName: exports.CATALOG_COLLECTIONS.guidanceDepartments, code: 'MISSING_DEPARTMENT_FIELDS', message: 'Üniversite, bölüm veya şehir eksik.', recordId: item['id'] });
            return;
        }
        items.push(sealServer({
            id: item['id'], programCode: optStr(item['programCode'], 32), universityName, universityType: UNI_TYPES.has(item['universityType']) ? item['universityType'] : 'other',
            city, citySlug: cleanStr(item['citySlug'], 80) ?? 'belirtilmedi', facultyName: optStr(item['facultyName'], 180), departmentName,
            departmentSlug: cleanStr(item['departmentSlug'], 160) ?? 'bolum', scoreType: SCORE_TYPES.has(item['scoreType']) ? item['scoreType'] : 'OTHER',
            scholarshipType: optStr(item['scholarshipType'], 80), educationType: optStr(item['educationType'], 80), durationYears: optInt(item['durationYears'], 1, 10),
            year: optInt(item['year'], 2000, 2100), quota: optInt(item['quota'], 0, 10000), minScore: optScore(item['minScore']), minRank: optInt(item['minRank'], 1, 5000000),
            searchTokens: strArr(item['searchTokens'], 40, 48), isActive: item['isActive'] !== false, isDeleted: false,
        }));
    });
    return { items, issues };
}
function sanitizeRagBatch(rawChunks) {
    const items = [];
    const issues = [];
    rawChunks.forEach((item, idx) => {
        if (!isPlainObj(item) || !(0, exports.isValidCatalogDocId)(item['id'])) {
            issues.push({ index: idx, collectionName: exports.CATALOG_COLLECTIONS.ragKnowledgeChunks, code: 'INVALID_DOC_ID', message: 'Geçersiz RAG parça ID.' });
            return;
        }
        if (isBlockedMarketingRagChunk({ sourceKey: item['sourceKey'], category: item['category'], audienceRoles: item['audienceRoles'], isPublicMarketing: item['isPublicMarketing'] })) {
            issues.push({ index: idx, collectionName: exports.CATALOG_COLLECTIONS.ragKnowledgeChunks, code: 'BLOCKED_MARKETING_RAG_CHUNK', message: 'Halka açık pazarlama veya anonim içerik RAG havuzuna alınamaz.', recordId: item['id'] });
            return;
        }
        const sourceKey = cleanStr(item['sourceKey'], 120);
        const title = cleanStr(item['title'], 200);
        const category = cleanStr(item['category'], 80) ?? 'general';
        const rawContent = typeof item['content'] === 'string' ? item['content'].replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim() : '';
        if (!sourceKey || !title || !rawContent || rawContent.length > 2500) {
            issues.push({ index: idx, collectionName: exports.CATALOG_COLLECTIONS.ragKnowledgeChunks, code: 'INVALID_RAG_CONTENT', message: 'RAG kaynağı, başlığı veya içerik uzunluğu (1..2500) geçersiz.', recordId: item['id'] });
            return;
        }
        const roles = strArr(item['audienceRoles'], 20, 48);
        const audienceRoles = roles.length > 0 ? roles : ['all_authenticated'];
        const chunkIndex = intRange(item['chunkIndex'], 0, 5000, 0);
        items.push(sealServer({
            id: item['id'],
            sourceCollection: 'knowledge_base',
            sourceDocId: sourceKey,
            entityType: 'blueprint_doc',
            entityId: sourceKey,
            visibilityScope: 'system_shared',
            allowedRoles: resolveAllowedRagRoles(audienceRoles),
            allowedUserIds: [],
            orgId: null,
            studentId: null,
            subjectId: null,
            city: null,
            structuredSummary: `${title}\n${rawContent}`,
            tokenCount: Math.max(1, Math.ceil(rawContent.length / 4)),
            sourceKey, title, category, audienceRoles, chunkIndex, totalChunks: intRange(item['totalChunks'], 1, 5000, 1),
            content: rawContent, charLength: rawContent.length, searchTokens: strArr(item['searchTokens'], 36, 48), isActive: item['isActive'] !== false, isDeleted: false,
        }, { sourceKey, title, category, audienceRoles, chunkIndex, content: rawContent }));
    });
    return { items, issues };
}
function computeServerCollectionDiff(incoming, existingHashMap, invalidCount, labelSelector) {
    const deduped = new Map();
    for (const item of incoming)
        deduped.set(item.id, item);
    const createItems = [];
    const updateItems = [];
    const unchangedIds = [];
    for (const item of deduped.values()) {
        const prev = existingHashMap.get(item.id);
        if (prev === undefined)
            createItems.push(item);
        else if (prev === item.contentHash)
            unchangedIds.push(item.id);
        else
            updateItems.push(item);
    }
    const pickLabel = (item) => {
        if (labelSelector)
            return labelSelector(item);
        const r = item;
        return typeof r['title'] === 'string' ? r['title'] : typeof r['departmentName'] === 'string' ? r['departmentName'] : item.id;
    };
    return {
        summary: { toCreate: createItems.length, toUpdate: updateItems.length, unchanged: unchangedIds.length, invalid: Math.max(0, Math.trunc(invalidCount)), totalIncoming: deduped.size },
        createItems, updateItems, unchangedIds,
        sampleCreates: createItems.slice(0, exports.MAX_SAMPLE_DIFF_IDS).map((i) => ({ id: i.id, label: pickLabel(i).slice(0, 120) })),
        sampleUpdates: updateItems.slice(0, exports.MAX_SAMPLE_DIFF_IDS).map((i) => ({ id: i.id, label: pickLabel(i).slice(0, 120) })),
    };
}
function computePreviewDigest(domain, collectionDiffs) {
    const mutations = collectionDiffs
        .flatMap(({ collectionName, diff }) => [...diff.createItems, ...diff.updateItems].map((i) => ({ collectionName, id: i.id, contentHash: i.contentHash })))
        .sort((a, b) => (a.collectionName === b.collectionName ? a.id.localeCompare(b.id) : a.collectionName.localeCompare(b.collectionName)));
    return (0, exports.computeCanonicalSha256Server)({ domain, mutations }).slice(0, 32);
}
//# sourceMappingURL=catalog-import-sanitizer.js.map