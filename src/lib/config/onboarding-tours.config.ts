// FILE: src/lib/config/onboarding-tours.config.ts
import type { PanelContextKey } from './panel-navigation.config';

export type TourPreferredPlacement = 'auto' | 'top' | 'bottom' | 'left' | 'right' | 'center';

export interface OnboardingTourStep {
  id: string;
  /** null veya tanımsız ise kart ekranın ortasında karşılama adımı olarak açılır */
  targetTourId?: string | null;
  titleKey: string;
  descriptionKey: string;
  preferredPlacement?: TourPreferredPlacement;
}

export interface OnboardingTourDefinition {
  tourKey: PanelContextKey;
  version: number;
  steps: readonly OnboardingTourStep[];
}

function step(
  id: string,
  targetTourId: string | null,
  i18nKey: string,
  preferredPlacement: TourPreferredPlacement = 'auto'
): OnboardingTourStep {
  return {
    id,
    targetTourId,
    titleKey: `onboardingTour.${i18nKey}.title`,
    descriptionKey: `onboardingTour.${i18nKey}.desc`,
    preferredPlacement,
  };
}

export const ONBOARDING_TOURS_REGISTRY: Record<PanelContextKey, OnboardingTourDefinition> = {
  student: {
    tourKey: 'student',
    version: 1,
    steps: [
      step('student-welcome', null, 'student.welcome', 'center'),
      step('student-program', 'nav-student-program', 'student.program', 'right'),
      step('student-exams', 'nav-student-exams', 'student.exams', 'right'),
      step('student-notifications', 'topbar-notification-bell', 'student.notifications', 'bottom'),
      step('student-chat', 'floating-chat-launcher', 'student.chat', 'top'),
    ],
  },
  parent: {
    tourKey: 'parent',
    version: 1,
    steps: [
      step('parent-welcome', null, 'parent.welcome', 'center'),
      step('parent-selector', 'topbar-student-selector', 'parent.selector', 'bottom'),
      step('parent-overview', 'nav-parent-overview', 'parent.overview', 'right'),
      step('parent-chat', 'floating-chat-launcher', 'parent.chat', 'top'),
    ],
  },
  coach_general: {
    tourKey: 'coach_general',
    version: 1,
    steps: [
      step('coach-general-welcome', null, 'coachGeneral.welcome', 'center'),
      step('coach-general-selector', 'topbar-student-selector', 'coachGeneral.selector', 'bottom'),
      step('coach-general-students', 'nav-coach-students', 'coachGeneral.students', 'right'),
      step('coach-general-wallet', 'nav-coach-wallet', 'coachGeneral.wallet', 'right'),
      step('coach-general-chat', 'floating-chat-launcher', 'coachGeneral.chat', 'top'),
    ],
  },
  coach_student_context: {
    tourKey: 'coach_student_context',
    version: 1,
    steps: [
      step('coach-student-summary', 'nav-coach-student-summary', 'coachStudent.summary', 'right'),
      step('coach-student-program', 'nav-coach-student-program', 'coachStudent.program', 'right'),
      step('coach-student-selector', 'topbar-student-selector', 'coachStudent.selector', 'bottom'),
      step('coach-student-chat', 'floating-chat-launcher', 'coachStudent.chat', 'top'),
    ],
  },
  private_tutor: {
    tourKey: 'private_tutor',
    version: 1,
    steps: [
      step('tutor-welcome', null, 'privateTutor.welcome', 'center'),
      step('tutor-selector', 'topbar-student-selector', 'privateTutor.selector', 'bottom'),
      step('tutor-overview', 'nav-tutor-overview', 'privateTutor.overview', 'right'),
      step('tutor-chat', 'floating-chat-launcher', 'privateTutor.chat', 'top'),
    ],
  },
  institution: {
    tourKey: 'institution',
    version: 1,
    steps: [
      step('institution-welcome', null, 'institution.welcome', 'center'),
      step('institution-overview', 'nav-org-overview', 'institution.overview', 'right'),
      step('institution-selector', 'topbar-student-selector', 'institution.selector', 'bottom'),
      step('institution-notifications', 'topbar-notification-bell', 'institution.notifications', 'bottom'),
    ],
  },
  library: {
    tourKey: 'library',
    version: 1,
    steps: [
      step('library-welcome', null, 'library.welcome', 'center'),
      step('library-notifications', 'topbar-notification-bell', 'library.notifications', 'bottom'),
      step('library-profile', 'topbar-profile-menu', 'library.profile', 'bottom'),
    ],
  },
  store: {
    tourKey: 'store',
    version: 1,
    steps: [
      step('store-welcome', null, 'store.welcome', 'center'),
      step('store-notifications', 'topbar-notification-bell', 'store.notifications', 'bottom'),
      step('store-profile', 'topbar-profile-menu', 'store.profile', 'bottom'),
    ],
  },
  publisher: {
    tourKey: 'publisher',
    version: 1,
    steps: [
      step('publisher-welcome', null, 'publisher.welcome', 'center'),
      step('publisher-notifications', 'topbar-notification-bell', 'publisher.notifications', 'bottom'),
      step('publisher-profile', 'topbar-profile-menu', 'publisher.profile', 'bottom'),
    ],
  },
  admin: {
    tourKey: 'admin',
    version: 1,
    steps: [
      step('admin-welcome', null, 'admin.welcome', 'center'),
      step('admin-overview', 'nav-admin-overview', 'admin.overview', 'right'),
      step('admin-selector', 'topbar-student-selector', 'admin.selector', 'bottom'),
      step('admin-notifications', 'topbar-notification-bell', 'admin.notifications', 'bottom'),
      step('admin-profile', 'topbar-profile-menu', 'admin.profile', 'bottom'),
    ],
  },
  hq: {
    tourKey: 'hq',
    version: 1,
    steps: [
      step('hq-welcome', null, 'hq.welcome', 'center'),
      step('hq-notifications', 'topbar-notification-bell', 'hq.notifications', 'bottom'),
      step('hq-profile', 'topbar-profile-menu', 'hq.profile', 'bottom'),
    ],
  },
  turnstile: {
    tourKey: 'turnstile',
    version: 1,
    steps: [
      step('turnstile-welcome', null, 'turnstile.welcome', 'center'),
      step('turnstile-notifications', 'topbar-notification-bell', 'turnstile.notifications', 'bottom'),
      step('turnstile-profile', 'topbar-profile-menu', 'turnstile.profile', 'bottom'),
    ],
  },
  demo: {
    tourKey: 'demo',
    version: 1,
    steps: [
      step('demo-welcome', null, 'demo.welcome', 'center'),
      step('demo-profile', 'topbar-profile-menu', 'demo.profile', 'bottom'),
    ],
  },
};

export const ONBOARDING_TOUR_STORAGE_PREFIX = 'focuson_tour_v_' as const;

export function buildTourStorageKey(userUid: string, tourKey: PanelContextKey): string {
  return `${ONBOARDING_TOUR_STORAGE_PREFIX}${userUid}_${tourKey}`;
}

export function readLocalCompletedTourVersion(userUid: string, tourKey: PanelContextKey): number {
  if (typeof window === 'undefined' || !userUid) return 0;
  try {
    const raw = window.localStorage.getItem(buildTourStorageKey(userUid, tourKey));
    if (!raw) return 0;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
  } catch {
    return 0;
  }
}

export function writeLocalCompletedTourVersion(
  userUid: string,
  tourKey: PanelContextKey,
  version: number
): void {
  if (typeof window === 'undefined' || !userUid) return;
  try {
    const safeVersion = Math.max(1, Math.trunc(version));
    window.localStorage.setItem(buildTourStorageKey(userUid, tourKey), String(safeVersion));
  } catch {
    // Gizli sekme veya depolama kısıtı durumunda sessizce yoksayılır
  }
}

export function isOnboardingTourCompleted(params: {
  userUid: string;
  tourKey: PanelContextKey;
  currentVersion: number;
  serverCompletedTours?: Readonly<Record<string, unknown>> | null;
}): boolean {
  const serverVersion = Number(params.serverCompletedTours?.[params.tourKey] ?? 0);
  const localVersion = readLocalCompletedTourVersion(params.userUid, params.tourKey);
  return (
    Math.max(Number.isFinite(serverVersion) ? serverVersion : 0, localVersion) >=
    params.currentVersion
  );
}
