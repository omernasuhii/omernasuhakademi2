// FILE: src/lib/utils/ids.ts
import type { ProviderRole, RollupScopeType } from '@/lib/types/constants';
import type { ISODateString, PeriodKey } from '@/lib/types/primitives';

const ISO_DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const PERIOD_KEY_REGEX =
  /^(\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])|\d{4}-W(0[1-9]|[1-4]\d|5[0-3])|\d{4}-(0[1-9]|1[0-2]))$/;

function assertSegment(value: string, label: string, allowUnderscore = false): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`[ids] "${label}" boş olamaz.`);
  }
  if (trimmed.includes('/')) {
    throw new Error(`[ids] "${label}" içinde "/" karakteri bulunamaz: "${trimmed}"`);
  }
  if (!allowUnderscore && trimmed.includes('_')) {
    throw new Error(
      `[ids] "${label}" deterministik ayırıcı ("_") içeremez: "${trimmed}"`
    );
  }
  return trimmed;
}

function assertIsoDate(value: ISODateString, label: string): ISODateString {
  const trimmed = value.trim();
  if (!ISO_DATE_REGEX.test(trimmed)) {
    throw new Error(
      `[ids] "${label}" geçerli bir YYYY-MM-DD tarihi olmalıdır: "${trimmed}"`
    );
  }
  return trimmed;
}

function assertPeriodKey(value: PeriodKey, label: string): PeriodKey {
  const trimmed = value.trim();
  if (!PERIOD_KEY_REGEX.test(trimmed)) {
    throw new Error(
      `[ids] "${label}" geçerli bir dönem anahtarı (YYYY-MM-DD | YYYY-Www | YYYY-MM) olmalıdır: "${trimmed}"`
    );
  }
  return trimmed;
}

/** Deterministik ID: {orgId}_{userId} */
export function buildMembershipId(orgId: string, userId: string): string {
  const cleanOrg = assertSegment(orgId, 'orgId');
  const cleanUser = assertSegment(userId, 'userId');
  return `${cleanOrg}_${cleanUser}`;
}

export function parseMembershipId(id: string): { orgId: string; userId: string } {
  const parts = id.trim().split('_');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`[ids] Geçersiz membership ID formatı: "${id}"`);
  }
  return { orgId: parts[0], userId: parts[1] };
}

/** Deterministik ID: {studentId}_{providerId}_{providerRole}_{contextKey} (contextKey: 'independent' | orgId) */
export function buildStudentProviderLinkId(
  studentId: string,
  providerId: string,
  providerRole: ProviderRole | string,
  contextKey: 'independent' | string
): string {
  const cleanStudent = assertSegment(studentId, 'studentId');
  const cleanProvider = assertSegment(providerId, 'providerId');
  const cleanRole = assertSegment(providerRole, 'providerRole', true);
  const cleanContext = assertSegment(contextKey, 'contextKey');
  return `${cleanStudent}_${cleanProvider}_${cleanRole}_${cleanContext}`;
}

export function parseStudentProviderLinkId(id: string): {
  studentId: string;
  providerId: string;
  providerRole: string;
  contextKey: string;
} {
  const trimmed = id.trim();
  const firstUnderscore = trimmed.indexOf('_');
  const secondUnderscore =
    firstUnderscore !== -1 ? trimmed.indexOf('_', firstUnderscore + 1) : -1;
  const lastUnderscore = trimmed.lastIndexOf('_');

  if (
    firstUnderscore <= 0 ||
    secondUnderscore <= firstUnderscore + 1 ||
    lastUnderscore <= secondUnderscore + 1 ||
    lastUnderscore === trimmed.length - 1
  ) {
    throw new Error(`[ids] Geçersiz student_provider_links ID formatı: "${id}"`);
  }

  return {
    studentId: trimmed.slice(0, firstUnderscore),
    providerId: trimmed.slice(firstUnderscore + 1, secondUnderscore),
    providerRole: trimmed.slice(secondUnderscore + 1, lastUnderscore),
    contextKey: trimmed.slice(lastUnderscore + 1),
  };
}

/** Deterministik ID: {parentUserId}_{studentUserId} */
export function buildFamilyLinkId(
  parentUserId: string,
  studentUserId: string
): string {
  const cleanParent = assertSegment(parentUserId, 'parentUserId');
  const cleanStudent = assertSegment(studentUserId, 'studentUserId');
  return `${cleanParent}_${cleanStudent}`;
}

export function parseFamilyLinkId(id: string): {
  parentUserId: string;
  studentUserId: string;
} {
  const parts = id.trim().split('_');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`[ids] Geçersiz family_links ID formatı: "${id}"`);
  }
  return { parentUserId: parts[0], studentUserId: parts[1] };
}

/** Deterministik ID: {studentId}_{YYYY-MM-DD} */
export function buildDailyProgramId(
  studentId: string,
  programDate: ISODateString
): string {
  const cleanStudent = assertSegment(studentId, 'studentId');
  const cleanDate = assertIsoDate(programDate, 'programDate');
  return `${cleanStudent}_${cleanDate}`;
}

export function parseDailyProgramId(id: string): {
  studentId: string;
  programDate: ISODateString;
} {
  const parts = id.trim().split('_');
  if (parts.length !== 2 || !parts[0] || !ISO_DATE_REGEX.test(parts[1])) {
    throw new Error(`[ids] Geçersiz daily_programs ID formatı: "${id}"`);
  }
  return { studentId: parts[0], programDate: parts[1] };
}

/** Deterministik ID: {courseId}_{studentId} */
export function buildCourseEnrollmentId(
  courseId: string,
  studentId: string
): string {
  const cleanCourse = assertSegment(courseId, 'courseId');
  const cleanStudent = assertSegment(studentId, 'studentId');
  return `${cleanCourse}_${cleanStudent}`;
}

export function parseCourseEnrollmentId(id: string): {
  courseId: string;
  studentId: string;
} {
  const parts = id.trim().split('_');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`[ids] Geçersiz course_enrollments ID formatı: "${id}"`);
  }
  return { courseId: parts[0], studentId: parts[1] };
}

/** Deterministik ID: {orgId || 'independent'}_{providerId} */
export function buildProviderScheduleId(
  orgIdOrNull: string | null | undefined,
  providerId: string
): string {
  const rawContext = orgIdOrNull && orgIdOrNull.trim() ? orgIdOrNull : 'independent';
  const cleanContext = assertSegment(rawContext, 'orgIdOrIndependent');
  const cleanProvider = assertSegment(providerId, 'providerId');
  return `${cleanContext}_${cleanProvider}`;
}

export function parseProviderScheduleId(id: string): {
  orgId: string | null;
  contextKey: string;
  providerId: string;
} {
  const parts = id.trim().split('_');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`[ids] Geçersiz provider_schedules ID formatı: "${id}"`);
  }
  return {
    orgId: parts[0] === 'independent' ? null : parts[0],
    contextKey: parts[0],
    providerId: parts[1],
  };
}

/** Deterministik ID: {eventId}_{userId} */
export function buildEventRegistrationId(
  eventId: string,
  userId: string
): string {
  const cleanEvent = assertSegment(eventId, 'eventId');
  const cleanUser = assertSegment(userId, 'userId');
  return `${cleanEvent}_${cleanUser}`;
}

export function parseEventRegistrationId(id: string): {
  eventId: string;
  userId: string;
} {
  const parts = id.trim().split('_');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`[ids] Geçersiz event_registrations ID formatı: "${id}"`);
  }
  return { eventId: parts[0], userId: parts[1] };
}

/** Deterministik ID: {userId | orgId} */
export function buildWalletId(ownerId: string): string {
  return assertSegment(ownerId, 'ownerId', true);
}

/** Deterministik ID: {locale}_{namespace} */
export function buildTranslationId(locale: string, namespace: string): string {
  const cleanLocale = assertSegment(locale, 'locale');
  const cleanNamespace = assertSegment(namespace, 'namespace', true);
  return `${cleanLocale}_${cleanNamespace}`;
}

export function parseTranslationId(id: string): {
  locale: string;
  namespace: string;
} {
  const trimmed = id.trim();
  const idx = trimmed.indexOf('_');
  if (idx <= 0 || idx === trimmed.length - 1) {
    throw new Error(`[ids] Geçersiz i18n_translations ID formatı: "${id}"`);
  }
  return {
    locale: trimmed.slice(0, idx),
    namespace: trimmed.slice(idx + 1),
  };
}

/** Deterministik ID: {scopeType}_{scopeId}_{periodKey} */
export function buildAnalyticsRollupId(
  scopeType: RollupScopeType | string,
  scopeId: string,
  periodKey: PeriodKey
): string {
  const cleanScopeType = assertSegment(scopeType, 'scopeType', true);
  const cleanScopeId = assertSegment(scopeId, 'scopeId');
  const cleanPeriod = assertPeriodKey(periodKey, 'periodKey');
  return `${cleanScopeType}_${cleanScopeId}_${cleanPeriod}`;
}

export function parseAnalyticsRollupId(id: string): {
  scopeType: string;
  scopeId: string;
  periodKey: PeriodKey;
} {
  const trimmed = id.trim();
  const lastUnderscore = trimmed.lastIndexOf('_');
  const prevUnderscore =
    lastUnderscore > 0 ? trimmed.lastIndexOf('_', lastUnderscore - 1) : -1;

  if (prevUnderscore <= 0 || lastUnderscore <= prevUnderscore + 1) {
    throw new Error(`[ids] Geçersiz analytics_rollups ID formatı: "${id}"`);
  }

  const scopeType = trimmed.slice(0, prevUnderscore);
  const scopeId = trimmed.slice(prevUnderscore + 1, lastUnderscore);
  const periodKey = assertPeriodKey(
    trimmed.slice(lastUnderscore + 1),
    'periodKey'
  );

  return { scopeType, scopeId, periodKey };
}

/** 5 Zorunlu Firestore Alt Koleksiyonu için Tip Güvenli Yol Üreticileri */
export const subcollectionPaths = {
  courseLessons(courseId: string): `courses/${string}/lessons` {
    const clean = assertSegment(courseId, 'courseId', true);
    return `courses/${clean}/lessons`;
  },
  conversationMessages(
    conversationId: string
  ): `conversations/${string}/messages` {
    const clean = assertSegment(conversationId, 'conversationId', true);
    return `conversations/${clean}/messages`;
  },
  communityPostComments(postId: string): `community_posts/${string}/comments` {
    const clean = assertSegment(postId, 'postId', true);
    return `community_posts/${clean}/comments`;
  },
  aiChatMessages(chatId: string): `ai_chats/${string}/messages` {
    const clean = assertSegment(chatId, 'chatId', true);
    return `ai_chats/${clean}/messages`;
  },
  crmFormSubmissions(formId: string): `crm_forms/${string}/submissions` {
    const clean = assertSegment(formId, 'formId', true);
    return `crm_forms/${clean}/submissions`;
  },
} as const;
