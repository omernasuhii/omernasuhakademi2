"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildDailyProgramDocId = exports.PROGRAM_WINDOW_DAYS = exports.DAILY_PROGRAMS_COLLECTION = void 0;
exports.getWindowDayRefs = getWindowDayRefs;
exports.txReadWindow = txReadWindow;
exports.readWindow = readWindow;
exports.txWriteWindow = txWriteWindow;
exports.txReadDayTasks = txReadDayTasks;
exports.txWriteDayTasks = txWriteDayTasks;
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const weekly_program_server_helpers_js_1 = require("./weekly-program-server-helpers.js");
/** Şema kilidi: yalnızca `daily_programs` (`{studentId}_{YYYY-MM-DD}`) kullanılır. */
exports.DAILY_PROGRAMS_COLLECTION = 'daily_programs';
exports.PROGRAM_WINDOW_DAYS = 7;
const MAX_TASKS_PER_DAY = 100;
const MAX_PARTICIPANTS = 20;
const COACH_NOTE_ROLE = 'coach';
const buildDailyProgramDocId = (studentUid, dateIso) => `${studentUid.trim()}_${dateIso}`;
exports.buildDailyProgramDocId = buildDailyProgramDocId;
function getWindowDayRefs(studentUid, startIso) {
    const out = [];
    for (let i = 0; i < exports.PROGRAM_WINDOW_DAYS; i += 1) {
        const dateIso = (0, weekly_program_server_helpers_js_1.addDaysIsoServer)(startIso, i);
        out.push({ dateIso, slot: (i + 1), ref: firebase_admin_js_1.db.collection(exports.DAILY_PROGRAMS_COLLECTION).doc((0, exports.buildDailyProgramDocId)(studentUid, dateIso)) });
    }
    return out;
}
function parseTaskList(raw, slot, actorUid) {
    if (!Array.isArray(raw))
        return [];
    const out = [];
    for (let i = 0; i < raw.length; i += 1) {
        try {
            out.push({ ...(0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)(raw[i], actorUid, i), dayOfWeek: slot });
        }
        catch { /* bozuk eski satır atlanır */ }
    }
    return out;
}
const WEEKLY_GOAL_NOTE_ROLE = 'coach_weekly_goal';
function readNoteFromDay(data, field) {
    const notes = data?.providerNotes;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(notes))
        return null;
    // Önce haftalık hedef notu için ayrılmış anahtarı oku (1. gün koç notu ile çakışmayı önler)
    for (const [key, entry] of Object.entries(notes)) {
        if ((key.startsWith('weekly_goal_') || ((0, weekly_program_server_helpers_js_1.isPlainRecord)(entry) && entry.role === WEEKLY_GOAL_NOTE_ROLE)) && (0, weekly_program_server_helpers_js_1.isPlainRecord)(entry)) {
            const v = (0, weekly_program_server_helpers_js_1.cleanTextField)(entry[field], 600);
            if (v)
                return v;
        }
    }
    // Geriye dönük uyumluluk: eski kayıtlarda role === 'coach' altında saklanan notu yedek olarak oku
    for (const entry of Object.values(notes)) {
        if ((0, weekly_program_server_helpers_js_1.isPlainRecord)(entry) && entry.role === COACH_NOTE_ROLE) {
            const v = (0, weekly_program_server_helpers_js_1.cleanTextField)(entry[field], 600);
            if (v)
                return v;
        }
    }
    return null;
}
/** Transaction içinde 7 günlük pencereyi okur; ana + taslak blokları pencere-slotlarına çözer. */
async function txReadWindow(tx, studentUid, startIso, actorUid) {
    const refs = getWindowDayRefs(studentUid, startIso);
    const snaps = await Promise.all(refs.map((r) => tx.get(r.ref)));
    return buildWindowState(studentUid, startIso, actorUid, refs.map((r, i) => ({ ...r, exists: snaps[i].exists, data: snaps[i].exists ? snaps[i].data() : undefined })));
}
/** Transaction dışı salt-okunur pencere okuması (kopyalama kaynağı vb.). */
async function readWindow(studentUid, startIso, actorUid) {
    const refs = getWindowDayRefs(studentUid, startIso);
    const snaps = await Promise.all(refs.map((r) => r.ref.get()));
    return buildWindowState(studentUid, startIso, actorUid, refs.map((r, i) => ({ ...r, exists: snaps[i].exists, data: snaps[i].exists ? snaps[i].data() : undefined })));
}
function buildWindowState(studentUid, startIso, actorUid, days) {
    const mainBlocks = [];
    const draftBlocks = [];
    let hasDraft = false;
    let isPublished = false;
    for (const day of days) {
        mainBlocks.push(...parseTaskList(day.data?.tasks, day.slot, actorUid));
        if (day.data?.hasDraft === true) {
            hasDraft = true;
            draftBlocks.push(...parseTaskList(day.data?.draftTasks, day.slot, actorUid));
        }
        if (day.data?.isPublished === true)
            isPublished = true;
    }
    const sortedMain = (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(mainBlocks);
    const sortedDraft = (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(draftBlocks);
    return {
        studentUid, startIso, days, exists: days.some((d) => d.exists), hasDraft, isPublished,
        mainBlocks: sortedMain, draftBlocks: sortedDraft,
        goalNote: readNoteFromDay(days[0]?.data, 'note'), draftGoalNote: readNoteFromDay(days[0]?.data, 'draftNote'),
        mainContentHash: (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(startIso, sortedMain),
        draftContentHash: (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(startIso, sortedDraft),
    };
}
function toStoredTask(block, dateIso) {
    return (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({ ...block, dateIso });
}
/** Pencereyi 7 günlük dokümana böler; yalnızca şemadaki alanları yazar. */
function txWriteWindow(tx, state, p) {
    const providerIds = Array.from(new Set(p.participantProviderIds.filter((v) => v.length > 0))).slice(0, MAX_PARTICIPANTS);
    const orgIds = Array.from(new Set(p.participantOrgIds.filter((v) => v.length > 0))).slice(0, MAX_PARTICIPANTS);
    for (const day of state.days) {
        const dayBlocks = p.blocks.filter((b) => b.dayOfWeek === day.slot);
        if (dayBlocks.length > MAX_TASKS_PER_DAY)
            throw new Error('MAX_TASKS_PER_DAY_EXCEEDED');
        const isAnchor = day.slot === 1;
        if (!day.exists && dayBlocks.length === 0 && !isAnchor)
            continue;
        const stored = dayBlocks.map((b) => toStoredTask(b, day.dateIso));
        const existingProviders = Array.isArray(day.data?.participantProviderIds) ? day.data?.participantProviderIds : [];
        const existingOrgs = Array.isArray(day.data?.participantOrgIds) ? day.data?.participantOrgIds : [];
        const base = {
            id: day.ref.id, studentId: state.studentUid, programDate: day.dateIso,
            participantProviderIds: Array.from(new Set([...existingProviders, ...providerIds])).slice(0, MAX_PARTICIPANTS),
            participantOrgIds: Array.from(new Set([...existingOrgs, ...orgIds])).slice(0, MAX_PARTICIPANTS),
            updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        };
        if (!day.exists)
            Object.assign(base, { studentNote: null, tasks: [], draftTasks: [], hasDraft: false, isPublished: false, publishedAt: null, providerNotes: {} });
        if (p.target === 'main')
            base.tasks = stored;
        if (p.target === 'draft') {
            base.draftTasks = stored;
            base.hasDraft = true;
        }
        if (p.target === 'publish') {
            base.tasks = stored;
            base.draftTasks = [];
            base.hasDraft = false;
            base.isPublished = true;
            base.publishedAt = firebase_admin_js_1.FieldValue.serverTimestamp();
        }
        if (isAnchor && p.goalNote !== undefined) {
            const field = p.target === 'draft' ? 'draftNote' : 'note';
            const goalKey = `weekly_goal_${p.actorUid}`;
            base.providerNotes = { [goalKey]: { role: WEEKLY_GOAL_NOTE_ROLE, [field]: p.goalNote } };
        }
        tx.set(day.ref, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)(base), { merge: true });
    }
}
/** Tek bir günün ana görev listesini (aralıklı tekrar vb.) transaction içinde okur. */
async function txReadDayTasks(tx, studentUid, dateIso, actorUid) {
    const ref = firebase_admin_js_1.db.collection(exports.DAILY_PROGRAMS_COLLECTION).doc((0, exports.buildDailyProgramDocId)(studentUid, dateIso));
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() : undefined;
    return { ref, exists: snap.exists, data, blocks: parseTaskList(data?.tasks, 1, actorUid) };
}
function txWriteDayTasks(tx, day, studentUid, dateIso, blocks, providerIds, orgIds) {
    const base = {
        id: day.ref.id, studentId: studentUid, programDate: dateIso,
        participantProviderIds: Array.from(new Set(providerIds)).slice(0, MAX_PARTICIPANTS),
        participantOrgIds: Array.from(new Set(orgIds)).slice(0, MAX_PARTICIPANTS),
        tasks: blocks.map((b) => toStoredTask(b, dateIso)), updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
    };
    if (!day.exists)
        Object.assign(base, { studentNote: null, draftTasks: [], hasDraft: false, isPublished: true, publishedAt: firebase_admin_js_1.FieldValue.serverTimestamp(), providerNotes: {} });
    tx.set(day.ref, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)(base), { merge: true });
}
//# sourceMappingURL=daily-program-window-store.js.map