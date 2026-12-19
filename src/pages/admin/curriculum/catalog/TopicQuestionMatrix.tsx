// FILE: src/pages/admin/curriculum/catalog/TopicQuestionMatrix.tsx
import { useEffect, useMemo, useState } from 'react';
import { CheckSquare, Search, Square } from 'lucide-react';
import {
  Button,
  EmptyState,
  Input,
  SkeletonLoader,
} from '@/components/ui';
import {
  calculateTotalQuestions,
  curriculumService,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CurriculumTopicDoc } from '@/lib/types/domains/academic';

export interface TopicQuestionMatrixProps {
  levelId: string;
  subjectId: string;
  coveredTopicIds: readonly string[];
  topicQuestionCounts: Record<string, number>;
  onChange: (
    nextTopicIds: string[],
    nextCounts: Record<string, number>
  ) => void;
}

export function TopicQuestionMatrix({
  levelId,
  subjectId,
  coveredTopicIds,
  topicQuestionCounts,
  onChange,
}: TopicQuestionMatrixProps) {
  const { t, formatNumber } = useI18nStore();
  const [topics, setTopics] = useState<CurriculumTopicDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!levelId || !subjectId) {
      setTopics([]);
      return;
    }

    const loadTopics = async () => {
      setLoading(true);
      try {
        const res = await curriculumService.listTopicsPaginated({
          levelId,
          subjectId,
          activeOnly: true,
          limit: 100,
        });
        if (!cancelled) {
          setTopics(res.items);
        }
      } catch {
        if (!cancelled) {
          setTopics([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadTopics();
    return () => {
      cancelled = true;
    };
  }, [levelId, subjectId]);

  const selectedSet = useMemo(
    () => new Set(coveredTopicIds),
    [coveredTopicIds]
  );

  const filteredTopics = useMemo(() => {
    const clean = searchText.trim().toLowerCase();
    if (!clean) return topics;
    return topics.filter(
      (topic) =>
        topic.name.toLowerCase().includes(clean) ||
        topic.id.toLowerCase().includes(clean)
    );
  }, [topics, searchText]);

  const totalQuestions = useMemo(
    () => calculateTotalQuestions(topicQuestionCounts),
    [topicQuestionCounts]
  );

  const coveragePercent = useMemo(() => {
    if (topics.length === 0) return 0;
    const matched = topics.filter((tItem) => selectedSet.has(tItem.id)).length;
    return Math.round((matched / topics.length) * 100);
  }, [topics, selectedSet]);

  const handleToggleTopic = (topicId: string) => {
    const nextCounts = { ...topicQuestionCounts };
    if (selectedSet.has(topicId)) {
      const nextIds = coveredTopicIds.filter((id) => id !== topicId);
      delete nextCounts[topicId];
      onChange(nextIds, nextCounts);
    } else {
      const nextIds = [...coveredTopicIds, topicId];
      if (nextCounts[topicId] === undefined) {
        nextCounts[topicId] = 0;
      }
      onChange(nextIds, nextCounts);
    }
  };

  const handleCountChange = (topicId: string, rawVal: string) => {
    const parsed = rawVal.trim() === '' ? 0 : Math.max(0, Math.round(Number(rawVal) || 0));
    const nextIds = selectedSet.has(topicId)
      ? [...coveredTopicIds]
      : [...coveredTopicIds, topicId];
    onChange(nextIds, {
      ...topicQuestionCounts,
      [topicId]: parsed,
    });
  };

  const handleSelectAll = () => {
    const nextIds = Array.from(
      new Set([...coveredTopicIds, ...topics.map((item) => item.id)])
    );
    const nextCounts = { ...topicQuestionCounts };
    for (const item of topics) {
      if (nextCounts[item.id] === undefined) {
        nextCounts[item.id] = 0;
      }
    }
    onChange(nextIds, nextCounts);
  };

  const handleClearAll = () => {
    onChange([], {});
  };

  if (!levelId || !subjectId) {
    return (
      <EmptyState
        title={t('adminCatalog.matrixSelectLevelSubjectTitle')}
        description={t('adminCatalog.matrixSelectLevelSubjectDesc')}
      />
    );
  }

  if (loading) {
    return <SkeletonLoader variant="list" count={4} />;
  }

  if (topics.length === 0) {
    return (
      <EmptyState
        title={t('adminCurriculum.topicsEmptyTitle')}
        description={t('adminCatalog.matrixNoTopicsDesc')}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)]">
          <div className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {t('adminCatalog.matrixSelectedTopicsLabel')}
          </div>
          <div className="text-[length:var(--text-lg)] font-bold tabular-nums text-[var(--text-primary)]">
            {formatNumber(coveredTopicIds.length)} / {formatNumber(topics.length)}
          </div>
        </div>
        <div className="p-3 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] border border-[var(--border-subtle)]">
          <div className="text-[length:var(--text-xs)] text-[var(--accent-primary)]">
            {t('adminCatalog.matrixTotalQuestionsLabel')}
          </div>
          <div className="text-[length:var(--text-lg)] font-bold tabular-nums text-[var(--accent-primary)]">
            {formatNumber(totalQuestions)}
          </div>
        </div>
        <div className="p-3 rounded-[var(--radius-md)] bg-[var(--status-success-soft)] border border-[var(--border-subtle)]">
          <div className="text-[length:var(--text-xs)] text-[var(--status-success)]">
            {t('adminCatalog.matrixCoverageRateLabel')}
          </div>
          <div className="text-[length:var(--text-lg)] font-bold tabular-nums text-[var(--status-success)]">
            %{coveragePercent}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex-1 min-w-[200px]">
          <Input
            placeholder={t('adminCatalog.matrixSearchPlaceholder')}
            leftAddon={<Search className="h-4 w-4" aria-hidden="true" />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSelectAll}
          >
            {t('adminCatalog.matrixSelectAllCta')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleClearAll}
          >
            {t('adminCatalog.matrixClearAllCta')}
          </Button>
        </div>
      </div>

      <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {filteredTopics.map((topic) => {
          const isSelected = selectedSet.has(topic.id);
          const countVal = topicQuestionCounts[topic.id] ?? 0;

          return (
            <div
              key={topic.id}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-[var(--bg-surface-hover)] transition-colors"
            >
              <button
                type="button"
                onClick={() => handleToggleTopic(topic.id)}
                className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
              >
                {isSelected ? (
                  <CheckSquare
                    className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                ) : (
                  <Square
                    className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                )}
                <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                  {topic.name}
                </span>
              </button>

              <div className="w-28 shrink-0">
                <Input
                  type="number"
                  min={0}
                  disabled={!isSelected}
                  placeholder={t('adminCatalog.matrixQuestionCountPlaceholder')}
                  value={isSelected ? String(countVal) : ''}
                  onChange={(e) => handleCountChange(topic.id, e.target.value)}
                  className="text-right tabular-nums"
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
