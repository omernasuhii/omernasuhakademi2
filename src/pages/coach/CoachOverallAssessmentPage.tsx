// FILE: src/pages/coach/CoachOverallAssessmentPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  ExternalLink,
  FileText,
  Flame,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  Input,
  Select,
  type SelectOption,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachPortfolioService,
  type CoachPortfolioContextFilter,
} from '@/lib/services/coach-portfolio.service';
import { firestoreService } from '@/lib/services/firestore.service';
import {
  formatLastSeenRelative,
  isUserRecentlyOnline,
} from '@/lib/services/presence.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import { LINK_ACCESS_STATUSES } from '@/lib/types/constants';
import type { ExamResultDoc } from '@/lib/types/domains/academic';
import type { UserDoc } from '@/lib/types/domains/identity';
import { toIsoDateKey } from '@/lib/utils/date';
import { buildDailyProgramId } from '@/lib/utils/ids';

interface StudentComparisonRow {
  studentId: string;
  studentName: string;
  contextType: string;
  orgName: string | null;
  targetExam: string | null;
  isOnline: boolean;
  lastSeenLabel: string;
  weeklyCompliance: number;
  latestExamNet: number | null;
  examNetDelta: number | null;
  latestExamTitle: string | null;
  streakDays: number;
  xp: number;
  openRiskCount: number;
  remainingDays: number;
  accessStatus: string;
}

type SortField =
  | 'weeklyCompliance'
  | 'latestExamNet'
  | 'streakDays'
  | 'xp'
  | 'openRiskCount'
  | 'studentName';

function getLast7DateKeys(): string[] {
  const keys: string[] = [];
  const today = new Date();
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(today);
    d.setDate(today.getDate() - offset);
    keys.push(toIsoDateKey(d));
  }
  return keys;
}

export const CoachOverallAssessmentPage: React.FC<PageComponentProps> = ({
  page,
  onNavigate,
}) => {
  const { formatNumber } = useI18nStore();
  const { firebaseUser } = useAuthStore();
  const { checkAccess } = useRbacStore();
  const coachId = firebaseUser?.uid ?? '';

  const accessDecision = useMemo(
    () =>
      checkAccess({
        routePath: page.routePath,
        panelKey: page.panelKey,
        requiredPermissions: page.requiredPermissions,
      }),
    [checkAccess, page.panelKey, page.requiredPermissions, page.routePath]
  );

  const [rows, setRows] = useState<StudentComparisonRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchText, setSearchText] = useState('');
  const [contextFilter, setContextFilter] =
    useState<CoachPortfolioContextFilter>('all');
  const [riskOnly, setRiskOnly] = useState(false);
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [sortField, setSortField] = useState<SortField>('weeklyCompliance');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const loadComparisonMatrix = useCallback(async () => {
    if (!coachId) {
      setRows([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const portfolio = await coachPortfolioService.listCoachPortfolioPaginated({
        coachId,
        contextFilter,
        limit: 30,
      });

      const activeItems = portfolio.items.filter(
        (item) =>
          item.link.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
          item.link.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
      );

      const dateKeys = getLast7DateKeys();

      const enriched = await Promise.all(
        activeItems.map(async (item): Promise<StudentComparisonRow> => {
          const studentId = item.link.studentId;
          const [studentDoc, examRes, dailyDocs] = await Promise.all([
            firestoreService
              .getById('users', studentId, { silentOnPermissionDenied: true })
              .catch(() => null as UserDoc | null),
            firestoreService
              .getPaginated('exam_results', {
                where: [{ field: 'studentId', op: '==', value: studentId }],
                orderBy: [{ field: 'examDate', direction: 'desc' }],
                limit: 2,
              })
              .catch(() => ({ items: [] as ExamResultDoc[] })),
            Promise.all(
              dateKeys.map((dk) =>
                firestoreService
                  .getById(
                    'daily_programs',
                    buildDailyProgramId(studentId, dk),
                    { silentOnPermissionDenied: true }
                  )
                  .catch(() => null)
              )
            ),
          ]);

          let totalTasks = 0;
          let doneTasks = 0;
          for (const dp of dailyDocs) {
            if (!dp || !dp.isPublished) continue;
            const tasks = Array.isArray(dp.tasks) ? dp.tasks : [];
            totalTasks += tasks.length;
            doneTasks += tasks.filter((t) => t.isDone).length;
          }
          const weeklyCompliance =
            totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

          const latestExam = examRes.items[0] ?? null;
          const prevExam = examRes.items[1] ?? null;
          const latestExamNet =
            typeof latestExam?.totalNet === 'number'
              ? Number(latestExam.totalNet.toFixed(2))
              : null;
          const examNetDelta =
            latestExamNet !== null && typeof prevExam?.totalNet === 'number'
              ? Number((latestExamNet - prevExam.totalNet).toFixed(2))
              : null;

          return {
            studentId,
            studentName: item.studentName,
            contextType: item.link.contextType,
            orgName: item.link.providerSnapshot?.orgName ?? null,
            targetExam:
              studentDoc?.studentProfile?.targetExamLevelIds?.[0] ??
              studentDoc?.studentProfile?.trackId ??
              null,
            isOnline: isUserRecentlyOnline(studentDoc),
            lastSeenLabel: formatLastSeenRelative(
              studentDoc?.lastSeenAt,
              studentDoc?.isOnline
            ),
            weeklyCompliance,
            latestExamNet,
            examNetDelta,
            latestExamTitle: latestExam?.examName ?? null,
            streakDays: Number(studentDoc?.streakInfo?.currentStreak ?? 0),
            xp: Number(studentDoc?.xp ?? 0),
            openRiskCount: item.openRiskCount,
            remainingDays: item.remainingDays,
            accessStatus: item.link.accessStatus,
          };
        })
      );

      setRows(enriched);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Öğrenci karşılaştırma matrisi yüklenemedi.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, contextFilter]);

  useEffect(() => {
    if (!accessDecision.allowed) {
      setIsLoading(false);
      return;
    }
    void loadComparisonMatrix();
  }, [accessDecision.allowed, loadComparisonMatrix]);

  const handleToggleSort = (field: SortField): void => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir(field === 'studentName' ? 'asc' : 'desc');
    }
  };

  const filteredRows = useMemo(() => {
    const q = searchText.trim().toLocaleLowerCase('tr-TR');
    const list = rows.filter((r) => {
      if (riskOnly && r.openRiskCount === 0 && r.weeklyCompliance >= 60) {
        return false;
      }
      if (onlineOnly && !r.isOnline) {
        return false;
      }
      if (q) {
        const hay = `${r.studentName} ${r.orgName ?? ''} ${r.targetExam ?? ''}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const mul = sortDir === 'asc' ? 1 : -1;
      if (sortField === 'studentName') {
        return a.studentName.localeCompare(b.studentName, 'tr-TR') * mul;
      }
      const av = a[sortField] ?? -9999;
      const bv = b[sortField] ?? -9999;
      return (av - bv) * mul;
    });
    return list;
  }, [onlineOnly, riskOnly, rows, searchText, sortDir, sortField]);

  const kpis = useMemo(() => {
    const total = rows.length;
    const onlineCount = rows.filter((r) => r.isOnline).length;
    const avgCompliance =
      total > 0
        ? Math.round(
            rows.reduce((sum, r) => sum + r.weeklyCompliance, 0) / total
          )
        : 0;
    const atRiskCount = rows.filter(
      (r) => r.openRiskCount > 0 || r.weeklyCompliance < 50
    ).length;
    return { total, onlineCount, avgCompliance, atRiskCount };
  }, [rows]);

  const contextOptions: SelectOption[] = [
    { value: 'all', label: 'Tüm Öğrenciler' },
    { value: 'independent', label: 'Bağımsız Koçluk' },
    { value: 'organization', label: 'Kurumsal Öğrenciler' },
  ];

  return (
    <DataStateBoundary
      loading={isLoading}
      error={error}
      accessDecision={accessDecision}
      isEmpty={false}
      onRetry={() => void loadComparisonMatrix()}
    >
      <div className="space-y-[var(--space-6)]">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tracking-tight">
              Genel Değerlendirme — Toplu Öğrenci Karşılaştırma
            </h1>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              Tüm aktif öğrencilerinizin haftalık program uyumunu, son deneme net değişimini, serilerini ve canlı çevrimiçi durumlarını tek matriste karşılaştırın.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void loadComparisonMatrix()}
            >
              Yenile
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<FileText className="h-4 w-4" />}
              onClick={() => onNavigate('/koc/raporlar')}
            >
              Koç Raporları (PDF)
            </Button>
          </div>
        </header>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-[var(--space-4)]">
          <Card padding="md">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              Aktif Öğrenci
            </span>
            <p className="mt-1 text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tabular-nums">
              {formatNumber(kpis.total)}
            </p>
          </Card>
          <Card padding="md">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              Şu An Çevrimiçi
            </span>
            <p className="mt-1 text-[length:var(--text-2xl)] font-bold text-[var(--status-success)] tabular-nums">
              {formatNumber(kpis.onlineCount)}
            </p>
          </Card>
          <Card padding="md">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              Ortalama Haftalık Uyum
            </span>
            <p className="mt-1 text-[length:var(--text-2xl)] font-bold text-[var(--accent-primary)] tabular-nums">
              %{kpis.avgCompliance}
            </p>
          </Card>
          <Card padding="md">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              Yakın Takip / Risk
            </span>
            <p className="mt-1 text-[length:var(--text-2xl)] font-bold text-[var(--status-danger)] tabular-nums">
              {formatNumber(kpis.atRiskCount)}
            </p>
          </Card>
        </div>

        <Card padding="sm">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            <div className="md:col-span-5">
              <Input
                placeholder="Öğrenci adı, kurum veya hedef sınav ara..."
                leftAddon={<Search className="h-4 w-4" />}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </div>
            <div className="md:col-span-3">
              <Select
                options={contextOptions}
                value={contextFilter}
                onChange={(e) =>
                  setContextFilter(e.target.value as CoachPortfolioContextFilter)
                }
              />
            </div>
            <div className="md:col-span-4 flex flex-wrap items-center gap-2">
              <Button
                variant={onlineOnly ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setOnlineOnly((v) => !v)}
              >
                Sadece Çevrimiçi
              </Button>
              <Button
                variant={riskOnly ? 'danger' : 'outline'}
                size="sm"
                leftIcon={<AlertTriangle className="h-3.5 w-3.5" />}
                onClick={() => setRiskOnly((v) => !v)}
              >
                Riskli Öğrenciler
              </Button>
            </div>
          </div>
        </Card>

        {filteredRows.length === 0 ? (
          <Card padding="lg">
            <div className="text-center py-8 space-y-2">
              <Users className="h-8 w-8 text-[var(--text-muted)] mx-auto" />
              <p className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                Karşılaştırılacak öğrenci bulunamadı
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                Filtreleri temizleyebilir veya Öğrencilerim sayfasından yeni koçluk bağlantısı onaylayabilirsiniz.
              </p>
            </div>
          </Card>
        ) : (
          <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)] uppercase">
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('studentName')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Öğrenci <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4">Durum</th>
                  <th className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('weeklyCompliance')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      7G Uyum <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('latestExamNet')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Son Deneme Net <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('streakDays')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Seri <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('xp')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      XP <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('openRiskCount')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Risk <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-[length:var(--text-sm)]">
                {filteredRows.map((row) => (
                  <tr
                    key={row.studentId}
                    className="hover:bg-[var(--bg-surface-hover)] transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="space-y-0.5">
                        <p className="font-semibold text-[var(--text-primary)]">
                          {row.studentName}
                        </p>
                        <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                          {row.targetExam ?? 'Hedef belirtilmedi'}
                          {row.orgName ? ` · ${row.orgName}` : ' · Bağımsız'}
                        </p>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="inline-flex items-center gap-1.5 text-[length:var(--text-xs)]">
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            row.isOnline
                              ? 'bg-[var(--status-success)]'
                              : 'bg-[var(--border-strong)]'
                          }`}
                        />
                        <span
                          className={
                            row.isOnline
                              ? 'font-medium text-[var(--status-success)]'
                              : 'text-[var(--text-muted)]'
                          }
                        >
                          {row.lastSeenLabel}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">
                      <span
                        className={`font-semibold ${
                          row.weeklyCompliance >= 85
                            ? 'text-[var(--status-success)]'
                            : row.weeklyCompliance >= 50
                              ? 'text-[var(--status-warning)]'
                              : 'text-[var(--status-danger)]'
                        }`}
                      >
                        %{row.weeklyCompliance}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">
                      {row.latestExamNet !== null ? (
                        <div className="inline-flex flex-col items-end">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {row.latestExamNet}
                          </span>
                          {row.examNetDelta !== null && (
                            <span
                              className={`inline-flex items-center gap-0.5 text-[11px] font-medium ${
                                row.examNetDelta >= 0
                                  ? 'text-[var(--status-success)]'
                                  : 'text-[var(--status-danger)]'
                              }`}
                            >
                              {row.examNetDelta >= 0 ? (
                                <TrendingUp className="h-3 w-3" />
                              ) : (
                                <TrendingDown className="h-3 w-3" />
                              )}
                              {row.examNetDelta >= 0 ? '+' : ''}
                              {row.examNetDelta}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[var(--text-muted)]">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1 justify-end">
                        <Flame className="h-3.5 w-3.5 text-[var(--status-warning)]" />
                        {row.streakDays}g
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-[var(--text-secondary)]">
                      {formatNumber(row.xp)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">
                      {row.openRiskCount > 0 ? (
                        <Badge tone="danger" size="sm">
                          {row.openRiskCount}
                        </Badge>
                      ) : (
                        <span className="text-[var(--text-muted)]">0</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
                        onClick={() =>
                          onNavigate(`/koc/ogrenciler/${row.studentId}/ozet`)
                        }
                      >
                        İncele
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </DataStateBoundary>
  );
};

export default CoachOverallAssessmentPage;
