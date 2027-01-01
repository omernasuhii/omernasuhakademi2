// FILE: src/lib/config/panel-navigation.config.ts
import {
  hasStaffPermission,
  isModuleEnabledForUser,
  STAFF_ROLE_IDS,
  type GlobalModuleFlagEntry,
  type RolePermissionsMap,
} from '@/lib/utils/rbac-policy';

export type PanelContextKey =
  | 'admin'
  | 'hq'
  | 'student'
  | 'parent'
  | 'coach_general'
  | 'coach_student_context'
  | 'private_tutor'
  | 'institution'
  | 'library'
  | 'store'
  | 'publisher'
  | 'turnstile'
  | 'demo';

export type PanelNavIconName =
  | 'LayoutDashboard'
  | 'CalendarDays'
  | 'FileSpreadsheet'
  | 'BookOpen'
  | 'Timer'
  | 'Brain'
  | 'Sparkles'
  | 'Compass'
  | 'Users'
  | 'CalendarClock'
  | 'GraduationCap'
  | 'Ticket'
  | 'Building2'
  | 'Store'
  | 'Wallet'
  | 'UserCircle'
  | 'Target'
  | 'FileText'
  | 'BarChart3'
  | 'ClipboardList'
  | 'MessageSquareText'
  | 'ShieldCheck'
  | 'Settings'
  | 'Inbox'
  | 'BellRing'
  | 'AlertTriangle'
  | 'QrCode'
  | 'Tag'
  | 'Award'
  | 'BookMarked'
  | 'SlidersHorizontal';

export interface PanelNavItem {
  id: string;
  path: string;
  matchPrefixes?: readonly string[];
  exact?: boolean;
  labelKey: string;
  iconName: PanelNavIconName;
  tourId?: string;
  moduleFlagKey?: string;
  requiredStaffPermission?: string;
  hideWhenInstitutionalCoaching?: boolean;
  hideWhenStudentHasInstitutionalCoaching?: boolean;
  entitlementFeatureKey?: string;
  showInMobileBottomBar?: boolean;
}

export interface PanelNavGroup {
  id: string;
  labelKey: string;
  items: readonly PanelNavItem[];
}

export interface PanelContextMeta {
  contextKey: PanelContextKey;
  titleKey: string;
  homePath: string;
  supportsStudentSelector: boolean;
  groups: readonly PanelNavGroup[];
}

export interface ResolvedPanelNavItem extends PanelNavItem {
  isLockedByEntitlement: boolean;
  isMaintenancePreview: boolean;
  maintenanceMessage?: string;
}

export interface ResolvedPanelNavGroup {
  id: string;
  labelKey: string;
  items: ResolvedPanelNavItem[];
}

export interface PanelNavigationFilterContext {
  contextKey: PanelContextKey;
  userRoleId: string | null | undefined;
  isSuperAdmin?: boolean;
  rolePermissionsMap?: RolePermissionsMap | Record<string, readonly string[]>;
  moduleFlags?: Partial<Record<string, GlobalModuleFlagEntry>>;
  activeCoachOrgId?: string | null;
  selectedStudentCoachOrgId?: string | null;
  entitlementFeatures?: Readonly<Record<string, boolean>> | readonly string[] | null;
}

export const PANEL_NAVIGATION_REGISTRY: Record<PanelContextKey, PanelContextMeta> = {
  student: {
    contextKey: 'student',
    titleKey: 'panelShell.context.student',
    homePath: '/ogrenci/ozet',
    supportsStudentSelector: false,
    groups: [
      {
        id: 'student.study',
        labelKey: 'panelNav.group.studyTracking',
        items: [
          {
            id: 'student.overview',
            path: '/ogrenci/ozet',
            exact: true,
            labelKey: 'panelNav.student.overview',
            iconName: 'LayoutDashboard',
            tourId: 'nav-student-overview',
            showInMobileBottomBar: true,
          },
          {
            id: 'student.program',
            path: '/ogrenci/kocluk',
            labelKey: 'panelNav.student.program',
            iconName: 'CalendarDays',
            tourId: 'nav-student-program',
            moduleFlagKey: 'coaching_workspace',
            showInMobileBottomBar: true,
          },
          {
            id: 'student.exams',
            path: '/ogrenci/denemeler',
            labelKey: 'panelNav.student.exams',
            iconName: 'FileSpreadsheet',
            tourId: 'nav-student-exams',
            moduleFlagKey: 'exams_analysis',
            showInMobileBottomBar: true,
          },
          {
            id: 'student.books',
            path: '/ogrenci/kocluk?tab=books',
            matchPrefixes: ['/ogrenci/kitaplar', '/ogrenci/kitaplarim'],
            labelKey: 'panelNav.student.books',
            iconName: 'BookOpen',
            moduleFlagKey: 'coaching_workspace',
          },
          {
            id: 'student.focus',
            path: '/ogrenci/zaman-yonetimi',
            matchPrefixes: ['/ogrenci/odak'],
            labelKey: 'panelNav.student.focus',
            iconName: 'Timer',
            moduleFlagKey: 'time_management',
          },
        ],
      },
      {
        id: 'student.guidance',
        labelKey: 'panelNav.group.growthGuidance',
        items: [
          {
            id: 'student.personality',
            path: '/ogrenci/kisilik-analizleri',
            labelKey: 'panelNav.student.personality',
            iconName: 'Brain',
            moduleFlagKey: 'personality_assessments',
          },
          {
            id: 'student.guidance_hub',
            path: '/ogrenci/rehberlik',
            labelKey: 'panelNav.student.guidanceHub',
            iconName: 'GraduationCap',
          },
          {
            id: 'student.ai_assistant',
            path: '/ogrenci/yapay-zeka-asistan',
            matchPrefixes: ['/ogrenci/yapay-zeka'],
            labelKey: 'panelNav.student.aiAssistant',
            iconName: 'Sparkles',
            moduleFlagKey: 'ai_assistant',
            entitlementFeatureKey: 'ai_assistant',
            showInMobileBottomBar: true,
          },
          {
            id: 'student.discovery',
            path: '/ogrenci/kesif',
            labelKey: 'panelNav.student.discovery',
            iconName: 'Compass',
            moduleFlagKey: 'local_discovery',
          },
          {
            id: 'student.community',
            path: '/ogrenci/topluluk',
            labelKey: 'panelNav.student.community',
            iconName: 'Users',
            moduleFlagKey: 'community_hub',
          },
        ],
      },
      {
        id: 'student.ecosystem',
        labelKey: 'panelNav.group.ecosystemAccount',
        items: [
          {
            id: 'student.appointments',
            path: '/ogrenci/randevular',
            labelKey: 'panelNav.student.appointments',
            iconName: 'CalendarClock',
            moduleFlagKey: 'appointment_system',
          },
          {
            id: 'student.courses',
            path: '/ogrenci/online-egitimler',
            labelKey: 'panelNav.student.courses',
            iconName: 'GraduationCap',
            moduleFlagKey: 'online_courses',
          },
          {
            id: 'student.events',
            path: '/ogrenci/etkinlikler',
            labelKey: 'panelNav.student.events',
            iconName: 'Ticket',
            moduleFlagKey: 'academy_events',
          },
          {
            id: 'student.library',
            path: '/ogrenci/masa-rezervasyonu',
            labelKey: 'panelNav.student.library',
            iconName: 'Building2',
            moduleFlagKey: 'library_booking',
          },
          {
            id: 'student.store',
            path: '/ogrenci/magaza',
            labelKey: 'panelNav.student.store',
            iconName: 'Store',
            moduleFlagKey: 'store_marketplace',
          },
          {
            id: 'student.wallet',
            path: '/ogrenci/abonelikler',
            labelKey: 'panelNav.student.wallet',
            iconName: 'Wallet',
            moduleFlagKey: 'student_entitlements',
            hideWhenInstitutionalCoaching: true,
          },
          {
            id: 'student.profile',
            path: '/ogrenci/profilim',
            matchPrefixes: ['/ogrenci/profil'],
            labelKey: 'panelNav.student.profile',
            iconName: 'UserCircle',
            moduleFlagKey: 'student_profile',
          },
          {
            id: 'student.settings',
            path: '/ogrenci/ayarlar',
            labelKey: 'panelNav.student.settings',
            iconName: 'Settings',
            moduleFlagKey: 'student_settings',
          },
        ],
      },
    ],
  },

  parent: {
    contextKey: 'parent',
    titleKey: 'panelShell.context.parent',
    homePath: '/veli/genel-bakis',
    supportsStudentSelector: false,
    groups: [
      {
        id: 'parent.tracking',
        labelKey: 'panelNav.group.studentTracking',
        items: [
          {
            id: 'parent.overview',
            path: '/veli/genel-bakis',
            exact: true,
            labelKey: 'panelNav.parent.overview',
            iconName: 'LayoutDashboard',
            tourId: 'nav-parent-overview',
            showInMobileBottomBar: true,
          },
          {
            id: 'parent.program',
            path: '/veli/calisma-programlari',
            labelKey: 'panelNav.parent.program',
            iconName: 'CalendarDays',
            moduleFlagKey: 'coaching_workspace',
            showInMobileBottomBar: true,
          },
          {
            id: 'parent.exams',
            path: '/veli/deneme-sonuclari',
            labelKey: 'panelNav.parent.exams',
            iconName: 'FileSpreadsheet',
            moduleFlagKey: 'exams_analysis',
            showInMobileBottomBar: true,
          },
          {
            id: 'parent.goals',
            path: '/veli/hedefler-ilerleme',
            labelKey: 'panelNav.parent.goals',
            iconName: 'Target',
            moduleFlagKey: 'coaching_workspace',
          },
          {
            id: 'parent.personality',
            path: '/veli/kisilik-analizi',
            labelKey: 'panelNav.parent.personality',
            iconName: 'Brain',
            moduleFlagKey: 'personality_assessments',
          },
          {
            id: 'parent.calendar',
            path: '/veli/akademik-takvim',
            labelKey: 'panelNav.parent.calendar',
            iconName: 'CalendarClock',
          },
          {
            id: 'parent.turnstile',
            path: '/veli/devam-turnike',
            labelKey: 'panelNav.parent.turnstile',
            iconName: 'QrCode',
          },
          {
            id: 'parent.reports',
            path: '/veli/ogrenci-raporlari',
            labelKey: 'panelNav.parent.reports',
            iconName: 'FileText',
            showInMobileBottomBar: true,
          },
        ],
      },
      {
        id: 'parent.support',
        labelKey: 'panelNav.group.commsSupport',
        items: [
          {
            id: 'parent.ai_assistant',
            path: '/veli/veli-asistani',
            labelKey: 'panelNav.parent.aiAssistant',
            iconName: 'Sparkles',
            moduleFlagKey: 'ai_assistant',
          },
          {
            id: 'parent.appointments',
            path: '/veli/randevular',
            labelKey: 'panelNav.parent.appointments',
            iconName: 'CalendarClock',
            moduleFlagKey: 'appointment_system',
          },
        ],
      },
      {
        id: 'parent.finance',
        labelKey: 'panelNav.group.financeProfile',
        items: [
          {
            id: 'parent.wallet',
            path: '/veli/abonelikler',
            labelKey: 'panelNav.parent.wallet',
            iconName: 'Wallet',
            moduleFlagKey: 'student_entitlements',
            hideWhenInstitutionalCoaching: true,
          },
          {
            id: 'parent.orders',
            path: '/veli/cuzdan-odemeler',
            labelKey: 'panelNav.parent.orders',
            iconName: 'Store',
          },
          {
            id: 'parent.profile',
            path: '/veli/profil-ayarlar',
            labelKey: 'panelNav.parent.profile',
            iconName: 'ShieldCheck',
            moduleFlagKey: 'student_profile',
          },
        ],
      },
    ],
  },

  coach_general: {
    contextKey: 'coach_general',
    titleKey: 'panelShell.context.coachGeneral',
    homePath: '/koc/ozet',
    supportsStudentSelector: false,
    groups: [
      {
        id: 'coach_general.hub',
        labelKey: 'panelNav.group.coachingHub',
        items: [
          {
            id: 'coach_general.overview',
            path: '/koc/ozet',
            exact: true,
            labelKey: 'panelNav.coach.overview',
            iconName: 'LayoutDashboard',
            tourId: 'nav-coach-overview',
            showInMobileBottomBar: true,
          },
          {
            id: 'coach_general.students',
            path: '/koc/ogrencilerim',
            labelKey: 'panelNav.coach.students',
            iconName: 'Users',
            tourId: 'nav-coach-students',
            showInMobileBottomBar: true,
          },
          {
            id: 'coach_general.requests',
            path: '/koc/talepler',
            labelKey: 'panelNav.coach.requests',
            iconName: 'Inbox',
            moduleFlagKey: 'local_discovery',
          },
          {
            id: 'coach_general.appointments',
            path: '/koc/randevular',
            labelKey: 'panelNav.coach.appointments',
            iconName: 'CalendarClock',
            moduleFlagKey: 'appointment_system',
            showInMobileBottomBar: true,
          },
          {
            id: 'coach_general.events',
            path: '/koc/etkinlikler',
            labelKey: 'panelNav.coach.events',
            iconName: 'Ticket',
            moduleFlagKey: 'academy_events',
          },
          {
            id: 'coach_general.overall_assessment',
            path: '/koc/genel-degerlendirme',
            labelKey: 'panelNav.coach.overallAssessment',
            iconName: 'ClipboardList',
          },
          {
            id: 'coach_general.reports',
            path: '/koc/raporlar',
            labelKey: 'panelNav.coach.reports',
            iconName: 'FileText',
          },
          {
            id: 'coach_general.ai_assistant',
            path: '/koc/on-asistan',
            labelKey: 'panelNav.coach.aiAssistant',
            iconName: 'Sparkles',
            moduleFlagKey: 'ai_assistant',
            showInMobileBottomBar: true,
          },
        ],
      },
      {
        id: 'coach_general.business',
        labelKey: 'panelNav.group.businessProfile',
        items: [
          {
            id: 'coach_general.wallet',
            path: '/koc/cuzdan-kazanc',
            labelKey: 'panelNav.coach.wallet',
            iconName: 'Wallet',
            tourId: 'nav-coach-wallet',
          },
          {
            id: 'coach_general.profile',
            path: '/koc/profil-ayarlari',
            labelKey: 'panelNav.coach.profile',
            iconName: 'SlidersHorizontal',
            moduleFlagKey: 'student_profile',
          },
        ],
      },
    ],
  },

  coach_student_context: {
    contextKey: 'coach_student_context',
    titleKey: 'panelShell.context.coachStudentContext',
    homePath: '/koc/ogrenciler/:studentId/ozet',
    supportsStudentSelector: true,
    groups: [
      {
        id: 'coach_student.academic',
        labelKey: 'panelNav.group.academicTracking',
        items: [
          {
            id: 'coach_student.overview',
            path: '/koc/ogrenciler/:studentId/ozet',
            exact: true,
            labelKey: 'panelNav.coachStudent.overview',
            iconName: 'LayoutDashboard',
            tourId: 'nav-coach-student-summary',
            showInMobileBottomBar: true,
          },
          {
            id: 'coach_student.program',
            path: '/koc/ogrenciler/:studentId/haftalik-program',
            labelKey: 'panelNav.coachStudent.program',
            iconName: 'CalendarDays',
            tourId: 'nav-coach-student-program',
            moduleFlagKey: 'coaching_workspace',
            showInMobileBottomBar: true,
          },
          {
            id: 'coach_student.exams',
            path: '/koc/ogrenciler/:studentId/sinav-sonuclari',
            labelKey: 'panelNav.coachStudent.exams',
            iconName: 'FileSpreadsheet',
            moduleFlagKey: 'exams_analysis',
            showInMobileBottomBar: true,
          },
          {
            id: 'coach_student.exam_analyses',
            path: '/koc/ogrenciler/:studentId/sinav-analizleri',
            labelKey: 'panelNav.coachStudent.examAnalyses',
            iconName: 'BarChart3',
            moduleFlagKey: 'exams_analysis',
          },
          {
            id: 'coach_student.deep_analysis',
            path: '/koc/ogrenciler/:studentId/derin-analiz',
            labelKey: 'panelNav.coachStudent.deepAnalysis',
            iconName: 'Compass',
            moduleFlagKey: 'exams_analysis',
          },
          {
            id: 'coach_student.books',
            path: '/koc/ogrenciler/:studentId/kitap-takibi',
            labelKey: 'panelNav.coachStudent.books',
            iconName: 'BookOpen',
            moduleFlagKey: 'coaching_workspace',
          },
          {
            id: 'coach_student.goals',
            path: '/koc/ogrenciler/:studentId/hedefler',
            labelKey: 'panelNav.coachStudent.goals',
            iconName: 'Target',
            moduleFlagKey: 'coaching_workspace',
          },
        ],
      },
      {
        id: 'coach_student.guidance',
        labelKey: 'panelNav.group.guidanceComms',
        items: [
          {
            id: 'coach_student.personality',
            path: '/koc/ogrenciler/:studentId/kisilik-analizi',
            labelKey: 'panelNav.coachStudent.personality',
            iconName: 'Brain',
            moduleFlagKey: 'personality_assessments',
          },
          {
            id: 'coach_student.evaluation',
            path: '/koc/genel-degerlendirme',
            labelKey: 'panelNav.coachStudent.evaluation',
            iconName: 'ClipboardList',
          },
          {
            id: 'coach_student.reports',
            path: '/koc/raporlar',
            labelKey: 'panelNav.coach.reports',
            iconName: 'FileText',
          },
          {
            id: 'coach_student.ai_chats',
            path: '/koc/ogrenciler/:studentId/ai-sohbetleri',
            labelKey: 'panelNav.coachStudent.aiChats',
            iconName: 'MessageSquareText',
            moduleFlagKey: 'ai_assistant',
            showInMobileBottomBar: true,
          },
          {
            id: 'coach_student.appointments',
            path: '/koc/ogrenciler/:studentId/randevular',
            labelKey: 'panelNav.coachStudent.appointments',
            iconName: 'CalendarClock',
            moduleFlagKey: 'appointment_system',
          },
        ],
      },
      {
        id: 'coach_student.finance',
        labelKey: 'panelNav.group.financeProfile',
        items: [
          {
            id: 'coach_student.wallet',
            path: '/koc/ogrenciler/:studentId/cuzdan',
            labelKey: 'panelNav.coachStudent.wallet',
            iconName: 'Wallet',
            moduleFlagKey: 'student_entitlements',
            hideWhenStudentHasInstitutionalCoaching: true,
          },
          {
            id: 'coach_student.profile',
            path: '/koc/ogrenciler/:studentId/profil',
            labelKey: 'panelNav.coachStudent.profile',
            iconName: 'UserCircle',
            moduleFlagKey: 'student_profile',
          },
        ],
      },
    ],
  },

  private_tutor: {
    contextKey: 'private_tutor',
    titleKey: 'panelShell.context.privateTutor',
    homePath: '/ogretmen/ozet',
    supportsStudentSelector: false,
    groups: [
      {
        id: 'tutor.lessons',
        labelKey: 'panelNav.group.privateTutor',
        items: [
          {
            id: 'tutor.overview',
            path: '/ogretmen/ozet',
            exact: true,
            labelKey: 'panelNav.tutor.overview',
            iconName: 'LayoutDashboard',
            tourId: 'nav-tutor-overview',
            showInMobileBottomBar: true,
          },
          {
            id: 'tutor.students',
            path: '/ogretmen/ogrenciler',
            labelKey: 'panelNav.tutor.students',
            iconName: 'Users',
            showInMobileBottomBar: true,
          },
          {
            id: 'tutor.schedule',
            path: '/ogretmen/ders-takvimi',
            labelKey: 'panelNav.tutor.schedule',
            iconName: 'CalendarClock',
            moduleFlagKey: 'appointment_system',
            showInMobileBottomBar: true,
          },
          {
            id: 'tutor.question_vault',
            path: '/ogretmen/soru-havuzu',
            labelKey: 'panelNav.tutor.questionVault',
            iconName: 'Sparkles',
            moduleFlagKey: 'ai_question_vault',
            showInMobileBottomBar: true,
          },
          {
            id: 'tutor.homework',
            path: '/ogretmen/odev-takibi',
            labelKey: 'panelNav.tutor.homework',
            iconName: 'ClipboardList',
            moduleFlagKey: 'coaching_workspace',
          },
          {
            id: 'tutor.exams',
            path: '/ogretmen/deneme-sonuclari',
            labelKey: 'panelNav.tutor.exams',
            iconName: 'FileSpreadsheet',
            moduleFlagKey: 'exams_analysis',
          },
          {
            id: 'tutor.parent_chat',
            path: '/ogretmen/veli-iletisimi',
            labelKey: 'panelNav.tutor.parentChat',
            iconName: 'MessageSquareText',
          },
          {
            id: 'tutor.earnings',
            path: '/ogretmen/kazanc-takibi',
            labelKey: 'panelNav.tutor.earnings',
            iconName: 'Wallet',
          },
          {
            id: 'tutor.profile',
            path: '/ogretmen/profil-ayarlari',
            labelKey: 'panelNav.tutor.profile',
            iconName: 'UserCircle',
            moduleFlagKey: 'student_profile',
          },
        ],
      },
    ],
  },

  institution: {
    contextKey: 'institution',
    titleKey: 'panelShell.context.institution',
    homePath: '/kurum/ozet',
    supportsStudentSelector: false,
    groups: [
      {
        id: 'institution.management',
        labelKey: 'panelNav.group.institutionMgmt',
        items: [
          {
            id: 'institution.overview',
            path: '/kurum/ozet',
            exact: true,
            labelKey: 'panelNav.institution.overview',
            iconName: 'LayoutDashboard',
            tourId: 'nav-org-overview',
            showInMobileBottomBar: true,
          },
          {
            id: 'institution.campus',
            path: '/kurum/kampus-karnesi',
            labelKey: 'panelNav.institution.campus',
            iconName: 'BarChart3',
          },
          {
            id: 'institution.branches',
            path: '/kurum/subeler-siniflar',
            labelKey: 'panelNav.institution.branches',
            iconName: 'Building2',
            requiredStaffPermission: 'org.manage_students',
          },
          {
            id: 'institution.students',
            path: '/kurum/ogrenci-havuzu',
            labelKey: 'panelNav.institution.students',
            iconName: 'Users',
            requiredStaffPermission: 'org.manage_students',
            showInMobileBottomBar: true,
          },
          {
            id: 'institution.coaches',
            path: '/kurum/koc-eslesmeleri',
            labelKey: 'panelNav.institution.coaches',
            iconName: 'GraduationCap',
            requiredStaffPermission: 'org.manage_students',
          },
          {
            id: 'institution.guidance',
            path: '/kurum/rehberlik-seans-takibi',
            labelKey: 'panelNav.institution.guidance',
            iconName: 'CalendarClock',
            moduleFlagKey: 'appointment_system',
          },
          {
            id: 'institution.events',
            path: '/kurum/etkinlik-yonetimi',
            labelKey: 'panelNav.institution.events',
            iconName: 'Ticket',
            moduleFlagKey: 'academy_events',
          },
          {
            id: 'institution.risk',
            path: '/kurum/risk-havuzu',
            labelKey: 'panelNav.institution.risk',
            iconName: 'AlertTriangle',
          },
          {
            id: 'institution.exams',
            path: '/kurum/toplu-deneme-karneleri',
            labelKey: 'panelNav.institution.exams',
            iconName: 'FileSpreadsheet',
            requiredStaffPermission: 'org.bulk_exams_csv',
            moduleFlagKey: 'exams_analysis',
            showInMobileBottomBar: true,
          },
          {
            id: 'institution.ai_predictions',
            path: '/kurum/ai-basari-tahminleri',
            labelKey: 'panelNav.institution.aiPredictions',
            iconName: 'Sparkles',
          },
          {
            id: 'institution.turnstile',
            path: '/danisma/canli-gecis',
            labelKey: 'panelNav.institution.turnstile',
            iconName: 'QrCode',
            requiredStaffPermission: 'org.manage_turnstile',
            showInMobileBottomBar: true,
          },
          {
            id: 'institution.licenses',
            path: '/kurum/lisans-koltuklar',
            labelKey: 'panelNav.institution.licenses',
            iconName: 'ShieldCheck',
            requiredStaffPermission: 'org.manage_staff',
          },
          {
            id: 'institution.satisfaction',
            path: '/kurum/memnuniyet',
            labelKey: 'panelNav.institution.satisfaction',
            iconName: 'Award',
          },
          {
            id: 'institution.settings',
            path: '/kurum/profil-ayarlari',
            labelKey: 'panelNav.institution.settings',
            iconName: 'Settings',
            requiredStaffPermission: 'org.manage_staff',
          },
        ],
      },
    ],
  },

  library: {
    contextKey: 'library',
    titleKey: 'panelShell.context.library',
    homePath: '/kutuphane/katalog-envanter',
    supportsStudentSelector: false,
    groups: [
      {
        id: 'library.operations',
        labelKey: 'panelNav.group.operations',
        items: [
          {
            id: 'library.overview',
            path: '/kutuphane/katalog-envanter',
            exact: true,
            labelKey: 'panelNav.library.overview',
            iconName: 'LayoutDashboard',
            showInMobileBottomBar: true,
          },
          {
            id: 'library.seats',
            path: '/kutuphane/salon-koltuk-durumu',
            labelKey: 'panelNav.library.seats',
            iconName: 'Building2',
            moduleFlagKey: 'library_booking',
            showInMobileBottomBar: true,
          },
          {
            id: 'library.reservations',
            path: '/kutuphane/rezervasyonlar',
            labelKey: 'panelNav.library.reservations',
            iconName: 'CalendarClock',
            moduleFlagKey: 'library_booking',
            showInMobileBottomBar: true,
          },
          {
            id: 'library.borrows',
            path: '/kutuphane/odunc-kitaplar',
            labelKey: 'panelNav.library.borrows',
            iconName: 'BookMarked',
          },
          {
            id: 'library.members',
            path: '/kutuphane/uyeler',
            labelKey: 'panelNav.library.members',
            iconName: 'Users',
          },
          {
            id: 'library.turnstile',
            path: '/danisma/canli-gecis',
            labelKey: 'panelNav.library.turnstile',
            iconName: 'QrCode',
            showInMobileBottomBar: true,
          },
          {
            id: 'library.barcodes',
            path: '/kutuphane/barkod-yonetimi',
            labelKey: 'panelNav.library.barcodes',
            iconName: 'Tag',
          },
          {
            id: 'library.settings',
            path: '/kutuphane/profil-ayarlari',
            labelKey: 'panelNav.library.settings',
            iconName: 'Settings',
          },
        ],
      },
    ],
  },

  store: {
    contextKey: 'store',
    titleKey: 'panelShell.context.store',
    homePath: '/magaza/urunler-envanter',
    supportsStudentSelector: false,
    groups: [
      {
        id: 'store.operations',
        labelKey: 'panelNav.group.store',
        items: [
          {
            id: 'store.catalog',
            path: '/magaza/urunler-envanter',
            exact: true,
            labelKey: 'panelNav.store.catalog',
            iconName: 'Store',
            moduleFlagKey: 'store_marketplace',
            showInMobileBottomBar: true,
          },
          {
            id: 'store.analytics',
            path: '/magaza/satis-analitigi',
            labelKey: 'panelNav.store.overview',
            iconName: 'BarChart3',
            moduleFlagKey: 'store_marketplace',
            showInMobileBottomBar: true,
          },
          {
            id: 'store.orders',
            path: '/magaza/siparisler',
            labelKey: 'panelNav.store.orders',
            iconName: 'ClipboardList',
            moduleFlagKey: 'store_marketplace',
            showInMobileBottomBar: true,
          },
          {
            id: 'store.shipping',
            path: '/magaza/kargo-takibi',
            labelKey: 'panelNav.store.shipping',
            iconName: 'Compass',
            moduleFlagKey: 'store_marketplace',
          },
          {
            id: 'store.coupons',
            path: '/magaza/kuponlar',
            labelKey: 'panelNav.store.coupons',
            iconName: 'Tag',
            moduleFlagKey: 'store_marketplace',
          },
          {
            id: 'store.payouts',
            path: '/magaza/hakedis-odemeler',
            labelKey: 'panelNav.store.payouts',
            iconName: 'Wallet',
            moduleFlagKey: 'store_marketplace',
          },
          {
            id: 'store.settings',
            path: '/magaza/profil-ayarlari',
            labelKey: 'panelNav.store.settings',
            iconName: 'Settings',
            moduleFlagKey: 'store_marketplace',
            showInMobileBottomBar: true,
          },
        ],
      },
    ],
  },

  publisher: {
    contextKey: 'publisher',
    titleKey: 'panelShell.context.publisher',
    homePath: '/yayinci/ozet',
    supportsStudentSelector: false,
    groups: [
      {
        id: 'publisher.publishing',
        labelKey: 'panelNav.group.publishing',
        items: [
          {
            id: 'publisher.overview',
            path: '/yayinci/ozet',
            exact: true,
            labelKey: 'panelNav.publisher.overview',
            iconName: 'LayoutDashboard',
            showInMobileBottomBar: true,
          },
          {
            id: 'publisher.studio',
            path: '/yayinci/soru-studyosu',
            labelKey: 'panelNav.publisher.studio',
            iconName: 'BookMarked',
            moduleFlagKey: 'ai_question_vault',
            showInMobileBottomBar: true,
          },
          {
            id: 'publisher.drafts',
            path: '/yayinci/taslaklar',
            labelKey: 'panelNav.publisher.drafts',
            iconName: 'FileText',
            showInMobileBottomBar: true,
          },
          {
            id: 'publisher.approvals',
            path: '/yayinci/redaksiyon-onay',
            labelKey: 'panelNav.publisher.approvals',
            iconName: 'ShieldCheck',
          },
          {
            id: 'publisher.royalties',
            path: '/yayinci/hakedis-telif',
            labelKey: 'panelNav.publisher.royalties',
            iconName: 'BarChart3',
            showInMobileBottomBar: true,
          },
          {
            id: 'publisher.settings',
            path: '/yayinci/profil-ayarlari',
            labelKey: 'panelNav.publisher.settings',
            iconName: 'Settings',
          },
        ],
      },
    ],
  },

  admin: {
    contextKey: 'admin',
    titleKey: 'panelShell.context.admin',
    homePath: '/yonetici/ozet',
    supportsStudentSelector: false,
    groups: [
      {
        id: 'admin.academic',
        labelKey: 'panelNav.group.adminAcademic',
        items: [
          {
            id: 'admin.overview',
            path: '/yonetici/ozet',
            exact: true,
            labelKey: 'panelNav.admin.overview',
            iconName: 'LayoutDashboard',
            tourId: 'nav-admin-overview',
            showInMobileBottomBar: true,
          },
          {
            id: 'admin.curriculum',
            path: '/yonetici/mufredat-katalog',
            labelKey: 'panelNav.admin.curriculum',
            iconName: 'BookOpen',
            requiredStaffPermission: 'curriculum.manage',
            showInMobileBottomBar: true,
          },
          {
            id: 'admin.catalog',
            path: '/yonetici/mufredat-katalog?tab=catalog',
            labelKey: 'panelNav.admin.catalog',
            iconName: 'BookMarked',
            requiredStaffPermission: 'catalog.approve',
          },
          {
            id: 'admin.assessments',
            path: '/yonetici/dinamik-test-motoru',
            labelKey: 'panelNav.admin.assessments',
            iconName: 'Brain',
            requiredStaffPermission: 'assessments.manage',
          },
          {
            id: 'admin.ai_prompts',
            path: '/yonetici/yapay-zeka',
            labelKey: 'panelNav.admin.aiPrompts',
            iconName: 'Sparkles',
            requiredStaffPermission: 'system.manage_settings',
          },
          {
            id: 'admin.ai_rag',
            path: '/yonetici/ai-rag-yonetimi',
            labelKey: 'panelNav.admin.aiRag',
            iconName: 'Sparkles',
            requiredStaffPermission: 'system.manage_settings',
          },
        ],
      },
      {
        id: 'admin.operations_crm',
        labelKey: 'panelNav.group.adminCrm',
        items: [
          {
            id: 'admin.users',
            path: '/yonetici/kullanicilar',
            labelKey: 'panelNav.admin.users',
            iconName: 'Users',
            requiredStaffPermission: 'coaches.approve',
            showInMobileBottomBar: true,
          },
          {
            id: 'admin.orgs',
            path: '/genel-merkez/kurumlar',
            labelKey: 'panelNav.admin.orgs',
            iconName: 'Building2',
            requiredStaffPermission: 'crm.convert_to_org',
          },
          {
            id: 'admin.crm',
            path: '/yonetici/crm',
            labelKey: 'panelNav.admin.crm',
            iconName: 'Target',
            requiredStaffPermission: 'crm.manage_leads',
          },
          {
            id: 'admin.hr',
            path: '/yonetici/ik-basvurular',
            labelKey: 'panelNav.admin.hr',
            iconName: 'GraduationCap',
            requiredStaffPermission: 'hr.manage_applications',
          },
        ],
      },
      {
        id: 'admin.finance',
        labelKey: 'panelNav.group.adminFinance',
        items: [
          {
            id: 'admin.ledger',
            path: '/yonetici/ticaret-finans',
            labelKey: 'panelNav.admin.ledger',
            iconName: 'Wallet',
            requiredStaffPermission: 'finance.view_ledger',
            showInMobileBottomBar: true,
          },
          {
            id: 'admin.coupons',
            path: '/yonetici/ticaret-finans?tab=coupons',
            labelKey: 'panelNav.admin.coupons',
            iconName: 'Tag',
            requiredStaffPermission: 'finance.manage_coupons',
          },
          {
            id: 'admin.orders',
            path: '/yonetici/ticaret-finans?tab=orders',
            labelKey: 'panelNav.admin.orders',
            iconName: 'Store',
            moduleFlagKey: 'store_marketplace',
            requiredStaffPermission: 'finance.view_ledger',
          },
        ],
      },
      {
        id: 'admin.system',
        labelKey: 'panelNav.group.adminSystem',
        items: [
          {
            id: 'admin.inbox',
            path: '/yonetici/gelen-kutusu',
            labelKey: 'panelNav.admin.inbox',
            iconName: 'Inbox',
            requiredStaffPermission: 'comms.manage_templates',
          },
          {
            id: 'admin.media_i18n',
            path: '/yonetici/medya-i18n-pazarlama',
            labelKey: 'panelNav.admin.mediaI18n',
            iconName: 'FileText',
            requiredStaffPermission: 'content.manage_media_i18n',
          },
          {
            id: 'admin.rbac_modules',
            path: '/yonetici/rbac-yetkiler',
            labelKey: 'panelNav.admin.rbacModules',
            iconName: 'ShieldCheck',
            requiredStaffPermission: 'system.manage_roles',
          },
          {
            id: 'admin.settings',
            path: '/yonetici/sistem-ayarlari',
            labelKey: 'panelNav.admin.settings',
            iconName: 'Settings',
            requiredStaffPermission: 'system.manage_settings',
          },
          {
            id: 'admin.error_logs',
            path: '/yonetici/denetim-hata-loglari',
            labelKey: 'panelNav.admin.errorLogs',
            iconName: 'AlertTriangle',
            requiredStaffPermission: 'system.view_error_logs',
          },
          {
            id: 'admin.blueprint',
            path: '/yonetici/site-plani-notlar',
            labelKey: 'panelNav.admin.blueprint',
            iconName: 'SlidersHorizontal',
            requiredStaffPermission: 'system.manage_settings',
          },
        ],
      },
    ],
  },

  hq: {
    contextKey: 'hq',
    titleKey: 'panelShell.context.hq',
    homePath: '/genel-merkez/ozet',
    supportsStudentSelector: false,
    groups: [
      {
        id: 'hq.executive',
        labelKey: 'panelNav.group.hqExecutive',
        items: [
          {
            id: 'hq.overview',
            path: '/genel-merkez/ozet',
            exact: true,
            labelKey: 'panelNav.hq.overview',
            iconName: 'LayoutDashboard',
            showInMobileBottomBar: true,
          },
          {
            id: 'hq.organizations',
            path: '/genel-merkez/kurumlar',
            labelKey: 'panelNav.hq.organizations',
            iconName: 'Building2',
            showInMobileBottomBar: true,
          },
          {
            id: 'hq.finance',
            path: '/genel-merkez/finans-merkezi',
            labelKey: 'panelNav.hq.finance',
            iconName: 'Wallet',
            showInMobileBottomBar: true,
          },
          {
            id: 'hq.ai_costs',
            path: '/genel-merkez/abonelik-ai-maliyet',
            labelKey: 'panelNav.hq.aiCosts',
            iconName: 'Sparkles',
          },
          {
            id: 'hq.risk_growth',
            path: '/genel-merkez/risk-buyume',
            labelKey: 'panelNav.hq.riskGrowth',
            iconName: 'BarChart3',
            showInMobileBottomBar: true,
          },
        ],
      },
    ],
  },

  turnstile: {
    contextKey: 'turnstile',
    titleKey: 'panelShell.context.turnstile',
    homePath: '/danisma/canli-gecis',
    supportsStudentSelector: false,
    groups: [
      {
        id: 'turnstile.ops',
        labelKey: 'panelNav.group.turnstileOps',
        items: [
          {
            id: 'turnstile.live',
            path: '/danisma/canli-gecis',
            exact: true,
            labelKey: 'panelNav.turnstile.live',
            iconName: 'QrCode',
            showInMobileBottomBar: true,
          },
          {
            id: 'turnstile.attendance',
            path: '/danisma/yoklama-gecikme',
            labelKey: 'panelNav.turnstile.attendance',
            iconName: 'ClipboardList',
            showInMobileBottomBar: true,
          },
          {
            id: 'turnstile.reservations',
            path: '/danisma/rezervasyon-kontrol',
            labelKey: 'panelNav.turnstile.reservations',
            iconName: 'CalendarClock',
            showInMobileBottomBar: true,
          },
          {
            id: 'turnstile.events',
            path: '/danisma/etkinlik-bilet',
            labelKey: 'panelNav.turnstile.events',
            iconName: 'Ticket',
            showInMobileBottomBar: true,
          },
          {
            id: 'turnstile.visitors',
            path: '/danisma/ziyaretci-defteri',
            labelKey: 'panelNav.turnstile.visitors',
            iconName: 'Users',
          },
        ],
      },
    ],
  },

  demo: {
    contextKey: 'demo',
    titleKey: 'panelShell.context.demo',
    homePath: '/demo/baslat',
    supportsStudentSelector: false,
    groups: [
      {
        id: 'demo.sandbox',
        labelKey: 'panelNav.group.demoSandbox',
        items: [
          {
            id: 'demo.start',
            path: '/demo/baslat',
            exact: true,
            labelKey: 'panelNav.demo.start',
            iconName: 'Sparkles',
            showInMobileBottomBar: true,
          },
          {
            id: 'demo.upgrade',
            path: '/demo/paket-gecis',
            labelKey: 'panelNav.demo.upgrade',
            iconName: 'Award',
            showInMobileBottomBar: true,
          },
          {
            id: 'demo.student_preview',
            path: '/ogrenci/ozet',
            labelKey: 'panelNav.demo.studentPreview',
            iconName: 'GraduationCap',
            showInMobileBottomBar: true,
          },
        ],
      },
    ],
  },
};

const HQ_STAFF_ROLES: ReadonlySet<string> = new Set([
  STAFF_ROLE_IDS.SUPER_ADMIN,
  STAFF_ROLE_IDS.HQ_ADMIN,
  STAFF_ROLE_IDS.CURRICULUM_EDITOR,
  STAFF_ROLE_IDS.CRM_OPERATIONS,
  STAFF_ROLE_IDS.FINANCE_SPECIALIST,
  STAFF_ROLE_IDS.SUPPORT_MODERATOR,
]);

function normalizeCleanPath(rawPath: string): string {
  const withoutQuery = (rawPath.split('?')[0]?.split('#')[0] ?? '/').trim();
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || '/';
}

function resolveContextByActivePath(
  activePath: string | undefined,
  hasSelectedStudent: boolean
): PanelContextKey | null {
  if (!activePath) return null;
  const clean = normalizeCleanPath(activePath);
  if (clean === '/ogrenci' || clean.startsWith('/ogrenci/')) return 'student';
  if (clean === '/veli' || clean.startsWith('/veli/')) return 'parent';
  if (clean === '/koc' || clean.startsWith('/koc/')) {
    return hasSelectedStudent || clean.startsWith('/koc/ogrenciler/')
      ? 'coach_student_context'
      : 'coach_general';
  }
  if (clean === '/ogretmen' || clean.startsWith('/ogretmen/')) return 'private_tutor';
  if (clean === '/kurum' || clean.startsWith('/kurum/')) return 'institution';
  if (clean === '/kutuphane' || clean.startsWith('/kutuphane/')) return 'library';
  if (clean === '/danisma' || clean.startsWith('/danisma/')) return 'turnstile';
  if (clean === '/magaza' || clean.startsWith('/magaza/')) return 'store';
  if (clean === '/yayinci' || clean.startsWith('/yayinci/')) return 'publisher';
  if (clean === '/genel-merkez' || clean.startsWith('/genel-merkez/')) return 'hq';
  if (clean === '/yonetici' || clean.startsWith('/yonetici/')) return 'admin';
  if (clean === '/demo' || clean.startsWith('/demo/')) return 'demo';
  return null;
}

export function resolvePanelContextKey(params: {
  roleId?: string | null;
  hasSelectedStudent?: boolean;
  isSuperAdmin?: boolean;
  activePath?: string;
}): PanelContextKey {
  const cleanRole = typeof params.roleId === 'string' ? params.roleId.trim() : '';
  const hasSelectedStudent = Boolean(params.hasSelectedStudent);
  const cleanActive = params.activePath ? normalizeCleanPath(params.activePath) : '';

  if (params.isSuperAdmin === true || HQ_STAFF_ROLES.has(cleanRole)) {
    const previewContext = resolveContextByActivePath(
      params.activePath,
      hasSelectedStudent
    );
    if (previewContext) return previewContext;
    return cleanRole === STAFF_ROLE_IDS.HQ_ADMIN && params.isSuperAdmin !== true
      ? 'hq'
      : 'admin';
  }

  if (cleanRole === 'coach') {
    return hasSelectedStudent ? 'coach_student_context' : 'coach_general';
  }
  if (cleanRole === 'private_tutor') return 'private_tutor';
  if (cleanRole === 'parent') return 'parent';
  if (cleanRole === 'demo_user') {
    if (cleanActive === '/demo' || cleanActive.startsWith('/demo/')) {
      return 'demo';
    }
    return 'student';
  }
  if (cleanRole === 'student') return 'student';

  if (
    cleanRole === STAFF_ROLE_IDS.INSTITUTION_ADMIN ||
    cleanRole === STAFF_ROLE_IDS.EXAM_COORDINATOR
  ) {
    if (cleanActive === '/danisma' || cleanActive.startsWith('/danisma/')) {
      return 'turnstile';
    }
    return 'institution';
  }
  if (cleanRole === STAFF_ROLE_IDS.TURNSTILE_DESK || cleanRole === 'turnstile') {
    return 'turnstile';
  }

  if (cleanRole === 'library_admin' || cleanRole === 'library') {
    if (cleanActive === '/danisma' || cleanActive.startsWith('/danisma/')) {
      return 'turnstile';
    }
    return 'library';
  }
  if (cleanRole === 'store_admin' || cleanRole === 'store') {
    if (cleanActive === '/danisma' || cleanActive.startsWith('/danisma/')) {
      return 'turnstile';
    }
    return 'store';
  }
  if (cleanRole === 'publisher') return 'publisher';
  if (cleanRole === 'hq') return 'hq';
  if (cleanRole === 'demo') return 'demo';

  return 'student';
}

function isFeatureLockedByEntitlement(
  featureKey: string,
  ctx: PanelNavigationFilterContext,
  isSuperAdmin: boolean
): boolean {
  if (isSuperAdmin || Boolean(ctx.activeCoachOrgId)) {
    return false;
  }
  const features = ctx.entitlementFeatures;
  if (!features) {
    return false;
  }
  if (Array.isArray(features)) {
    return !features.includes(featureKey);
  }
  const map = features as Readonly<Record<string, boolean>>;
  return map[featureKey] === false;
}

export function resolveVisiblePanelNavigation(
  ctx: PanelNavigationFilterContext
): ResolvedPanelNavGroup[] {
  const isSuperAdmin = Boolean(
    ctx.isSuperAdmin || ctx.userRoleId === STAFF_ROLE_IDS.SUPER_ADMIN
  );
  const meta = PANEL_NAVIGATION_REGISTRY[ctx.contextKey];
  if (!meta) {
    return [];
  }

  const resolvedGroups: ResolvedPanelNavGroup[] = [];

  for (const group of meta.groups) {
    const resolvedItems: ResolvedPanelNavItem[] = [];

    for (const item of group.items) {
      if (item.hideWhenInstitutionalCoaching && Boolean(ctx.activeCoachOrgId)) {
        continue;
      }
      if (
        item.hideWhenStudentHasInstitutionalCoaching &&
        Boolean(ctx.selectedStudentCoachOrgId)
      ) {
        continue;
      }

      if (item.requiredStaffPermission) {
        const permitted = hasStaffPermission(
          ctx.userRoleId,
          ctx.rolePermissionsMap,
          item.requiredStaffPermission,
          isSuperAdmin
        );
        if (!permitted) {
          continue;
        }
      }

      let isMaintenancePreview = false;
      let maintenanceMessage: string | undefined;

      if (item.moduleFlagKey) {
        const effectiveFlagKey =
          item.moduleFlagKey === 'community_hub' &&
          ctx.moduleFlags?.['community_hub'] === undefined &&
          ctx.moduleFlags?.['student_community'] !== undefined
            ? 'student_community'
            : item.moduleFlagKey;

        const modEval = isModuleEnabledForUser(
          effectiveFlagKey,
          ctx.moduleFlags,
          isSuperAdmin
        );
        if (!modEval.enabled) {
          continue;
        }
        if (modEval.bypassAsAdmin) {
          isMaintenancePreview = true;
          maintenanceMessage = modEval.maintenanceMessage;
        }
      }

      const isLockedByEntitlement = item.entitlementFeatureKey
        ? isFeatureLockedByEntitlement(
            item.entitlementFeatureKey,
            ctx,
            isSuperAdmin
          )
        : false;

      resolvedItems.push({
        ...item,
        isLockedByEntitlement,
        isMaintenancePreview,
        ...(maintenanceMessage !== undefined ? { maintenanceMessage } : {}),
      });
    }

    if (resolvedItems.length > 0) {
      resolvedGroups.push({
        id: group.id,
        labelKey: group.labelKey,
        items: resolvedItems,
      });
    }
  }

  return resolvedGroups;
}

export function findPanelNavItemByPath(
  contextKey: PanelContextKey,
  pathname: string
): PanelNavItem | null {
  const meta = PANEL_NAVIGATION_REGISTRY[contextKey];
  if (!meta) {
    return null;
  }

  const normalizedPath = normalizeCleanPath(pathname);
  const allItems = meta.groups.flatMap((group) => group.items);

  for (const item of allItems) {
    if (normalizeCleanPath(item.path) === normalizedPath) {
      return item;
    }
  }

  const cleanHomePath = normalizeCleanPath(meta.homePath);
  if (normalizedPath !== '/' && cleanHomePath.startsWith(`${normalizedPath}/`)) {
    const homeItem = allItems.find(
      (item) => normalizeCleanPath(item.path) === cleanHomePath
    );
    if (homeItem) {
      return homeItem;
    }
  }

  let bestMatch: PanelNavItem | null = null;
  let bestMatchLength = -1;

  for (const item of allItems) {
    if (item.exact === true) {
      continue;
    }

    const candidatePrefixes = [
      normalizeCleanPath(item.path),
      ...(item.matchPrefixes ?? []).map((prefix) => normalizeCleanPath(prefix)),
    ];

    for (const prefix of candidatePrefixes) {
      if (
        normalizedPath === prefix ||
        normalizedPath.startsWith(`${prefix}/`)
      ) {
        if (prefix.length > bestMatchLength) {
          bestMatch = item;
          bestMatchLength = prefix.length;
        }
      }
    }
  }

  return bestMatch;
}

export function getMobileBottomBarItems(
  groups: readonly ResolvedPanelNavGroup[],
  maxItems = 4
): ResolvedPanelNavItem[] {
  const allItems = groups.flatMap((group) => group.items);
  const preferred = allItems.filter((item) => item.showInMobileBottomBar === true);
  if (preferred.length > 0) {
    return preferred.slice(0, maxItems);
  }
  return allItems.slice(0, maxItems);
}

export function shouldShowTopbarStudentSelector(
  contextKey: PanelContextKey,
  activePathname: string
): boolean {
  if (!PANEL_NAVIGATION_REGISTRY[contextKey]?.supportsStudentSelector) {
    return false;
  }
  if (contextKey !== 'coach_student_context') {
    return false;
  }
  const clean = normalizeCleanPath(activePathname);
  return clean.startsWith('/koc/ogrenciler/');
}
