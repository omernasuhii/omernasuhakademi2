// FILE: src/pages/coach/student/components/CoachBookCard.tsx
import React from 'react';
import { CheckCircle2, Layers } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { EnrichedStudentBook } from '@/lib/services/student-books.service';

export interface CoachBookCardProps {
  item: EnrichedStudentBook;
  subjectName?: string;
  onOpenTopics: (item: EnrichedStudentBook) => void;
}

export const CoachBookCard: React.FC<CoachBookCardProps> = ({
  item,
  subjectName,
  onOpenTopics,
}) => {
  const { t } = useI18nStore();
  const isCatalog = Boolean(item.resource);

  return (
    <Card className="p-4 flex flex-col justify-between gap-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={isCatalog ? 'accent' : 'neutral'}>
              {isCatalog
                ? t('coachStudentBooks.catalogSourceBadge')
                : t('coachStudentBooks.manualSourceBadge')}
            </Badge>
            {subjectName && <Badge tone="neutral">{subjectName}</Badge>}
          </div>
          {item.isCompleted && (
            <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
          )}
        </div>
        <h3 className="text-sm font-bold text-[var(--text-primary)]">
          {item.title}
        </h3>
      </div>

      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="text-[var(--text-muted)]">
              {item.solvedQuestions}
              {item.totalQuestions > 0 ? ` / ${item.totalQuestions}` : ''}{' '}
              {t('academic.questionsUnit')}
            </span>
            <span className="font-semibold text-[var(--text-primary)]">
              %{item.completionPercentage}
            </span>
          </div>
          <progress
            value={Math.min(100, item.completionPercentage)}
            max={100}
            aria-label={item.title}
            className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)] accent-[var(--accent-primary)]"
          />
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="w-full"
          onClick={() => onOpenTopics(item)}
        >
          <Layers className="h-3.5 w-3.5 mr-1.5" />
          {t('coachStudentBooks.manageTopicsBtn')}
        </Button>
      </div>
    </Card>
  );
};
