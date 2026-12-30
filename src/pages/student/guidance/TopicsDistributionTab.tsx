// FILE: src/pages/student/guidance/TopicsDistributionTab.tsx
import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { Badge, Card, EmptyState, Select } from '@/components/ui';
import { getDynamicCurriculumTopics } from '@/lib/services/dynamic-catalog.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  NormalizedCurriculumLevel,
  NormalizedCurriculumSubject,
  NormalizedCurriculumTopic,
} from '@/lib/utils/legacy-curriculum-normalizer';

export interface TopicsDistributionTabProps {
  levels: readonly NormalizedCurriculumLevel[];
  subjects: readonly NormalizedCurriculumSubject[];
  selectedLevelId: string;
  onLevelChange: (levelId: string) => void;
}

export const TopicsDistributionTab: React.FC<TopicsDistributionTabProps> = ({
  levels,
  subjects,
  selectedLevelId,
  onLevelChange,
}) => {
  const { t } = useI18nStore();
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [topics, setTopics] = useState<NormalizedCurriculumTopic[]>([]);
  const [isLoadingTopics, setIsLoadingTopics] = useState(false);

  useEffect(() => {
    const first = subjects[0]?.id ?? '';
    setSelectedSubjectId(first);
  }, [subjects]);

  useEffect(() => {
    if (!selectedSubjectId) {
      setTopics([]);
      return;
    }
    let cancelled = false;
    setIsLoadingTopics(true);
    getDynamicCurriculumTopics(selectedSubjectId)
      .then((list) => {
        if (!cancelled) setTopics(list);
      })
      .catch(() => {
        if (!cancelled) setTopics([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingTopics(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSubjectId]);

  return (
    <Card padding="md" className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Select
          label={t('studentGuidance.levelLabel')}
          value={selectedLevelId}
          onChange={(e) => onLevelChange(e.target.value)}
          options={levels.map((lvl) => ({ value: lvl.id, label: lvl.title }))}
        />
        <Select
          label={t('studentGuidance.topics.subjectLabel')}
          value={selectedSubjectId}
          onChange={(e) => setSelectedSubjectId(e.target.value)}
          options={subjects.map((sub) => ({
            value: sub.id,
            label: `${sub.title}${sub.questionCount ? ` (${sub.questionCount} soru)` : ''}`,
          }))}
        />
      </div>

      {subjects.length === 0 ? (
        <EmptyState
          title={t('studentGuidance.emptyCurriculumTitle')}
          description={t('studentGuidance.emptyCurriculumDesc')}
        />
      ) : isLoadingTopics ? (
        <div className="space-y-2">
          <div className="ui-skeleton-shimmer h-10 rounded-[var(--radius-md)]" />
          <div className="ui-skeleton-shimmer h-10 rounded-[var(--radius-md)]" />
          <div className="ui-skeleton-shimmer h-10 rounded-[var(--radius-md)]" />
        </div>
      ) : topics.length === 0 ? (
        <EmptyState
          title={t('studentGuidance.topics.emptyTopicsTitle')}
          description={t('studentGuidance.topics.emptyTopicsDesc')}
        />
      ) : (
        <div className="space-y-2">
          {topics.map((topic, idx) => {
            const rawDist = (
              topic as NormalizedCurriculumTopic & {
                yearlyQuestionDistribution?: Record<string, number>;
              }
            ).yearlyQuestionDistribution;
            const distEntries = Object.entries(rawDist ?? {})
              .filter(([, cnt]) => typeof cnt === 'number' && Number.isFinite(cnt))
              .sort((a, b) => b[0].localeCompare(a[0]));
            return (
              <div
                key={topic.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {idx + 1}. {topic.title}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {distEntries.length > 0 ? (
                    distEntries.slice(0, 5).map(([year, count]) => (
                      <Badge key={year} tone="neutral" size="sm">
                        {year}: {String(count)}
                      </Badge>
                    ))
                  ) : (
                    <Badge tone="neutral" size="sm">{t('studentGuidance.topics.activeTopicBadge')}</Badge>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
};

export default TopicsDistributionTab;
