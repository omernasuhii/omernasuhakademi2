// FILE: src/components/exams/ExamErrorItemsList.tsx
import React from 'react';
import { BookmarkCheck, Trash2 } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ExamErrorItem } from '@/lib/types/domains/academic';

export interface ExamErrorItemsListProps {
  items: Record<string, ExamErrorItem>;
  subjectNameMap: ReadonlyMap<string, string>;
  topicNameMap: ReadonlyMap<string, string>;
  readOnly: boolean;
  onRemoveItem: (itemKey: string) => void;
}

export const ExamErrorItemsList: React.FC<ExamErrorItemsListProps> = ({
  items,
  subjectNameMap,
  topicNameMap,
  readOnly,
  onRemoveItem,
}) => {
  const { t } = useI18nStore();
  const entries = Object.entries(items);

  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
        {t('exams.recordedErrorsListTitle')} ({entries.length})
      </h4>

      {entries.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)] py-4 text-center border border-dashed border-[var(--border-subtle)] rounded-[var(--radius-md)]">
          {t('exams.noErrorItemsYet')}
        </p>
      ) : (
        <div className="space-y-2">
          {entries.map(([key, item]) => (
            <div
              key={key}
              className="flex items-start justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium text-[var(--text-primary)]">
                    {subjectNameMap.get(item.subjectId) ?? item.subjectId}
                  </span>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span className="text-[var(--text-secondary)]">
                    {topicNameMap.get(item.topicId) ?? item.topicId}
                  </span>
                  {item.questionNo && (
                    <span className="text-xs font-mono text-[var(--text-muted)]">
                      #{item.questionNo}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="warning" size="sm">
                    {t(`exams.reason_${item.errorReason}`)}
                  </Badge>
                  {item.questionVaultId && (
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--accent-primary)]">
                      <BookmarkCheck className="h-3.5 w-3.5" />
                      {t('exams.markedForVaultShort')}
                    </span>
                  )}
                </div>
                {item.note && (
                  <p className="text-xs text-[var(--text-muted)]">{item.note}</p>
                )}
              </div>
              {!readOnly && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('common.delete')}
                  onClick={() => onRemoveItem(key)}
                >
                  <Trash2 className="h-4 w-4 text-[var(--status-danger)]" />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
