// FILE: src/lib/services/demo-sandbox.service.ts
import type { PanelKey } from '@/lib/config/blueprint/types';
import { authStore } from '@/lib/stores/auth.store';
import { contextStore, PANEL_DEFAULT_ROLE_MAP } from '@/lib/stores/context.store';
import { ROLE_IDS, type RoleId } from '@/lib/types/constants';
import type {
  CouponDoc,
  SubscriptionDoc,
} from '@/lib/types/domains/commerce';
import type {
  OrganizationDoc,
  RbacRoleDoc,
} from '@/lib/types/domains/identity';
import { AppError } from './error.service';
import { firestoreService, getActiveActorContext } from './firestore.service';
import {
  DEFAULT_SETTINGS_CONFIG,
  type FinancialConfigPayload,
} from './system-settings.service';

export type DemoPersonaKey = 'student' | 'coach' | 'institution';

export interface DemoPersonaOption {
  key: DemoPersonaKey;
  panelKey: PanelKey;
  roleId: RoleId;
  landingRoute: string;
  titleKey: string;
  descriptionKey: string;
  highlightFeatureKeys: string[];
  roleDoc: RbacRoleDoc | null;
}

export interface DemoUpgradePlanOption {
  planCode: string;
  leadType: 'student_coaching' | 'private_tutor' | 'organization';
  titleKey: string;
  subtitleKey: string;
  basePriceTry: number;
  billingCycleLabelKey: string;
  featureKeys: string[];
  recommended?: boolean;
}

export interface CouponValidationResult {
  valid: boolean;
  coupon: CouponDoc | null;
  discountAmountTry: number;
  finalPriceTry: number;
  reasonKey: string;
}

export interface SubmitDemoConversionInput {
  selectedPlanCode: string;
  leadType: 'student_coaching' | 'private_tutor' | 'organization';
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string;
  gradeOrOrgInfo: string;
  couponCode?: string | null;
  notes?: string | null;
}

export interface DemoConversionResult {
  leadId: string;
  estimatedValue: number;
  appliedCouponCode: string | null;
}

export const DEMO_TRACKABLE_FEATURES = [
  'student_overview',
  'student_weekly_plan',
  'student_exams',
  'student_assessments',
  'coach_portal',
  'institution_portal',
] as const;

const STORAGE_EXPLORED_PREFIX = 'ona_demo_explored_';
const STORAGE_ACTIVE_PERSONA_PREFIX = 'ona_demo_persona_';

const PERSONA_DEFS: ReadonlyArray<{
  key: DemoPersonaKey;
  panelKey: PanelKey;
  roleId: RoleId;
  landingRoute: string;
  titleKey: string;
  descriptionKey: string;
  highlightFeatureKeys: string[];
}> = [
  {
    key: 'student',
    panelKey: 'student',
    roleId: ROLE_IDS.STUDENT,
    landingRoute: '/ogrenci/ozet',
    titleKey: 'demo.personaStudentTitle',
    descriptionKey: 'demo.personaStudentDesc',
    highlightFeatureKeys: [
      'demo.featureWeeklyProgram',
      'demo.featureExamAnalysis',
      'demo.featurePersonalityTests',
    ],
  },
  {
    key: 'coach',
    panelKey: 'coach',
    roleId: ROLE_IDS.COACH,
    landingRoute: '/koc/ozet',
    titleKey: 'demo.personaCoachTitle',
    descriptionKey: 'demo.personaCoachDesc',
    highlightFeatureKeys: [
      'demo.featureCoachWorkspace',
      'demo.featureRiskSignals',
      'demo.featureResourceAssign',
    ],
  },
  {
    key: 'institution',
    panelKey: 'institution',
    roleId: ROLE_IDS.INSTITUTION_ADMIN,
    landingRoute: '/kurum/ozet',
    titleKey: 'demo.personaInstitutionTitle',
    descriptionKey: 'demo.personaInstitutionDesc',
    highlightFeatureKeys: [
      'demo.featureInstitutionOps',
      'demo.featureBranchClasses',
      'demo.featureTurnstileAttendance',
    ],
  },
];

function getStorageKey(prefix: string, uid: string | null | undefined): string {
  return `${prefix}${uid || 'anonymous'}`;
}

function toMillis(ts: unknown): number {
  if (
    ts &&
    typeof ts === 'object' &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

class DemoSandboxService {
  getExploredFeatures(uid?: string | null): string[] {
    if (typeof window === 'undefined') return [];
    const targetUid = uid ?? authStore.getState().firebaseUser?.uid ?? null;
    try {
      const raw = window.localStorage.getItem(
        getStorageKey(STORAGE_EXPLORED_PREFIX, targetUid)
      );
      if (!raw) return ['student_overview'];
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is string => typeof x === 'string');
      }
      return ['student_overview'];
    } catch {
      return ['student_overview'];
    }
  }

  markFeatureExplored(featureKey: string, uid?: string | null): string[] {
    const current = this.getExploredFeatures(uid);
    if (current.includes(featureKey)) {
      return current;
    }
    const next = [...current, featureKey];
    if (typeof window !== 'undefined') {
      const targetUid = uid ?? authStore.getState().firebaseUser?.uid ?? null;
      try {
        window.localStorage.setItem(
          getStorageKey(STORAGE_EXPLORED_PREFIX, targetUid),
          JSON.stringify(next)
        );
      } catch {
        // Storage quota ignored cleanly
      }
    }
    return next;
  }

  computeExploredFeaturesPercent(uid?: string | null): number {
    const explored = this.getExploredFeatures(uid);
    const hitCount = DEMO_TRACKABLE_FEATURES.filter((f) =>
      explored.includes(f)
    ).length;
    return Math.round((hitCount / DEMO_TRACKABLE_FEATURES.length) * 100);
  }

  getActivePersonaKey(uid?: string | null): DemoPersonaKey {
    if (typeof window !== 'undefined') {
      const targetUid = uid ?? authStore.getState().firebaseUser?.uid ?? null;
      try {
        const stored = window.localStorage.getItem(
          getStorageKey(STORAGE_ACTIVE_PERSONA_PREFIX, targetUid)
        );
        if (
          stored === 'student' ||
          stored === 'coach' ||
          stored === 'institution'
        ) {
          return stored;
        }
      } catch {
        // Ignore storage read failure
      }
    }
    const activePanel = contextStore.getState().activePanelKey;
    if (activePanel === 'coach') return 'coach';
    if (activePanel === 'institution') return 'institution';
    return 'student';
  }

  async loadSandboxOverview(): Promise<{
    personas: DemoPersonaOption[];
    sampleOrgs: OrganizationDoc[];
    demoRoleDoc: RbacRoleDoc | null;
  }> {
    const [rolesRes, orgsRes] = await Promise.all([
      firestoreService
        .getPaginated('rbac_roles', {
          where: [{ field: 'isActive', op: '==', value: true }],
          limit: 20,
        })
        .catch(() => ({ items: [] as RbacRoleDoc[] })),
      firestoreService
        .getPaginated('organizations', {
          where: [
            { field: 'status', op: '==', value: 'active' },
            { field: 'isDiscoverable', op: '==', value: true },
          ],
          limit: 10,
        })
        .catch(() => ({ items: [] as OrganizationDoc[] })),
    ]);

    const roleMap = new Map<string, RbacRoleDoc>();
    for (const r of rolesRes.items) {
      roleMap.set(r.id, r);
    }

    const personas: DemoPersonaOption[] = PERSONA_DEFS.map((def) => ({
      ...def,
      roleDoc: roleMap.get(def.roleId) ?? null,
    }));

    return {
      personas,
      sampleOrgs: orgsRes.items,
      demoRoleDoc: roleMap.get(ROLE_IDS.DEMO_USER) ?? null,
    };
  }

  async switchDemoPersona(
    personaKey: DemoPersonaKey,
    orgId?: string | null
  ): Promise<{ landingRoute: string }> {
    const def = PERSONA_DEFS.find((p) => p.key === personaKey) ?? PERSONA_DEFS[0];
    const authState = authStore.getState();
    const uid = authState.firebaseUser?.uid ?? null;

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          getStorageKey(STORAGE_ACTIVE_PERSONA_PREFIX, uid),
          def.key
        );
      } catch {
        // Ignore
      }
    }

    if (def.key === 'student') {
      this.markFeatureExplored('student_overview', uid);
    } else if (def.key === 'coach') {
      this.markFeatureExplored('coach_portal', uid);
    } else if (def.key === 'institution') {
      this.markFeatureExplored('institution_portal', uid);
    }

    if (authState.claims.isSuperAdmin) {
      await contextStore.switchContext({
        panelKey: def.panelKey,
        roleId: PANEL_DEFAULT_ROLE_MAP[def.panelKey],
        orgId: orgId ?? null,
      });
    } else {
      const matchingContext = contextStore
        .getState()
        .availableContexts.find((ctx) => ctx.panelKey === def.panelKey);
      if (matchingContext) {
        await contextStore.switchContext({
          panelKey: matchingContext.panelKey,
          roleId: matchingContext.roleId,
          orgId: matchingContext.orgId,
        });
      }
    }

    return { landingRoute: def.landingRoute };
  }

  async loadUpgradeOptions(): Promise<{
    plans: DemoUpgradePlanOption[];
    activeSubscriptions: SubscriptionDoc[];
    activeCoupons: CouponDoc[];
    existingLeadCount: number;
  }> {
    const actor = getActiveActorContext();

    const [financialDoc, subsRes, couponsRes, existingLeadsRes] =
      await Promise.all([
        firestoreService
          .getById('system_settings', 'financial')
          .catch(() => null),
        actor?.uid
          ? firestoreService
              .getPaginated('subscriptions', {
                where: [{ field: 'userId', op: '==', value: actor.uid }],
                limit: 10,
              })
              .catch(() => ({ items: [] as SubscriptionDoc[] }))
          : Promise.resolve({ items: [] as SubscriptionDoc[] }),
        firestoreService
          .getPaginated('coupons', {
            where: [{ field: 'isActive', op: '==', value: true }],
            limit: 15,
          })
          .catch(() => ({ items: [] as CouponDoc[] })),
        actor?.uid
          ? firestoreService
              .getPaginated('crm_leads', {
                where: [{ field: 'convertedUserId', op: '==', value: actor.uid }],
                limit: 5,
              })
              .catch(() => ({ items: [] }))
          : Promise.resolve({ items: [] }),
      ]);

    const financialCfg = (financialDoc?.config ??
      DEFAULT_SETTINGS_CONFIG.financial) as Partial<FinancialConfigPayload>;
    const coachPrice =
      financialCfg.coachPrepaid28dPerStudent ??
      DEFAULT_SETTINGS_CONFIG.financial.coachPrepaid28dPerStudent;
    const tutorPrice =
      financialCfg.quotaPackages?.tutor_10 ??
      DEFAULT_SETTINGS_CONFIG.financial.quotaPackages.tutor_10;
    const institutionPrice =
      financialCfg.quotaPackages?.institution_100 ??
      DEFAULT_SETTINGS_CONFIG.financial.quotaPackages.institution_100;

    const plans: DemoUpgradePlanOption[] = [
      {
        planCode: 'prepaid_coach_28d',
        leadType: 'student_coaching',
        titleKey: 'demo.planCoach28dTitle',
        subtitleKey: 'demo.planCoach28dSubtitle',
        basePriceTry: coachPrice,
        billingCycleLabelKey: 'demo.cycle28d',
        featureKeys: [
          'demo.planFeatWeeklyProgram',
          'demo.planFeatExamAi',
          'demo.planFeatParentSync',
        ],
        recommended: true,
      },
      {
        planCode: 'tutor_10',
        leadType: 'private_tutor',
        titleKey: 'demo.planTutor10Title',
        subtitleKey: 'demo.planTutor10Subtitle',
        basePriceTry: tutorPrice,
        billingCycleLabelKey: 'demo.cycleMonthly',
        featureKeys: [
          'demo.planFeat10Students',
          'demo.planFeatQuestionVault',
          'demo.planFeatLedger',
        ],
      },
      {
        planCode: 'institution_100',
        leadType: 'organization',
        titleKey: 'demo.planInstitution100Title',
        subtitleKey: 'demo.planInstitution100Subtitle',
        basePriceTry: institutionPrice,
        billingCycleLabelKey: 'demo.cycleMonthly',
        featureKeys: [
          'demo.planFeat100Students',
          'demo.planFeatMultiBranch',
          'demo.planFeatTurnstileHq',
        ],
      },
    ];

    return {
      plans,
      activeSubscriptions: subsRes.items,
      activeCoupons: couponsRes.items,
      existingLeadCount: existingLeadsRes.items.length,
    };
  }

  evaluateCouponAgainstPlan(
    rawCode: string,
    basePriceTry: number,
    coupons: readonly CouponDoc[]
  ): CouponValidationResult {
    const normalized = rawCode.trim().toUpperCase();
    if (!normalized) {
      return {
        valid: false,
        coupon: null,
        discountAmountTry: 0,
        finalPriceTry: basePriceTry,
        reasonKey: 'demo.couponEmpty',
      };
    }

    const found = coupons.find((c) => c.code.trim().toUpperCase() === normalized);
    if (!found || !found.isActive) {
      return {
        valid: false,
        coupon: null,
        discountAmountTry: 0,
        finalPriceTry: basePriceTry,
        reasonKey: 'demo.couponNotFound',
      };
    }

    const nowMs = Date.now();
    const startsMs = toMillis(found.startsAt);
    const endsMs = toMillis(found.endsAt);

    if (startsMs > 0 && nowMs < startsMs) {
      return {
        valid: false,
        coupon: found,
        discountAmountTry: 0,
        finalPriceTry: basePriceTry,
        reasonKey: 'demo.couponNotStarted',
      };
    }
    if (endsMs > 0 && nowMs > endsMs) {
      return {
        valid: false,
        coupon: found,
        discountAmountTry: 0,
        finalPriceTry: basePriceTry,
        reasonKey: 'demo.couponExpired',
      };
    }
    if (found.maxUsage !== null && found.currentUsage >= found.maxUsage) {
      return {
        valid: false,
        coupon: found,
        discountAmountTry: 0,
        finalPriceTry: basePriceTry,
        reasonKey: 'demo.couponLimitReached',
      };
    }

    let discountAmountTry = 0;
    if (found.discountType === 'percent') {
      discountAmountTry = Math.round(
        (basePriceTry * Math.min(100, Math.max(0, found.discountValue))) / 100
      );
    } else {
      discountAmountTry = Math.min(
        basePriceTry,
        Math.max(0, Math.round(found.discountValue))
      );
    }

    return {
      valid: true,
      coupon: found,
      discountAmountTry,
      finalPriceTry: Math.max(0, basePriceTry - discountAmountTry),
      reasonKey: 'demo.couponApplied',
    };
  }

  async submitConversionLead(
    input: SubmitDemoConversionInput,
    basePriceTry: number,
    coupons: readonly CouponDoc[]
  ): Promise<DemoConversionResult> {
    const actor = getActiveActorContext();
    if (!actor?.uid) {
      throw new AppError(
        'UNAUTHENTICATED',
        'Geçiş talebi oluşturmak için oturum açmanız gerekmektedir.'
      );
    }

    const cleanFirstName = input.firstName.trim();
    const cleanPhone = input.phone.trim();
    const cleanEmail = input.email.trim();
    if (!cleanFirstName || (!cleanPhone && !cleanEmail)) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Ad soyad ve en az bir iletişim bilgisi (telefon veya e-posta) zorunludur.'
      );
    }

    let finalPrice = basePriceTry;
    let appliedCouponCode: string | null = null;
    if (input.couponCode && input.couponCode.trim()) {
      const couponCheck = this.evaluateCouponAgainstPlan(
        input.couponCode,
        basePriceTry,
        coupons
      );
      if (couponCheck.valid && couponCheck.coupon) {
        finalPrice = couponCheck.finalPriceTry;
        appliedCouponCode = couponCheck.coupon.code;
      }
    }

    const leadId = await firestoreService.create(
      'crm_leads',
      {
        orgId: null,
        pipelineId: null,
        stageId: null,
        sourceFormId: null,
        convertedUserId: actor.uid,
        assignedToUserId: null,
        leadType: input.leadType,
        firstName: cleanFirstName,
        lastName: input.lastName.trim() || null,
        email: cleanEmail || null,
        phone: cleanPhone || null,
        city: input.city.trim() || null,
        gradeOrOrgInfo: input.gradeOrOrgInfo.trim() || null,
        sourceChannel: 'demo_conversion',
        estimatedValue: finalPrice,
        leadScore: 85,
        tags: ['demo_upgrade', input.selectedPlanCode],
        customFields: {
          selectedPlanCode: input.selectedPlanCode,
          appliedCouponCode,
          notes: input.notes?.trim() || null,
        },
        nextFollowUpAt: null,
        lastContactedAt: null,
        meetings: [],
        status: 'new',
        lostReason: null,
      },
      { audit: false }
    );

    return {
      leadId,
      estimatedValue: finalPrice,
      appliedCouponCode,
    };
  }
}

export const demoSandboxService = new DemoSandboxService();
