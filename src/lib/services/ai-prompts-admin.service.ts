// FILE: src/lib/services/ai-prompts-admin.service.ts
import {
  AI_PROMPT_CATALOG,
  normalizeAiPromptConfigMap,
  type AiPromptConfigMap,
} from '@/lib/config/ai-prompts-catalog';
import type { FirestoreTimestamp } from '@/lib/types/primitives';
import type { AiModelPricingRule } from '@/lib/utils/hq-cost-pnl';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { AppError, errorService } from './error.service';
import { firestoreService, getActiveActorContext } from './firestore.service';
import { hqCostPnlService } from './hq-cost-pnl.service';
import { assertNoSecretKeysInConfig } from './system-settings.service';

const INLINE_SECRET_PATTERN =
  /\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,})\b/;

export interface LoadedAiPromptsWorkspace {
  prompts: AiPromptConfigMap;
  financeModels: AiModelPricingRule[];
  updatedAt: FirestoreTimestamp | null;
  updatedBy: string | null;
  isPersisted: boolean;
}

export const aiPromptsAdminService = {
  async loadWorkspace(): Promise<LoadedAiPromptsWorkspace> {
    try {
      const [systemDoc, costModelLoaded] = await Promise.all([
        firestoreService.getById('system_settings', 'system'),
        hqCostPnlService.loadCostModelConfig(),
      ]);

      const rawConfig =
        systemDoc?.config && typeof systemDoc.config === 'object'
          ? (systemDoc.config as Record<string, unknown>)
          : {};
      const hasPersisted =
        rawConfig.aiPrompts !== undefined && rawConfig.aiPrompts !== null;

      return {
        prompts: normalizeAiPromptConfigMap(rawConfig.aiPrompts),
        financeModels: costModelLoaded.config.aiModels,
        updatedAt: systemDoc?.updatedAt ?? null,
        updatedBy: systemDoc?.updatedBy ?? null,
        isPersisted: Boolean(systemDoc && hasPersisted),
      };
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? '/yonetici/yapay-zeka',
        operation: 'aiPromptsAdminService.loadWorkspace',
      });
    }
  },

  async savePromptConfigs(
    nextPrompts: AiPromptConfigMap
  ): Promise<AiPromptConfigMap> {
    const normalized = normalizeAiPromptConfigMap(nextPrompts);
    assertNoSecretKeysInConfig(normalized, 'aiPrompts');

    const nowIso = new Date().toISOString();
    const stamped = { ...normalized };
    for (const def of AI_PROMPT_CATALOG) {
      const item = stamped[def.key];
      if (INLINE_SECRET_PATTERN.test(item.systemPrompt)) {
        throw new AppError(
          'SECRET_KEY_FORBIDDEN_IN_SETTINGS',
          `"${def.title}" prompt içeriğine API anahtarı veya gizli token yazılamaz.`
        );
      }
      if (item.fallbackModel && item.fallbackModel === item.primaryModel) {
        throw new AppError(
          'VALIDATION_ERROR',
          `"${def.title}" için birincil model ile yedek model aynı olamaz.`
        );
      }
      stamped[def.key] = {
        ...item,
        updatedAtIso: nowIso,
      };
    }

    try {
      const actor = getActiveActorContext();
      const existingDoc = await firestoreService.getById(
        'system_settings',
        'system'
      );
      const existingConfig =
        existingDoc?.config && typeof existingDoc.config === 'object'
          ? (existingDoc.config as Record<string, unknown>)
          : {};

      const previousPrompts = normalizeAiPromptConfigMap(
        existingConfig.aiPrompts
      );
      const mergedConfig: Record<string, unknown> = {
        ...existingConfig,
        aiPrompts: stamped,
      };

      assertNoSecretKeysInConfig(mergedConfig, 'system.config');

      await firestoreService.setWithId(
        'system_settings',
        'system',
        {
          config: mergedConfig,
          updatedBy: actor?.uid ?? null,
        },
        { audit: false }
      );

      const diff = computeChangesDiff(
        previousPrompts as unknown as Record<string, unknown>,
        stamped as unknown as Record<string, unknown>
      );
      if (diff) {
        await auditService.record({
          orgId: null,
          performedBy: actor?.uid ?? null,
          actionType: 'settings_update',
          targetCollection: 'system_settings',
          targetDocId: 'system',
          changesDiff: diff,
        });
      }

      return stamped;
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? '/yonetici/yapay-zeka',
        operation: 'aiPromptsAdminService.savePromptConfigs',
      });
    }
  },
};
