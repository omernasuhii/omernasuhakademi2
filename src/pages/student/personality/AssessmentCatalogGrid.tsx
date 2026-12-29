// FILE: src/pages/student/personality/AssessmentCatalogGrid.tsx
import { Lock, PlayCircle } from 'lucide-react';
import { Badge, Button, Card, EmptyState } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AssessmentResponseDoc,
  AssessmentTemplateDoc,
} from '@/lib/types/domains/academic';

export interface AssessmentCatalogGridProps {
  templates: readonly AssessmentTemplateDoc[];
  latestResponseByTemplate: Map<string, AssessmentResponseDoc>;
  onStartTemplate: (template: AssessmentTemplateDoc) => void;
  lockedReasonByTemplate?: Readonly<Record<string, string>>;
  onUpgrade?: () => void;
}

export function AssessmentCatalogGrid({
  templates,
  latestResponseByTemplate,
  onStartTemplate,
  lockedReasonByTemplate = {},
  onUpgrade,
}: AssessmentCatalogGridProps) {
  const { t, formatNumber } = useI18nStore();

  if (templates.length === 0) {
    return (
      <EmptyState
        title={t('studentPersonality.catalogEmptyTitle')}
        description={t('studentPersonality.catalogEmptyDesc')}
      />
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {templates.map((tpl) => {
        const lastDone = latestResponseByTemplate.get(tpl.id);
        const lockReasonKey = lockedReasonByTemplate[tpl.id];
        return (
          <Card
            key={tpl.id}
            padding="md"
            className="flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <Badge tone="accent" size="sm">
                  {t(`adminAssessments.category_${tpl.category}`)}
                </Badge>
                <Badge tone="neutral" size="sm">
                  {t('studentPersonality.questionCountBadge', {
                    count: formatNumber(tpl.questions.length),
                  })}
                </Badge>
              </div>
              <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {tpl.title}
              </h3>
              {tpl.description && (
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-3">
                  {tpl.description}
                </p>
              )}
              {lastDone && (
                <p className="text-[length:var(--text-xs)] text-[var(--status-success)] font-medium">
                  {t('studentPersonality.lastSolvedLabel', {
                    result: lastDone.resultLabel ?? '—',
                  })}
                </p>
              )}
            </div>

            {lockReasonKey ? (
              <div className="space-y-2" role="note">
                <p className="flex items-center gap-1 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  {t(lockReasonKey)}
                </p>
                {onUpgrade && (
                  <Button variant="outline" size="sm" onClick={onUpgrade}>
                    {t('studentPersonality.upgradeCta')}
                  </Button>
                )}
              </div>
            ) : (
              <Button
                variant={lastDone ? 'outline' : 'primary'}
                size="sm"
                leftIcon={<PlayCircle className="h-4 w-4" />}
                onClick={() => onStartTemplate(tpl)}
              >
                {lastDone
                  ? t('studentPersonality.retakeBtn')
                  : t('studentPersonality.startBtn')}
              </Button>
            )}
          </Card>
        );
      })}
    </div>
  );
}
