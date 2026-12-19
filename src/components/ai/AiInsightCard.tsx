// FILE: src/components/ai/AiInsightCard.tsx
import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Clock,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  SkeletonLoader,
} from '@/components/ui';
import {
  classifyAiInsightError,
  type AiInsightErrorInfo,
  type InsightProviderMode,
} from '@/lib/services/ai-insights.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface AiInsightCardProps {
  title: string;
  content: string | null;
  canGenerate: boolean;
  disabledReason?: string | null;
  isGenerating: boolean;
  providerMode?: InsightProviderMode | null;
  onGenerate: (forceRegenerate: boolean) => Promise<void>;
  quotaLinkPath?: string;
  onNavigate?: (path: string) => void;
  emptyDescription?: string;
}

interface ParsedInsightLine {
  key: string;
  kind: 'heading' | 'bullet' | 'paragraph';
  text: string;
}

function parseSafeInsightLines(raw: string): ParsedInsightLine[] {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  return lines.map((line, idx) => {
    const cleanText = line.replace(/^\*\*|\*\*$/g, '').trim();
    const isNumberedHeading = /^\d+\.\s+.{3,90}$/.test(cleanText);
    const isHashHeading = /^#{1,3}\s+/.test(cleanText);
    if (isNumberedHeading || isHashHeading) {
      return {
        key: `h_${idx}`,
        kind: 'heading',
        text: cleanText.replace(/^#{1,3}\s+/, '').replace(/\*\*/g, ''),
      };
    }

    if (/^[-•*]\s+/.test(cleanText)) {
      return {
        key: `b_${idx}`,
        kind: 'bullet',
        text: cleanText.replace(/^[-•*]\s+/, '').replace(/\*\*/g, ''),
      };
    }

    return {
      key: `p_${idx}`,
      kind: 'paragraph',
      text: cleanText.replace(/\*\*/g, ''),
    };
  });
}

function getProviderBadgeProps(
  mode: InsightProviderMode | null | undefined,
  t: (key: string) => string
): { label: string; tone: 'success' | 'warning' | 'info' } | null {
  if (mode === 'live_gemini') {
    return { label: t('aiInsights.providerLive'), tone: 'success' };
  }
  if (mode === 'emulator_stub') {
    return { label: t('aiInsights.providerStub'), tone: 'warning' };
  }
  if (mode === 'cached') {
    return { label: t('aiInsights.providerCached'), tone: 'info' };
  }
  return null;
}

export const AiInsightCard: React.FC<AiInsightCardProps> = ({
  title,
  content,
  canGenerate,
  disabledReason = null,
  isGenerating,
  providerMode = null,
  onGenerate,
  quotaLinkPath = '/ogrenci/abonelikler',
  onNavigate,
  emptyDescription,
}) => {
  const { t } = useI18nStore();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cardError, setCardError] = useState<AiInsightErrorInfo | null>(null);

  const trimmedContent = content?.trim() ?? '';
  const hasContent = trimmedContent.length > 0;
  const parsedLines = useMemo(
    () => (hasContent ? parseSafeInsightLines(trimmedContent) : []),
    [hasContent, trimmedContent]
  );

  const providerBadge = getProviderBadgeProps(providerMode, t);

  const handleTrigger = async (forceRegenerate: boolean) => {
    if (isGenerating || !canGenerate) return;
    setCardError(null);
    try {
      await onGenerate(forceRegenerate);
      setConfirmOpen(false);
    } catch (err) {
      setCardError(classifyAiInsightError(err, t));
      setConfirmOpen(false);
    }
  };

  const handleOpenQuotaRoute = () => {
    if (onNavigate) {
      onNavigate(quotaLinkPath);
      return;
    }
    window.history.pushState(null, '', quotaLinkPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <Card
      padding="md"
      className="space-y-3 border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles
            className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
            aria-hidden="true"
          />
          <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
            {title}
          </h4>
        </div>

        <div className="flex items-center gap-2">
          {providerBadge && (
            <Badge tone={providerBadge.tone} size="sm">
              {providerBadge.label}
            </Badge>
          )}
          {hasContent && canGenerate && (
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              disabled={isGenerating || Boolean(disabledReason)}
              onClick={() => setConfirmOpen(true)}
            >
              {t('aiInsights.regenerateBtn')}
            </Button>
          )}
        </div>
      </div>

      {isGenerating ? (
        <div className="space-y-2 py-1" role="status" aria-busy="true">
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('aiInsights.generatingHint')}
          </p>
          <SkeletonLoader variant="list" count={2} />
        </div>
      ) : hasContent ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3.5 space-y-2 break-words">
          {parsedLines.map((item) => {
            if (item.kind === 'heading') {
              return (
                <p
                  key={item.key}
                  className="pt-1.5 first:pt-0 text-[length:var(--text-xs)] font-bold uppercase tracking-wide text-[var(--accent-primary)]"
                >
                  {item.text}
                </p>
              );
            }
            if (item.kind === 'bullet') {
              return (
                <div
                  key={item.key}
                  className="flex items-start gap-2 text-[length:var(--text-sm)] text-[var(--text-primary)] leading-relaxed"
                >
                  <span
                    className="mt-2 h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)] shrink-0"
                    aria-hidden="true"
                  />
                  <span>{item.text}</span>
                </div>
              );
            }
            return (
              <p
                key={item.key}
                className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed"
              >
                {item.text}
              </p>
            );
          })}
        </div>
      ) : (
        <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-4 space-y-3">
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
            {emptyDescription || t('aiInsights.emptyDescription')}
          </p>

          {disabledReason && canGenerate && (
            <div className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] px-3 py-2 text-[length:var(--text-xs)] text-[var(--text-primary)]">
              <AlertCircle
                className="h-4 w-4 text-[var(--status-warning)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{disabledReason}</span>
            </div>
          )}

          {canGenerate && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                leftIcon={<Sparkles className="h-3.5 w-3.5" />}
                loading={isGenerating}
                disabled={isGenerating || Boolean(disabledReason)}
                onClick={() => void handleTrigger(false)}
              >
                {t('aiInsights.generateBtn')}
              </Button>
            </div>
          )}
        </div>
      )}

      {cardError && (
        <div
          role="alert"
          className={`rounded-[var(--radius-md)] border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[length:var(--text-xs)] ${
            cardError.kind === 'cooldown'
              ? 'border-[var(--status-warning)] bg-[var(--status-warning-soft)] text-[var(--text-primary)]'
              : 'border-[var(--status-danger)] bg-[var(--status-danger-soft)] text-[var(--text-primary)]'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {cardError.kind === 'cooldown' ? (
              <Clock
                className="h-4 w-4 text-[var(--status-warning)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
            ) : (
              <AlertCircle
                className="h-4 w-4 text-[var(--status-danger)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
            )}
            <span className="leading-relaxed">{cardError.message}</span>
          </div>

          {cardError.kind === 'quota_exceeded' && (
            <Button
              size="sm"
              variant="secondary"
              rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
              onClick={handleOpenQuotaRoute}
            >
              {t('aiInsights.goToSubscriptionsCta')}
            </Button>
          )}
        </div>
      )}

      <ConfirmModal
        open={confirmOpen}
        onClose={() => {
          if (!isGenerating) setConfirmOpen(false);
        }}
        onConfirm={() => void handleTrigger(true)}
        title={t('aiInsights.confirmRegenerateTitle')}
        description={t('aiInsights.confirmRegenerateDesc')}
        confirmLabel={t('aiInsights.confirmRegenerateCta')}
        cancelLabel={t('common.cancel')}
        isSubmitting={isGenerating}
        tone="primary"
      />
    </Card>
  );
};
