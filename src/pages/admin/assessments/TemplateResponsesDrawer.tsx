// FILE: src/pages/admin/assessments/TemplateResponsesDrawer.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Sparkles, UserCheck } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  type ColumnDef,
  DataStateBoundary,
  DataTable,
  Drawer,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import {
  AppError,
  assessmentAdminService,
  resolveUserLabel,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AssessmentResponseDoc,
  AssessmentTemplateDoc,
} from '@/lib/types/domains/academic';

export interface TemplateResponsesDrawerProps {
  template: AssessmentTemplateDoc | null;
  onClose: () => void;
}

export function TemplateResponsesDrawer({
  template,
  onClose,
}: TemplateResponsesDrawerProps) {
  const { t, formatDate, formatNumber } = useI18nStore();
  const [responses, setResponses] = useState<AssessmentResponseDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<AppError | unknown | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [selectedRow, setSelectedRow] =
    useState<AssessmentResponseDoc | null>(null);

  const studentUids = useMemo(
    () => responses.map((r) => r.studentId),
    [responses]
  );
  const studentNamesMap = useUserNamesMap(studentUids);

  const loadResponses = useCallback(
    async (
      targetId: string,
      nextCursor: QueryDocumentSnapshot<DocumentData> | null,
      append: boolean
    ) => {
      if (append) {
        setIsLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await assessmentAdminService.listTemplateResponsesPaginated(
          targetId,
          nextCursor,
          25
        );
        setResponses((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setIsLoadingMore(false);
      }
    },
    []
  );

  useEffect(() => {
    setSelectedRow(null);
    if (template) {
      void loadResponses(template.id, null, false);
    } else {
      setResponses([]);
    }
  }, [template, loadResponses]);

  const columns = useMemo<ColumnDef<AssessmentResponseDoc>[]>(
    () => [
      {
        key: 'studentId',
        label: t('adminAssessments.respColStudent'),
        render: (row) => (
          <div className="min-w-0">
            <div className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
              {resolveUserLabel(row.studentId, studentNamesMap, 'Öğrenci')}
            </div>
            <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              v{row.templateVersion}
            </div>
          </div>
        ),
      },
      {
        key: 'resultLabel',
        label: t('adminAssessments.respColResult'),
        render: (row) => (
          <div className="space-y-0.5">
            <Badge tone="accent" size="sm">
              {row.resultLabel ?? '—'}
            </Badge>
            {row.totalScore !== null && (
              <div className="text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
                {t('adminAssessments.respScorePrefix', {
                  score: formatNumber(row.totalScore),
                })}
              </div>
            )}
          </div>
        ),
      },
      {
        key: 'completedAt',
        label: t('adminAssessments.respColDate'),
        render: (row) => (
          <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {formatDate(row.completedAt, {
              dateStyle: 'short',
              timeStyle: 'short',
            })}
          </span>
        ),
      },
      {
        key: 'inspect',
        label: t('common.actions'),
        align: 'right',
        render: (row) => (
          <Button
            variant={selectedRow?.id === row.id ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() =>
              setSelectedRow((prev) => (prev?.id === row.id ? null : row))
            }
          >
            {t('adminAssessments.respDetailCta')}
          </Button>
        ),
      },
    ],
    [t, formatDate, formatNumber, selectedRow?.id, studentNamesMap]
  );

  return (
    <Drawer
      open={Boolean(template)}
      onClose={onClose}
      widthClassName="max-w-2xl"
      title={
        template
          ? t('adminAssessments.responsesDrawerTitle', {
              title: template.title,
            })
          : ''
      }
      description={t('adminAssessments.responsesDrawerDesc')}
      footer={
        <Button variant="outline" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      <div className="space-y-4">
        <DataStateBoundary
          loading={loading}
          error={error}
          isEmpty={responses.length === 0}
          onRetry={
            template ? () => void loadResponses(template.id, null, false) : undefined
          }
          emptyTitle={t('adminAssessments.responsesEmptyTitle')}
          emptyDescription={t('adminAssessments.responsesEmptyDesc')}
        >
          <DataTable
            columns={columns}
            data={responses}
            getRowKey={(row) => row.id}
            hasMore={hasMore}
            isLoadingMore={isLoadingMore}
            onLoadMore={() => {
              if (template) void loadResponses(template.id, cursor, true);
            }}
          />
        </DataStateBoundary>

        {selectedRow && (
          <Card padding="md" variant="glass">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  {t('adminAssessments.respDetailHeader', {
                    studentId: resolveUserLabel(
                      selectedRow.studentId,
                      studentNamesMap,
                      'Öğrenci'
                    ),
                  })}
                </span>
                <Badge tone="neutral" size="sm">
                  v{selectedRow.templateVersion}
                </Badge>
              </div>

              {Object.keys(selectedRow.dimensionScores ?? {}).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {Object.entries(selectedRow.dimensionScores).map(
                    ([dimKey, score]) => (
                      <Badge key={dimKey} tone="info" size="sm">
                        {dimKey}: {formatNumber(score)}
                      </Badge>
                    )
                  )}
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                  <span>{t('adminAssessments.respAiInsightLabel')}</span>
                </div>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                  {selectedRow.aiInsight || t('adminAssessments.respNoAiInsight')}
                </p>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                  <UserCheck className="h-3.5 w-3.5 text-[var(--status-success)]" aria-hidden="true" />
                  <span>{t('adminAssessments.respCoachEvalLabel')}</span>
                </div>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                  {selectedRow.coachEvaluation ||
                    t('adminAssessments.respNoCoachEval')}
                </p>
              </div>
            </div>
          </Card>
        )}
      </div>
    </Drawer>
  );
}
