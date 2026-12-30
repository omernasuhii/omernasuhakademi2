// FILE: src/lib/utils/active-student-context.ts
import type { PanelSidebarStudentContext } from '@/components/layout/PanelSidebar';
import { DEFAULT_GRADE_LEVELS, DEFAULT_TRACKS } from './taxonomy-resolver';

export const ACTIVE_STUDENT_STORAGE_PREFIX = 'focuson_active_student_' as const;

export type ActiveStudentActorScope =
  | 'coach'
  | 'private_tutor'
  | 'parent'
  | 'institution'
  | 'admin'
  | 'none';

export type StudentRelationKind =
  | 'independent_coaching'
  | 'institutional_coaching'
  | 'external_coaching'
  | 'private_tutoring'
  | 'family_child'
  | 'org_student'
  | 'admin_lookup';

export interface TutoringCreditSummary {
  remainingCredits: number | null;
  totalCredits: number | null;
  isUnlimited: boolean;
}

export interface SelectableStudentItem {
  studentUid: string;
  displayName: string;
  avatarUrl: string | null;
  email: string | null;
  gradeLabel: string | null;
  trackLabel: string | null;
  relationKind: StudentRelationKind;
  linkId: string | null;
  orgId: string | null;
  orgName: string | null;
  activeCoachOrgId: string | null;
  membershipMode: 'full_course' | 'coaching_only' | null;
  accessStatus: string | null;
  creditSummary: TutoringCreditSummary | null;
  lastActivityAtMs: number | null;
}

export interface StudentBadgeLabels {
  label: string;
  tone: 'accent' | 'success' | 'warning' | 'danger' | 'neutral';
}

const ADMIN_SCOPE_ROLES = new Set([
  'super_admin',
  'hq_admin',
  'curriculum_editor',
  'crm_operations',
  'finance_specialist',
  'support_moderator',
]);

const INSTITUTION_SCOPE_ROLES = new Set([
  'institution_admin',
  'exam_coordinator',
  'turnstile_desk',
]);

export function resolveActiveStudentActorScope(
  roleId?: string | null,
  isSuperAdmin = false
): ActiveStudentActorScope {
  if (isSuperAdmin) return 'admin';
  const normalized = typeof roleId === 'string' ? roleId.trim() : '';
  if (!normalized) return 'none';
  if (ADMIN_SCOPE_ROLES.has(normalized)) return 'admin';
  if (normalized === 'coach') return 'coach';
  if (normalized === 'private_tutor') return 'private_tutor';
  if (normalized === 'parent') return 'parent';
  if (INSTITUTION_SCOPE_ROLES.has(normalized)) return 'institution';
  return 'none';
}

const GRADE_LABEL_LOOKUP: ReadonlyMap<string, string> = new Map(
  DEFAULT_GRADE_LEVELS.flatMap((grade) => [
    [grade.id.toLocaleLowerCase('tr-TR'), grade.label],
    [grade.code.toLocaleLowerCase('tr-TR'), grade.label],
  ])
);

const TRACK_LABEL_LOOKUP: ReadonlyMap<string, string> = new Map(
  DEFAULT_TRACKS.flatMap((track) => [
    [track.id.toLocaleLowerCase('tr-TR'), track.label],
    [track.code.toLocaleLowerCase('tr-TR'), track.label],
  ])
);

export function formatStudentGradeLabel(rawGrade: string | null | undefined): string | null {
  if (typeof rawGrade !== 'string') return null;
  const trimmed = rawGrade.trim();
  if (!trimmed) return null;

  const normalized = trimmed.toLocaleLowerCase('tr-TR');
  const mapped = GRADE_LABEL_LOOKUP.get(normalized);
  if (mapped) return mapped;

  const gradePrefixMatch = /^grade[_-]?(\d{1,2})$/i.exec(trimmed);
  if (gradePrefixMatch?.[1]) {
    return `${gradePrefixMatch[1]}. Sınıf`;
  }

  const numericOnlyMatch = /^(\d{1,2})$/.exec(trimmed);
  if (numericOnlyMatch?.[1]) {
    return `${numericOnlyMatch[1]}. Sınıf`;
  }

  return trimmed;
}

export function formatStudentTrackLabel(rawTrack: string | null | undefined): string | null {
  if (typeof rawTrack !== 'string') return null;
  const trimmed = rawTrack.trim();
  if (!trimmed) return null;

  const normalized = trimmed.toLocaleLowerCase('tr-TR');
  const mapped = TRACK_LABEL_LOOKUP.get(normalized);
  if (mapped) return mapped;

  return trimmed;
}

export function buildStudentSubtitle(
  student: Pick<SelectableStudentItem, 'gradeLabel' | 'trackLabel' | 'orgName'>
): string | null {
  const formattedGrade = formatStudentGradeLabel(student.gradeLabel);
  const formattedTrack = formatStudentTrackLabel(student.trackLabel);
  const parts = [formattedGrade, formattedTrack].filter(
    (part): part is string => typeof part === 'string' && part.length > 0
  );
  if (parts.length > 0) return parts.join(' • ');
  const orgName = typeof student.orgName === 'string' ? student.orgName.trim() : '';
  return orgName.length > 0 ? orgName : null;
}

export function formatTutoringCreditBadge(
  credit: TutoringCreditSummary | null | undefined,
  orgName?: string | null
): StudentBadgeLabels {
  const cleanOrg = typeof orgName === 'string' && orgName.trim().length > 0 ? orgName.trim() : null;
  if (!credit) {
    return { label: cleanOrg ? `${cleanOrg} • Özel Ders` : 'Özel Ders', tone: 'accent' };
  }
  if (credit.isUnlimited) {
    return { label: cleanOrg ? `${cleanOrg} • Sınırsız` : 'Sınırsız', tone: 'success' };
  }
  if (credit.remainingCredits !== null && credit.remainingCredits <= 0) {
    return { label: 'Kredi Bitti', tone: 'danger' };
  }
  if (credit.remainingCredits !== null && credit.totalCredits !== null) {
    return {
      label: `${credit.remainingCredits}/${credit.totalCredits} Ders`,
      tone: credit.remainingCredits <= 2 ? 'warning' : 'success',
    };
  }
  if (credit.remainingCredits !== null) {
    return {
      label: `${credit.remainingCredits} Ders`,
      tone: credit.remainingCredits <= 2 ? 'warning' : 'success',
    };
  }
  return { label: cleanOrg ? `${cleanOrg} • Özel Ders` : 'Özel Ders', tone: 'neutral' };
}

export function formatStudentRelationBadge(student: SelectableStudentItem): StudentBadgeLabels {
  const orgName =
    typeof student.orgName === 'string' && student.orgName.trim().length > 0
      ? student.orgName.trim()
      : null;

  switch (student.relationKind) {
    case 'independent_coaching':
      return { label: 'Bağımsız Koçluk', tone: 'accent' };
    case 'institutional_coaching':
      return { label: orgName ? `${orgName} • Kurum` : 'Kurum Öğrencisi', tone: 'success' };
    case 'external_coaching':
      return { label: orgName ? `${orgName} • Dış Koçluk` : 'Dış Koçluk', tone: 'warning' };
    case 'private_tutoring':
      return formatTutoringCreditBadge(student.creditSummary, orgName);
    case 'family_child':
      return { label: orgName ? `${orgName} • Veli Takibi` : 'Veli Takibi', tone: 'accent' };
    case 'org_student':
      return { label: orgName ? `${orgName} • Kurum` : 'Kurum Öğrencisi', tone: 'neutral' };
    case 'admin_lookup':
      return { label: orgName ? `${orgName} • Platform` : 'Platform Öğrencisi', tone: 'neutral' };
  }
}

export function toSidebarStudentContext(
  student: SelectableStudentItem | null | undefined
): PanelSidebarStudentContext | null {
  if (!student) return null;
  return {
    studentUid: student.studentUid,
    displayName: student.displayName,
    subtitle: buildStudentSubtitle(student),
    relationBadge: formatStudentRelationBadge(student).label,
  };
}

export function filterSelectableStudents(
  students: readonly SelectableStudentItem[],
  queryText: string
): SelectableStudentItem[] {
  const needle = queryText.trim().toLocaleLowerCase('tr-TR');
  if (!needle) return [...students];

  return students.filter((student) => {
    const haystack = [
      student.displayName,
      student.email,
      student.orgName,
      student.gradeLabel,
      formatStudentGradeLabel(student.gradeLabel),
      student.trackLabel,
      formatStudentTrackLabel(student.trackLabel),
    ]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .join(' ')
      .toLocaleLowerCase('tr-TR');
    return haystack.includes(needle);
  });
}

export function buildActiveStudentStorageKey(
  actorUid: string,
  scope: ActiveStudentActorScope,
  actorOrgId?: string | null
): string {
  const cleanUid = actorUid.trim() || 'anon';
  const cleanOrg =
    typeof actorOrgId === 'string' && actorOrgId.trim().length > 0 ? actorOrgId.trim() : 'global';
  return `${ACTIVE_STUDENT_STORAGE_PREFIX}${cleanUid}_${scope}_${cleanOrg}`;
}

export function readPersistedActiveStudent(
  storage: Storage | null | undefined,
  key: string
): SelectableStudentItem | null {
  if (!storage || !key) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const candidate = parsed as Partial<SelectableStudentItem>;
    if (
      typeof candidate.studentUid !== 'string' ||
      !candidate.studentUid.trim() ||
      typeof candidate.displayName !== 'string' ||
      !candidate.displayName.trim()
    ) {
      return null;
    }
    return candidate as SelectableStudentItem;
  } catch {
    return null;
  }
}

export function writePersistedActiveStudent(
  storage: Storage | null | undefined,
  key: string,
  student: SelectableStudentItem | null
): void {
  if (!storage || !key) return;
  try {
    if (!student) {
      storage.removeItem(key);
      return;
    }
    storage.setItem(key, JSON.stringify(student));
  } catch {
    // Storage quota/privacy mode errors must never break selection state.
  }
}

export function clearAllPersistedActiveStudents(storage: Storage | null | undefined): void {
  if (!storage) return;
  try {
    for (let idx = storage.length - 1; idx >= 0; idx -= 1) {
      const storageKey = storage.key(idx);
      if (storageKey && storageKey.startsWith(ACTIVE_STUDENT_STORAGE_PREFIX)) {
        storage.removeItem(storageKey);
      }
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
}

export function reconcileSelectedStudent(
  freshList: readonly SelectableStudentItem[],
  persistedSelected: SelectableStudentItem | null,
  scope: ActiveStudentActorScope
): SelectableStudentItem | null {
  if (scope === 'admin') return persistedSelected;
  if (persistedSelected) {
    return freshList.find((item) => item.studentUid === persistedSelected.studentUid) ?? null;
  }
  if (scope === 'parent' && freshList.length > 0) return freshList[0];
  return null;
}
