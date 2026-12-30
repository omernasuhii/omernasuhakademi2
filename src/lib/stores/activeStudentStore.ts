// FILE: src/lib/stores/activeStudentStore.ts
import { useSyncExternalStore } from 'react';
import { firestoreService } from '@/lib/services/firestore.service';
import { CONTEXT_TYPES, FAMILY_LINK_STATUSES, LINK_ACCESS_STATUSES, MEMBERSHIP_STATUSES, PROVIDER_ROLES, ROLE_IDS } from '@/lib/types/constants';
import type { FamilyLinkDoc, MembershipDoc, MembershipScope, StudentProviderLinkDoc, UserDoc, UserSnapshot } from '@/lib/types/domains/identity';
import {
  buildActiveStudentStorageKey, clearAllPersistedActiveStudents, filterSelectableStudents,
  readPersistedActiveStudent, reconcileSelectedStudent, resolveActiveStudentActorScope,
  writePersistedActiveStudent, type ActiveStudentActorScope, type SelectableStudentItem, type TutoringCreditSummary,
} from '@/lib/utils/active-student-context';
import { safeTimestampToMs } from '@/lib/utils/firestore-safe';
import { authStore } from './auth.store';
import { contextStore } from './context.store';

export interface ActiveStudentStoreState {
  actorUid: string | null;
  actorScope: ActiveStudentActorScope;
  actorOrgId: string | null;
  selectedStudent: SelectableStudentItem | null;
  selectableStudents: SelectableStudentItem[];
  isLoading: boolean;
  hasLoaded: boolean;
  error: string | null;
  searchQuery: string;
}

type ActiveStudentListener = (state: ActiveStudentStoreState) => void;

const INITIAL_STATE: ActiveStudentStoreState = {
  actorUid: null,
  actorScope: 'none',
  actorOrgId: null,
  selectedStudent: null,
  selectableStudents: [],
  isLoading: false,
  hasLoaded: false,
  error: null,
  searchQuery: '',
};

const ACTIVE_LINK_STATUS_SET = new Set<string>([
  LINK_ACCESS_STATUSES.ACTIVE,
  LINK_ACCESS_STATUSES.GRACE_PERIOD,
  LINK_ACCESS_STATUSES.FROZEN_LOCKED,
]);

let currentState: ActiveStudentStoreState = { ...INITIAL_STATE };
const listeners = new Set<ActiveStudentListener>();
let activeRequestSeq = 0;

function emit(): void {
  for (const listener of listeners) listener(currentState);
}

function setState(patch: Partial<ActiveStudentStoreState>): void {
  currentState = { ...currentState, ...patch };
  emit();
}

function getSafeStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function resolveSnapshotName(snap: UserSnapshot | null | undefined, fallbackId: string): string {
  if (!snap) return fallbackId;
  const full = typeof snap.fullName === 'string' ? snap.fullName.trim() : '';
  if (full) return full;
  const combined = [snap.firstName, snap.lastName]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .trim();
  return combined || (typeof snap.email === 'string' && snap.email.trim()) || fallbackId;
}

function sortStudentsTr(items: SelectableStudentItem[]): SelectableStudentItem[] {
  return [...items].sort((a, b) => a.displayName.localeCompare(b.displayName, 'tr-TR'));
}

function readOptionalCreditSummary(link: StudentProviderLinkDoc): TutoringCreditSummary | null {
  const raw = link as unknown as Record<string, unknown>;
  const isUnlimited = raw.isUnlimited === true;
  const remainingCredits = typeof raw.remainingCredits === 'number' && Number.isFinite(raw.remainingCredits) ? raw.remainingCredits : null;
  const totalCredits = typeof raw.totalCredits === 'number' && Number.isFinite(raw.totalCredits) ? raw.totalCredits : null;
  return !isUnlimited && remainingCredits === null && totalCredits === null ? null : { remainingCredits, totalCredits, isUnlimited };
}

function mapProviderLinkBase(
  link: StudentProviderLinkDoc,
  relationKind: SelectableStudentItem['relationKind'],
  membershipMode: SelectableStudentItem['membershipMode']
): SelectableStudentItem {
  const orgId = link.orgId ?? link.providerSnapshot?.orgId ?? null;
  const isOrgContext = link.contextType === CONTEXT_TYPES.ORGANIZATION && Boolean(orgId);
  return {
    studentUid: link.studentId,
    displayName: resolveSnapshotName(link.studentSnapshot, link.studentId),
    avatarUrl: link.studentSnapshot?.avatarUrl ?? null,
    email: link.studentSnapshot?.email ?? null,
    gradeLabel: link.studentSnapshot?.gradeId ?? null,
    trackLabel: null,
    relationKind,
    linkId: link.id,
    orgId,
    orgName: link.providerSnapshot?.orgName ?? null,
    activeCoachOrgId: isOrgContext ? orgId : null,
    membershipMode,
    accessStatus: link.accessStatus,
    creditSummary: link.providerRole === PROVIDER_ROLES.PRIVATE_TUTOR ? readOptionalCreditSummary(link) : null,
    lastActivityAtMs: safeTimestampToMs(link.updatedAt ?? link.startedAt, 0) || null,
  };
}

async function fetchCoachStudents(actorUid: string): Promise<SelectableStudentItem[]> {
  const res = await firestoreService.getPaginated('student_provider_links', {
    limit: 50,
    where: [{ field: 'providerId', op: '==', value: actorUid }, { field: 'providerRole', op: '==', value: PROVIDER_ROLES.COACH }],
    orderBy: [{ field: 'updatedAt', direction: 'desc' }],
    silentOnPermissionDenied: true,
  });
  const activeLinks = res.items.filter((link) => ACTIVE_LINK_STATUS_SET.has(link.accessStatus));
  const orgLinks = activeLinks.filter((l) => l.contextType === CONTEXT_TYPES.ORGANIZATION && Boolean(l.orgId)).slice(0, 50);
  const membershipScopeMap = new Map<string, MembershipScope>();
  if (orgLinks.length > 0) {
    const docs = await Promise.all(orgLinks.map((l) => firestoreService.getById('memberships', `${l.orgId}_${l.studentId}`, { silentOnPermissionDenied: true }).catch(() => null)));
    for (const m of docs) if (m?.membershipScope) membershipScopeMap.set(`${m.orgId}_${m.userId}`, m.membershipScope);
  }
  return sortStudentsTr(
    activeLinks.map((link) => {
      if (link.contextType !== CONTEXT_TYPES.ORGANIZATION || !link.orgId) return mapProviderLinkBase(link, 'independent_coaching', null);
      return membershipScopeMap.get(`${link.orgId}_${link.studentId}`) === 'coaching_only'
        ? mapProviderLinkBase(link, 'external_coaching', 'coaching_only')
        : mapProviderLinkBase(link, 'institutional_coaching', 'full_course');
    })
  );
}

async function fetchPrivateTutorStudents(actorUid: string): Promise<SelectableStudentItem[]> {
  const res = await firestoreService.getPaginated('student_provider_links', {
    limit: 50,
    where: [{ field: 'providerId', op: '==', value: actorUid }, { field: 'providerRole', op: '==', value: PROVIDER_ROLES.PRIVATE_TUTOR }],
    orderBy: [{ field: 'updatedAt', direction: 'desc' }],
    silentOnPermissionDenied: true,
  });
  return sortStudentsTr(res.items.filter((l) => ACTIVE_LINK_STATUS_SET.has(l.accessStatus)).map((l) => mapProviderLinkBase(l, 'private_tutoring', null)));
}

async function fetchParentStudents(actorUid: string): Promise<SelectableStudentItem[]> {
  const res = await firestoreService.getPaginated('family_links', {
    limit: 25,
    where: [{ field: 'parentUserId', op: '==', value: actorUid }, { field: 'status', op: '==', value: FAMILY_LINK_STATUSES.ACTIVE }],
    silentOnPermissionDenied: true,
  });
  return sortStudentsTr(
    res.items
      .filter((link: FamilyLinkDoc) => link.kvkkConsent?.accepted !== false)
      .map((link): SelectableStudentItem => ({
        studentUid: link.studentUserId, displayName: resolveSnapshotName(link.studentSnapshot, link.studentUserId),
        avatarUrl: link.studentSnapshot?.avatarUrl ?? null, email: link.studentSnapshot?.email ?? null,
        gradeLabel: link.studentSnapshot?.gradeId ?? null, trackLabel: null, relationKind: 'family_child',
        linkId: link.id, orgId: link.orgId ?? null, orgName: null, activeCoachOrgId: link.orgId ?? null,
        membershipMode: null, accessStatus: link.status, creditSummary: null,
        lastActivityAtMs: safeTimestampToMs(link.updatedAt ?? link.createdAt, 0) || null,
      }))
  );
}

async function fetchInstitutionStudents(actorOrgId: string | null): Promise<SelectableStudentItem[]> {
  if (!actorOrgId) return [];
  const res = await firestoreService.getPaginated('memberships', {
    limit: 50,
    where: [{ field: 'orgId', op: '==', value: actorOrgId }, { field: 'roleId', op: '==', value: ROLE_IDS.STUDENT }],
    silentOnPermissionDenied: true,
  });
  return sortStudentsTr(
    res.items
      .filter((m: MembershipDoc) => m.status === MEMBERSHIP_STATUSES.ACTIVE)
      .map((m): SelectableStudentItem => ({
        studentUid: m.userId, displayName: resolveSnapshotName(m.userSnapshot, m.userId),
        avatarUrl: m.userSnapshot?.avatarUrl ?? null, email: m.userSnapshot?.email ?? null,
        gradeLabel: m.userSnapshot?.gradeId ?? null, trackLabel: null, relationKind: 'org_student',
        linkId: m.id, orgId: m.orgId, orgName: m.orgSnapshot?.name ?? null, activeCoachOrgId: m.orgId,
        membershipMode: m.membershipScope === 'coaching_only' ? 'coaching_only' : 'full_course',
        accessStatus: m.status, creditSummary: null, lastActivityAtMs: safeTimestampToMs(m.updatedAt ?? m.joinedAt, 0) || null,
      }))
  );
}

function mapAdminUserToSelectable(user: UserDoc): SelectableStudentItem {
  const fullName = [user.firstName, user.lastName].filter((v) => v?.trim()).join(' ').trim();
  return {
    studentUid: user.uid, displayName: fullName || user.username || user.email || user.uid,
    avatarUrl: user.avatarUrl ?? null, email: user.email ?? null,
    gradeLabel: user.studentProfile?.gradeId ?? null, trackLabel: user.studentProfile?.trackId ?? null,
    relationKind: 'admin_lookup', linkId: null, orgId: user.defaultOrgId ?? null, orgName: null,
    activeCoachOrgId: user.activeCoachOrgId ?? null, membershipMode: null, accessStatus: user.status ?? null,
    creditSummary: null, lastActivityAtMs: safeTimestampToMs(user.lastSeenAt ?? user.updatedAt, 0) || null,
  };
}

export async function loadSelectableStudents(forceRefresh = false): Promise<SelectableStudentItem[]> {
  const authState = authStore.getState();
  const ctxState = contextStore.getState();
  const actorUid = authState.firebaseUser?.uid ?? null;
  const actorOrgId = ctxState.activeOrgId ?? null;
  const scope = resolveActiveStudentActorScope(ctxState.activeRoleId, authState.claims.isSuperAdmin);

  if (!actorUid || scope === 'none') {
    activeRequestSeq += 1;
    setState({ actorUid, actorScope: scope, actorOrgId, selectedStudent: null, selectableStudents: [], isLoading: false, hasLoaded: true, error: null });
    return [];
  }

  const sameActor = currentState.actorUid === actorUid && currentState.actorScope === scope && currentState.actorOrgId === actorOrgId;
  if (!forceRefresh && sameActor && currentState.hasLoaded && !currentState.isLoading) return currentState.selectableStudents;

  const storage = getSafeStorage();
  const storageKey = buildActiveStudentStorageKey(actorUid, scope, actorOrgId);
  const persisted = readPersistedActiveStudent(storage, storageKey);
  const reqSeq = ++activeRequestSeq;

  setState({ actorUid, actorScope: scope, actorOrgId, selectedStudent: sameActor ? currentState.selectedStudent : persisted, isLoading: true, error: null });

  if (scope === 'admin') {
    try {
      let list = await fetchCoachStudents(actorUid);
      if (list.length === 0) {
        const res = await firestoreService.getPaginated('users', {
          limit: 50,
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          silentOnPermissionDenied: true,
        });
        list = sortStudentsTr(
          res.items
            .filter((u) => u.activeRoleContext?.roleId === ROLE_IDS.STUDENT || u.activeRoleContext?.panelKey === 'student' || u.studentProfile !== null)
            .map(mapAdminUserToSelectable)
        ).slice(0, 25);
      }
      if (reqSeq !== activeRequestSeq) return currentState.selectableStudents;
      const candidate = sameActor && currentState.selectedStudent ? currentState.selectedStudent : persisted;
      const reconciled = reconcileSelectedStudent(list, candidate, scope);
      writePersistedActiveStudent(storage, storageKey, reconciled);
      setState({ selectableStudents: list, selectedStudent: reconciled, isLoading: false, hasLoaded: true, error: null });
      return list;
    } catch {
      if (reqSeq !== activeRequestSeq) return currentState.selectableStudents;
      const reconciled = reconcileSelectedStudent([], persisted, scope);
      writePersistedActiveStudent(storage, storageKey, reconciled);
      setState({ selectableStudents: [], selectedStudent: reconciled, isLoading: false, hasLoaded: true, error: null });
      return [];
    }
  }

  try {
    let list: SelectableStudentItem[] = [];
    if (scope === 'coach') list = await fetchCoachStudents(actorUid);
    else if (scope === 'private_tutor') list = await fetchPrivateTutorStudents(actorUid);
    else if (scope === 'parent') list = await fetchParentStudents(actorUid);
    else if (scope === 'institution') list = await fetchInstitutionStudents(actorOrgId);

    if (reqSeq !== activeRequestSeq) return currentState.selectableStudents;
    const candidate = sameActor && currentState.selectedStudent ? currentState.selectedStudent : persisted;
    const reconciled = reconcileSelectedStudent(list, candidate, scope);
    writePersistedActiveStudent(storage, storageKey, reconciled);
    setState({ selectableStudents: list, selectedStudent: reconciled, isLoading: false, hasLoaded: true, error: null });
    return list;
  } catch (err) {
    if (reqSeq !== activeRequestSeq) return currentState.selectableStudents;
    setState({ isLoading: false, hasLoaded: true, error: err instanceof Error ? err.message : 'Öğrenci listesi yüklenemedi.' });
    return currentState.selectableStudents;
  }
}

export async function searchAdminStudents(queryText: string): Promise<SelectableStudentItem[]> {
  const clean = queryText.trim();
  const authState = authStore.getState();
  const scope = resolveActiveStudentActorScope(contextStore.getState().activeRoleId, authState.claims.isSuperAdmin);
  if (scope !== 'admin' || !authState.firebaseUser) return [];
  if (clean.length < 2) {
    setState({ searchQuery: queryText, selectableStudents: [], error: null });
    return [];
  }

  const reqSeq = ++activeRequestSeq;
  setState({ searchQuery: queryText, isLoading: true, error: null });
  try {
    const res = await firestoreService.getPaginated('users', {
      limit: 50,
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      silentOnPermissionDenied: true,
    });
    if (reqSeq !== activeRequestSeq) return currentState.selectableStudents;
    const studentUsers = res.items
      .filter((u) => u.activeRoleContext?.roleId === ROLE_IDS.STUDENT || u.activeRoleContext?.panelKey === 'student' || u.studentProfile !== null)
      .map(mapAdminUserToSelectable);
    const filtered = sortStudentsTr(filterSelectableStudents(studentUsers, clean)).slice(0, 25);
    setState({ selectableStudents: filtered, isLoading: false, hasLoaded: true, error: null });
    return filtered;
  } catch (err) {
    if (reqSeq !== activeRequestSeq) return currentState.selectableStudents;
    setState({ isLoading: false, error: err instanceof Error ? err.message : 'Öğrenci araması başarısız oldu.' });
    return [];
  }
}

export function selectActiveStudent(student: SelectableStudentItem | null): void {
  if (currentState.actorUid && currentState.actorScope !== 'none') {
    const key = buildActiveStudentStorageKey(currentState.actorUid, currentState.actorScope, currentState.actorOrgId);
    writePersistedActiveStudent(getSafeStorage(), key, student);
  }
  setState({ selectedStudent: student });
}

export function clearActiveStudent(): void {
  selectActiveStudent(null);
}

export function setActiveStudentSearchQuery(searchQuery: string): void {
  setState({ searchQuery });
}

export function resetActiveStudentStore(clearPersistedStorage = false): void {
  activeRequestSeq += 1;
  if (clearPersistedStorage) clearAllPersistedActiveStudents(getSafeStorage());
  currentState = { ...INITIAL_STATE };
  emit();
}

let syncUidRequestSeq = 0;

export async function syncActiveStudentByUid(studentUid: string): Promise<SelectableStudentItem | null> {
  const cleanUid = studentUid.trim();
  if (!cleanUid) return null;

  if (currentState.selectedStudent?.studentUid === cleanUid) {
    return currentState.selectedStudent;
  }

  const fromLoaded = currentState.selectableStudents.find((item) => item.studentUid === cleanUid);
  if (fromLoaded) {
    selectActiveStudent(fromLoaded);
    return fromLoaded;
  }

  const reqSeq = ++syncUidRequestSeq;
  try {
    const userDoc = await firestoreService.getById('users', cleanUid, { silentOnPermissionDenied: true });
    if (reqSeq !== syncUidRequestSeq) return currentState.selectedStudent;
    if (currentState.selectedStudent?.studentUid === cleanUid) {
      return currentState.selectedStudent;
    }
    const mapped: SelectableStudentItem = userDoc
      ? mapAdminUserToSelectable(userDoc)
      : {
          studentUid: cleanUid,
          displayName: cleanUid,
          avatarUrl: null,
          email: null,
          gradeLabel: null,
          trackLabel: null,
          relationKind: 'independent_coaching',
          linkId: null,
          orgId: null,
          orgName: null,
          activeCoachOrgId: null,
          membershipMode: null,
          accessStatus: null,
          creditSummary: null,
          lastActivityAtMs: null,
        };
    selectActiveStudent(mapped);
    return mapped;
  } catch {
    return currentState.selectedStudent;
  }
}

export const activeStudentStore = {
  getState: (): ActiveStudentStoreState => currentState,
  subscribe(listener: ActiveStudentListener): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  loadSelectableStudents,
  searchAdminStudents,
  selectActiveStudent,
  syncActiveStudentByUid,
  clearActiveStudent,
  setSearchQuery: setActiveStudentSearchQuery,
  reset: resetActiveStudentStore,
};

export function useActiveStudentStore() {
  const state = useSyncExternalStore(activeStudentStore.subscribe, activeStudentStore.getState, activeStudentStore.getState);
  return {
    ...state,
    loadSelectableStudents,
    searchAdminStudents,
    selectActiveStudent,
    syncActiveStudentByUid,
    clearActiveStudent,
    setSearchQuery: setActiveStudentSearchQuery,
    reset: resetActiveStudentStore,
  };
}
