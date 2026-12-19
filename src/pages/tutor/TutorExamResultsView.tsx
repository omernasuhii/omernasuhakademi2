// FILE: src/pages/tutor/TutorExamResultsView.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import {
  Badge,
  Card,
  DataStateBoundary,
  DataTable,
  Select,
  type ColumnDef,
} from '@/components/ui';
import {
  privateTutorService,
  type TutorStudentExamsBundle,
} from '@/lib/services/private-tutor.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { LINK_ACCESS_STATUSES } from '@/lib/types/constants';
import type { ExamResultDoc } from '@/lib/types/domains/academic';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';

export function TutorExamResultsView() {
  const { t, formatNumber } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const tutorUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const [links, setLinks] = useState<StudentProviderLinkDoc[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [bundle, setBundle] = useState<TutorStudentExamsBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingExams, setLoadingExams] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const loadLinks = useCallback(async () => {
    if (!tutorUid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const page = await privateTutorService.listTutorLinks(tutorUid, 'all', 40);
      const active = page.items.filter(
        (l) =>
          l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
          l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
      );
      setLinks(active);
      setSelectedStudentId((prev) => prev || active[0]?.studentId || '');
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tutorUid]);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  const loadExams = useCallback(async () => {
    if (!selectedStudentId) {
      setBundle(null);
      return;
    }
    setLoadingExams(true);
    setError(null);
    try {
      const data =
        await privateTutorService.listTutorStudentExamsBundle(selectedStudentId);
      setBundle(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoadingExams(false);
    }
  }, [selectedStudentId]);

  useEffect(() => {
    void loadExams();
  }, [loadExams]);

  const activeLink = useMemo(
    () => links.find((l) => l.studentId === selectedStudentId) ?? null,
    [links, selectedStudentId]
  );

  const subjectMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of bundle?.subjects ?? []) map.set(s.id, s.name);
    return map;
  }, [bundle]);

  const topicMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const tp of bundle?.topics ?? []) map.set(tp.id, tp.name);
    return map;
  }, [bundle]);

  const columns: ColumnDef<ExamResultDoc>[] = [
    {
      key: 'examName',
      label: t('privateTutor.colExamName'),
      render: (row) => (
        <div>
          <div className="font-semibold text-[var(--text-primary)]">
            {row.examName}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.examDate} · {row.examType}
          </div>
        </div>
      ),
    },
    {
      key: 'totalNet',
      label: t('privateTutor.colTotalNet'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-sm font-bold tabular-nums text-[var(--accent-primary)]">
          {formatNumber(row.totalNet)}
        </span>
      ),
    },
    {
      key: 'scores',
      label: t('privateTutor.colBranchNets'),
      render: (row) => {
        const entries = Object.entries(row.scores ?? {});
        const filtered =
          activeLink?.subjectIds && activeLink.subjectIds.length > 0
            ? entries.filter(([subjId]) =>
                activeLink.subjectIds.includes(subjId)
              )
            : entries;
        const display = filtered.length > 0 ? filtered : entries;
        return (
          <div className="flex flex-wrap gap-1.5">
            {display.slice(0, 5).map(([subjId, sc]) => (
              <Badge key={subjId} tone="neutral">
                {subjectMap.get(subjId) ?? subjId}: {formatNumber(sc.net)}
              </Badge>
            ))}
          </div>
        );
      },
    },
  ];

  const errorItemsList = useMemo(() => {
    if (!bundle) return [];
    const list: Array<{
      examName: string;
      subjectId: string;
      topicId: string;
      errorReason: string;
      note?: string;
    }> = [];
    for (const exam of bundle.exams) {
      const analysis = bundle.analysesByExamId[exam.id];
      if (!analysis?.errorItems) continue;
      for (const item of Object.values(analysis.errorItems)) {
        list.push({
          examName: exam.examName,
          subjectId: item.subjectId,
          topicId: item.topicId,
          errorReason: item.errorReason,
          note: item.note,
        });
      }
    }
    return list.slice(0, 20);
  }, [bundle]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-[var(--accent-primary)]" />
          <span>{t('privateTutor.examsTitle')}</span>
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          {t('privateTutor.examsSubtitle')}
        </p>
      </header>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={links.length === 0}
        emptyTitle={t('privateTutor.emptyStudentsTitle')}
        emptyDescription={t('privateTutor.emptyStudentsDesc')}
        onRetry={() => void loadLinks()}
      >
        <Card className="p-4 max-w-sm">
          <Select
            label={t('privateTutor.selectStudentLabel')}
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            options={links.map((l) => ({
              value: l.studentId,
              label: l.studentSnapshot?.fullName || l.studentId,
            }))}
          />
        </Card>

        <DataStateBoundary
          loading={loadingExams}
          error={error}
          isEmpty={!bundle || bundle.exams.length === 0}
          emptyTitle={t('privateTutor.emptyExamsTitle')}
          emptyDescription={t('privateTutor.emptyExamsDesc')}
          onRetry={() => void loadExams()}
        >
          {bundle && (
            <div className="space-y-6">
              <DataTable
                data={bundle.exams}
                columns={columns}
                getRowKey={(row) => row.id}
              />

              {errorItemsList.length > 0 && (
                <Card className="p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {t('privateTutor.errorItemsHeading')}
                  </h2>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {errorItemsList.map((item, idx) => (
                      <div
                        key={`${item.examName}_${idx}`}
                        className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {subjectMap.get(item.subjectId) ?? item.subjectId} ·{' '}
                            {topicMap.get(item.topicId) ?? item.topicId}
                          </span>
                          <Badge tone="warning">{item.errorReason}</Badge>
                        </div>
                        <div className="mt-1 text-[var(--text-muted)]">
                          {item.examName}
                          {item.note ? ` — ${item.note}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>
          )}
        </DataStateBoundary>
      </DataStateBoundary>
    </div>
  );
}
