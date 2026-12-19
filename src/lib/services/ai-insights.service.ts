// FILE: src/lib/services/ai-insights.service.ts
import { AppError } from './error.service';
import {
  callGenerateAssessmentAiInsight,
  callGenerateExamAnalysisAiSummary,
  type GenerateAssessmentAiInsightResult,
  type GenerateExamAnalysisAiSummaryResult,
  type InsightProviderMode,
} from './functions-client.service';

export type AiInsightErrorKind =
  | 'quota_exceeded'
  | 'cooldown'
  | 'items_required'
  | 'forbidden'
  | 'generic';

export interface AiInsightErrorInfo {
  kind: AiInsightErrorKind;
  code: string;
  message: string;
  remainingSeconds?: number;
}

export type {
  GenerateAssessmentAiInsightResult,
  GenerateExamAnalysisAiSummaryResult,
  InsightProviderMode,
};

export function formatCooldownWaitLabel(remainingSeconds: number): string {
  const safe = Math.max(1, Math.ceil(remainingSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  if (minutes <= 0) {
    return `${seconds} sn`;
  }
  if (seconds === 0) {
    return `${minutes} dk`;
  }
  return `${minutes} dk ${seconds} sn`;
}

export function classifyAiInsightError(
  err: unknown,
  t: (key: string, params?: Record<string, string | number>) => string
): AiInsightErrorInfo {
  if (err instanceof AppError) {
    if (err.code === 'AI_QUOTA_EXCEEDED') {
      return {
        kind: 'quota_exceeded',
        code: err.code,
        message: t('aiInsights.errorQuotaExceeded'),
      };
    }

    if (err.code === 'AI_COOLDOWN_ACTIVE') {
      const ctxSeconds = err.context?.remainingSeconds;
      const remainingSeconds =
        typeof ctxSeconds === 'number' && Number.isFinite(ctxSeconds)
          ? Math.max(1, Math.ceil(ctxSeconds))
          : 300;
      return {
        kind: 'cooldown',
        code: err.code,
        remainingSeconds,
        message: t('aiInsights.errorCooldownActive', {
          wait: formatCooldownWaitLabel(remainingSeconds),
        }),
      };
    }

    if (err.code === 'EXAM_ANALYSIS_ITEMS_REQUIRED') {
      return {
        kind: 'items_required',
        code: err.code,
        message: t('aiInsights.errorExamItemsRequired'),
      };
    }

    if (err.code === 'INSIGHT_GENERATION_FORBIDDEN') {
      return {
        kind: 'forbidden',
        code: err.code,
        message: t('aiInsights.errorForbidden'),
      };
    }

    return {
      kind: 'generic',
      code: err.code,
      message: err.message || t('aiInsights.errorGeneric'),
    };
  }

  return {
    kind: 'generic',
    code: 'UNKNOWN_AI_INSIGHT_ERROR',
    message:
      err instanceof Error && err.message
        ? err.message
        : t('aiInsights.errorGeneric'),
  };
}

export const aiInsightsService = {
  async requestExamAiSummary(
    examResultId: string,
    options?: { forceRegenerate?: boolean }
  ): Promise<GenerateExamAnalysisAiSummaryResult> {
    return callGenerateExamAnalysisAiSummary({
      examResultId,
      forceRegenerate: options?.forceRegenerate === true,
    });
  },

  async requestAssessmentAiInsight(
    responseId: string,
    options?: { forceRegenerate?: boolean }
  ): Promise<GenerateAssessmentAiInsightResult> {
    return callGenerateAssessmentAiInsight({
      responseId,
      forceRegenerate: options?.forceRegenerate === true,
    });
  },
};
