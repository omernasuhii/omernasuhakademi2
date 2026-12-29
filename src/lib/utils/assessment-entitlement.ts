// FILE: src/lib/utils/assessment-entitlement.ts
import {
  FREE_DEFAULT_ASSESSMENT_CODES,
  SILVER_DEFAULT_ASSESSMENT_CODES,
} from '@/lib/data/assessments/focuson-assessment-meta';

export type AssessmentEntitlementTier = 'none' | 'silver' | 'gold';

export interface AssessmentEntitlementConfig {
  freeAssessmentCodes: readonly string[];
  silverAssessmentCodes: readonly string[];
}

export interface AssessmentEntitlementInput {
  tier: AssessmentEntitlementTier;
  hasInstitutionalAccess: boolean;
  isDemo: boolean;
  config?: Partial<AssessmentEntitlementConfig>;
}

export type AssessmentLockReason = 'tier_required_silver' | 'tier_required_gold';

export interface AssessmentAccessDecision {
  unlocked: boolean;
  lockReason: AssessmentLockReason | null;
}

export interface AssessmentTemplateRef {
  code: string;
  category: string;
}

export function resolveAssessmentAccess(
  template: AssessmentTemplateRef,
  input: AssessmentEntitlementInput
): AssessmentAccessDecision {
  const free =
    input.config?.freeAssessmentCodes ?? FREE_DEFAULT_ASSESSMENT_CODES;
  const silver =
    input.config?.silverAssessmentCodes ?? SILVER_DEFAULT_ASSESSMENT_CODES;

  if (template.category === 'caba' || free.includes(template.code)) {
    return { unlocked: true, lockReason: null };
  }
  if (input.isDemo || input.hasInstitutionalAccess || input.tier === 'gold') {
    return { unlocked: true, lockReason: null };
  }
  if (input.tier === 'silver' && silver.includes(template.code)) {
    return { unlocked: true, lockReason: null };
  }
  return {
    unlocked: false,
    lockReason:
      input.tier === 'silver' ? 'tier_required_gold' : 'tier_required_silver',
  };
}
