// FILE: src/lib/services/auto-discounts.service.ts
import { SYSTEM_SETTING_IDS } from '@/lib/types/constants';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { AppError } from './error.service';
import { firestoreService, getActiveActorContext } from './firestore.service';
import {
  assertNoSecretKeysInConfig,
  DEFAULT_SETTINGS_CONFIG,
} from './system-settings.service';

export type AutoDiscountConditionType =
  | 'min_cart_amount'
  | 'min_item_count'
  | 'first_order'
  | 'bundle_pack';

export type AutoDiscountValueType = 'percentage' | 'fixed';

export type AutoDiscountScope =
  | 'all'
  | 'coaching'
  | 'course'
  | 'library'
  | 'wallet_topup';

export interface AutoDiscountRule {
  id: string;
  name: string;
  description: string;
  conditionType: AutoDiscountConditionType;
  thresholdValue: number;
  discountType: AutoDiscountValueType;
  discountValue: number;
  maxDiscountAmount: number | null;
  applicableTo: AutoDiscountScope;
  stackable: boolean;
  priority: number;
  startsAtIso: string | null;
  endsAtIso: string | null;
  isActive: boolean;
  updatedAtIso: string;
}

export interface EvaluateAutoDiscountContext {
  subtotal: number;
  itemCount: number;
  isFirstOrder: boolean;
  scope: AutoDiscountScope;
  nowIso?: string;
}

export interface AppliedAutoDiscount {
  ruleId: string;
  ruleName: string;
  discountAmount: number;
}

export interface AutoDiscountEvaluationResult {
  subtotal: number;
  totalDiscount: number;
  finalTotal: number;
  applied: AppliedAutoDiscount[];
}

function sanitizeRule(raw: unknown): AutoDiscountRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.trim() : '';
  const name = typeof r.name === 'string' ? r.name.trim() : '';
  if (!id || !name) return null;

  const conditionType =
    r.conditionType === 'min_cart_amount' ||
    r.conditionType === 'min_item_count' ||
    r.conditionType === 'first_order' ||
    r.conditionType === 'bundle_pack'
      ? r.conditionType
      : 'min_cart_amount';

  const discountType: AutoDiscountValueType =
    r.discountType === 'fixed' ? 'fixed' : 'percentage';

  const applicableTo: AutoDiscountScope =
    r.applicableTo === 'coaching' ||
    r.applicableTo === 'course' ||
    r.applicableTo === 'library' ||
    r.applicableTo === 'wallet_topup'
      ? r.applicableTo
      : 'all';

  return {
    id,
    name,
    description: typeof r.description === 'string' ? r.description.trim() : '',
    conditionType,
    thresholdValue: Math.max(0, Number(r.thresholdValue ?? 0) || 0),
    discountType,
    discountValue: Math.max(0, Number(r.discountValue ?? 0) || 0),
    maxDiscountAmount:
      r.maxDiscountAmount !== null &&
      r.maxDiscountAmount !== undefined &&
      Number(r.maxDiscountAmount) > 0
        ? Number(r.maxDiscountAmount)
        : null,
    applicableTo,
    stackable: Boolean(r.stackable),
    priority: Number.isFinite(Number(r.priority)) ? Number(r.priority) : 10,
    startsAtIso:
      typeof r.startsAtIso === 'string' && r.startsAtIso.trim()
        ? r.startsAtIso.trim()
        : null,
    endsAtIso:
      typeof r.endsAtIso === 'string' && r.endsAtIso.trim()
        ? r.endsAtIso.trim()
        : null,
    isActive: r.isActive !== false,
    updatedAtIso:
      typeof r.updatedAtIso === 'string' && r.updatedAtIso
        ? r.updatedAtIso
        : new Date().toISOString(),
  };
}

/**
 * Pure evaluator: applies active automatic discount rules to a checkout context.
 */
export function evaluateAutoDiscounts(
  rules: readonly AutoDiscountRule[],
  ctx: EvaluateAutoDiscountContext
): AutoDiscountEvaluationResult {
  const safeSubtotal = Math.max(0, Number(ctx.subtotal) || 0);
  const nowMs = ctx.nowIso ? Date.parse(ctx.nowIso) : Date.now();

  const eligible = rules
    .filter((rule) => {
      if (!rule.isActive) return false;
      if (rule.applicableTo !== 'all' && rule.applicableTo !== ctx.scope) {
        return false;
      }
      if (rule.startsAtIso && Date.parse(rule.startsAtIso) > nowMs) {
        return false;
      }
      if (rule.endsAtIso && Date.parse(rule.endsAtIso) < nowMs) {
        return false;
      }
      switch (rule.conditionType) {
        case 'min_cart_amount':
          return safeSubtotal >= rule.thresholdValue;
        case 'min_item_count':
        case 'bundle_pack':
          return ctx.itemCount >= Math.max(1, rule.thresholdValue);
        case 'first_order':
          return ctx.isFirstOrder && safeSubtotal >= rule.thresholdValue;
        default:
          return false;
      }
    })
    .sort((a, b) => a.priority - b.priority);

  let remaining = safeSubtotal;
  const applied: AppliedAutoDiscount[] = [];

  for (const rule of eligible) {
    if (remaining <= 0) break;
    let rawDiscount =
      rule.discountType === 'percentage'
        ? (remaining * Math.min(100, rule.discountValue)) / 100
        : rule.discountValue;

    if (rule.maxDiscountAmount !== null) {
      rawDiscount = Math.min(rawDiscount, rule.maxDiscountAmount);
    }

    const appliedAmount = Number(Math.min(remaining, Math.max(0, rawDiscount)).toFixed(2));
    if (appliedAmount <= 0) continue;

    applied.push({
      ruleId: rule.id,
      ruleName: rule.name,
      discountAmount: appliedAmount,
    });
    remaining = Number(Math.max(0, remaining - appliedAmount).toFixed(2));

    if (!rule.stackable) {
      break;
    }
  }

  const totalDiscount = Number((safeSubtotal - remaining).toFixed(2));
  return {
    subtotal: safeSubtotal,
    totalDiscount,
    finalTotal: remaining,
    applied,
  };
}

/**
 * Automatic Discount Rules persisted inside locked `system_settings/financial` (`config.autoDiscountRules`).
 * Zero new Firestore collections or columns required.
 */
class AutoDiscountsService {
  async listRules(): Promise<AutoDiscountRule[]> {
    const docData = await firestoreService.getById(
      'system_settings',
      SYSTEM_SETTING_IDS.FINANCIAL
    );
    const rawConfig = (docData?.config ?? {}) as Record<string, unknown>;
    const rawList = Array.isArray(rawConfig.autoDiscountRules)
      ? rawConfig.autoDiscountRules
      : [];
    return rawList
      .map(sanitizeRule)
      .filter((item): item is AutoDiscountRule => item !== null)
      .sort((a, b) => a.priority - b.priority);
  }

  private async persistRules(
    nextRules: AutoDiscountRule[],
    previousRules: AutoDiscountRule[]
  ): Promise<AutoDiscountRule[]> {
    assertNoSecretKeysInConfig(nextRules, 'config.autoDiscountRules');
    const actor = getActiveActorContext();
    const existing = await firestoreService.getById(
      'system_settings',
      SYSTEM_SETTING_IDS.FINANCIAL
    );
    const baseConfig: Record<string, unknown> = {
      ...(DEFAULT_SETTINGS_CONFIG.financial as unknown as Record<string, unknown>),
      ...((existing?.config ?? {}) as Record<string, unknown>),
      autoDiscountRules: nextRules,
    };

    await firestoreService.setWithId(
      'system_settings',
      SYSTEM_SETTING_IDS.FINANCIAL,
      {
        config: baseConfig,
        updatedBy: actor?.uid ?? null,
      },
      { audit: false }
    );

    const diff = computeChangesDiff(
      { autoDiscountRules: previousRules },
      { autoDiscountRules: nextRules }
    );

    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'settings_update',
      targetCollection: 'system_settings',
      targetDocId: SYSTEM_SETTING_IDS.FINANCIAL,
      changesDiff: diff ?? {
        autoDiscountRules: {
          from: previousRules.length,
          to: nextRules.length,
        },
      },
    });

    return nextRules.sort((a, b) => a.priority - b.priority);
  }

  async upsertRule(
    input: Omit<AutoDiscountRule, 'id' | 'updatedAtIso'> & { id?: string }
  ): Promise<AutoDiscountRule[]> {
    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new AppError(
        'VALIDATION_FAILED',
        'Otomatik indirim kural adı zorunludur.'
      );
    }
    if (input.discountValue <= 0) {
      throw new AppError(
        'VALIDATION_FAILED',
        'İndirim değeri sıfırdan büyük olmalıdır.'
      );
    }
    if (input.discountType === 'percentage' && input.discountValue > 95) {
      throw new AppError(
        'VALIDATION_FAILED',
        'Yüzdelik otomatik indirim %95 sınırını aşamaz.'
      );
    }

    const current = await this.listRules();
    const id =
      input.id?.trim() ||
      `ad_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    const nextRule: AutoDiscountRule = {
      id,
      name: cleanName,
      description: input.description.trim(),
      conditionType: input.conditionType,
      thresholdValue: Math.max(0, Number(input.thresholdValue) || 0),
      discountType: input.discountType,
      discountValue: Number(input.discountValue),
      maxDiscountAmount:
        input.maxDiscountAmount && input.maxDiscountAmount > 0
          ? Number(input.maxDiscountAmount)
          : null,
      applicableTo: input.applicableTo,
      stackable: Boolean(input.stackable),
      priority: Number.isFinite(input.priority) ? input.priority : 10,
      startsAtIso: input.startsAtIso?.trim() || null,
      endsAtIso: input.endsAtIso?.trim() || null,
      isActive: Boolean(input.isActive),
      updatedAtIso: new Date().toISOString(),
    };

    const exists = current.some((r) => r.id === id);
    const updated = exists
      ? current.map((r) => (r.id === id ? nextRule : r))
      : [...current, nextRule];

    return this.persistRules(updated, current);
  }

  async toggleRule(ruleId: string, isActive: boolean): Promise<AutoDiscountRule[]> {
    const current = await this.listRules();
    const updated = current.map((r) =>
      r.id === ruleId
        ? { ...r, isActive, updatedAtIso: new Date().toISOString() }
        : r
    );
    return this.persistRules(updated, current);
  }

  async deleteRule(ruleId: string): Promise<AutoDiscountRule[]> {
    const current = await this.listRules();
    const updated = current.filter((r) => r.id !== ruleId);
    return this.persistRules(updated, current);
  }
}

export const autoDiscountsService = new AutoDiscountsService();
