// FILE: src/pages/parent/attendance/ParentAttendanceTurnstileView.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  Building2,
  CalendarCheck,
  Clock,
  DoorOpen,
  LogIn,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Select,
  SkeletonLoader,
  type ColumnDef,
} from '@/components/ui';
import {
  parentAttendanceEventsService,
  type ParentTurnstileLogItem,
} from '@/lib/services/parent-attendance-events.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { TurnstileDirection } from '@/lib/types/constants';
import {
  extractTimestampMs,
  formatMinutesToHoursText,
  type TurnstileAttendanceSummary,
} from '@/lib/utils/attendance-stats';

export interface ParentAttendanceTurnstileViewProps {
  parentUid: string;
  studentId: string;
  studentName: string;
}

const PAGE_SIZE = 20;

export function ParentAttendanceTurnstileView({
  parentUid,
  studentId,
  studentName,
}: ParentAttendanceTurnstileViewProps) {
  const { t, locale } = useI18nStore();

  const [summary, setSummary] = useState<TurnstileAttendanceSummary | null>(
    null
  );
  const [orgNamesMap, setOrgNamesMap] = useState<Record<string, string>>({});
  const [logs, setLogs] = useState<ParentTurnstileLogItem[]>([]);
  const [orgFilter, setOrgFilter] = useState<string>('all');
  const [directionFilter, setDirectionFilter] = useState<
    TurnstileDirection | 'all'
  >('all');
  const [lastCursor, setLastCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dateTimeFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'tr-TR', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [locale]
  );

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [summaryRes, pageRes] = await Promise.all([
        parentAttendanceEventsService.getParentTurnstileSummary(
          parentUid,
          studentId
        ),
        parentAttendanceEventsService.listParentTurnstileLogsPaginated(
          parentUid,
          studentId,
          {
            orgId: orgFilter,
            direction: directionFilter,
            limit: PAGE_SIZE,
          }
        ),
      ]);
      setSummary(summaryRes.summary);
      setOrgNamesMap(summaryRes.orgNames);
      setLogs(pageRes.items);
      setLastCursor(pageRes.lastCursor);
      setHasMore(pageRes.hasMore);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('parentAttendance.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [parentUid, studentId, orgFilter, directionFilter, t]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const handleLoadMore = async (): Promise<void> => {
    if (!hasMore || !lastCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const nextPage =
        await parentAttendanceEventsService.listParentTurnstileLogsPaginated(
          parentUid,
          studentId,
          {
            orgId: orgFilter,
            direction: directionFilter,
            limit: PAGE_SIZE,
            cursor: lastCursor,
          }
        );
      setLogs((prev) => {
        const existingIds = new Set(prev.map((item) => item.id));
        const merged = [...prev];
        for (const row of nextPage.items) {
          if (!existingIds.has(row.id)) {
            merged.push(row);
          }
        }
        return merged;
      });
      setLastCursor(nextPage.lastCursor);
      setHasMore(nextPage.hasMore);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('parentAttendance.loadError')
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const orgSelectOptions = useMemo(() => {
    const entries = Object.entries(orgNamesMap);
    return [
      { value: 'all', label: t('parentAttendance.filterAllOrgs') },
      ...entries.map(([id, name]) => ({ value: id, label: name })),
    ];
  }, [orgNamesMap, t]);

  const columns = useMemo<ColumnDef<ParentTurnstileLogItem>[]>(() => {
    const resolveMethodLabel = (method: string): string => {
      if (method === 'qr') return t('parentAttendance.methodQr');
      if (method === 'card') return t('parentAttendance.methodCard');
      return t('parentAttendance.methodManual');
    };

    const resolveCategoryLabel = (cat: string): string => {
      if (cat === 'library_seat_checkin') {
        return t('parentAttendance.catLibrary');
      }
      if (cat === 'event_ticket_checkin') {
        return t('parentAttendance.catEvent');
      }
      if (cat === 'visitor_pass') {
        return t('parentAttendance.catVisitor');
      }
      return t('parentAttendance.catInstitution');
    };

    return [
      {
        key: 'occurredAt',
        label: t('parentAttendance.colDateTime'),
        render: (row) => {
          const ms = extractTimestampMs(row.occurredAt);
          return (
            <div className="space-y-0.5">
              <p className="font-medium text-[var(--text-primary)]">
                {ms !== null ? dateTimeFormatter.format(new Date(ms)) : '—'}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {resolveCategoryLabel(row.entryCategory)}
              </p>
            </div>
          );
        },
      },
      {
        key: 'org',
        label: t('parentAttendance.colOrganization'),
        render: (row) => (
          <div className="space-y-0.5">
            <p className="font-medium text-[var(--text-primary)]">
              {row.orgName ?? t('parentAttendance.generalGateLabel')}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('parentAttendance.gatePrefix', { gate: row.gateId })}
            </p>
          </div>
        ),
      },
      {
        key: 'direction',
        label: t('parentAttendance.colDirection'),
        render: (row) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={row.direction === 'in' ? 'success' : 'neutral'} dot>
              {row.direction === 'in'
                ? t('parentAttendance.directionIn')
                : t('parentAttendance.directionOut')}
            </Badge>
            {row.isLate && (
              <Badge tone="warning">{t('parentAttendance.lateBadge')}</Badge>
            )}
          </div>
        ),
      },
      {
        key: 'accessMethod',
        label: t('parentAttendance.colMethod'),
        render: (row) => (
          <Badge tone="info">{resolveMethodLabel(row.accessMethod)}</Badge>
        ),
      },
    ];
  }, [t, dateTimeFormatter]);

  if (loading) {
    return <SkeletonLoader variant="card" count={3} />;
  }

  if (errorMsg) {
    return (
      <ErrorState
        title={t('parentAttendance.loadErrorTitle')}
        error={errorMsg}
        onRetry={() => void loadInitial()}
      />
    );
  }

  const lastEventFormatted =
    summary?.lastEventAtMs !== null && summary?.lastEventAtMs !== undefined
      ? dateTimeFormatter.format(new Date(summary.lastEventAtMs))
      : t('parentAttendance.noMovementYet');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3">
        <div className="flex items-center gap-2 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          <ShieldCheck
            className="h-4 w-4 text-[var(--status-success)] shrink-0"
            aria-hidden="true"
          />
          <span>
            {t('parentAttendance.readOnlyNotice', { studentName })}
          </span>
        </div>
        <Badge tone={summary?.currentlyInside ? 'success' : 'neutral'} dot>
          {summary?.currentlyInside
            ? t('parentAttendance.statusInside')
            : t('parentAttendance.statusOutside')}
        </Badge>
      </div>

      <section
        aria-label={t('parentAttendance.kpiSectionAria')}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Card className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[length:var(--text-xs)] font-medium">
              {t('parentAttendance.kpiWeeklyDays')}
            </span>
            <CalendarCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {t('parentAttendance.daysUnit', {
              count: summary?.weeklyVisitDays ?? 0,
            })}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('parentAttendance.monthlyDaysMeta', {
              count: summary?.monthlyVisitDays ?? 0,
            })}
          </p>
        </Card>

        <Card className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[length:var(--text-xs)] font-medium">
              {t('parentAttendance.kpiLast30Duration')}
            </span>
            <Clock className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {formatMinutesToHoursText(summary?.totalMinutesLast30Days ?? 0)}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('parentAttendance.avgStayMeta', {
              duration: formatMinutesToHoursText(
                summary?.averageStayMinutes ?? 0
              ),
            })}
          </p>
        </Card>

        <Card className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[length:var(--text-xs)] font-medium">
              {t('parentAttendance.kpiTotalMovements')}
            </span>
            <Building2 className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {summary?.totalEntries ?? 0} / {summary?.totalExits ?? 0}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('parentAttendance.lateCountMeta', {
              count: summary?.lateEntryCount ?? 0,
            })}
          </p>
        </Card>

        <Card className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[length:var(--text-xs)] font-medium">
              {t('parentAttendance.kpiLastEvent')}
            </span>
            {summary?.lastEventDirection === 'in' ? (
              <LogIn
                className="h-4 w-4 text-[var(--status-success)]"
                aria-hidden="true"
              />
            ) : (
              <LogOut className="h-4 w-4" aria-hidden="true" />
            )}
          </div>
          <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
            {lastEventFormatted}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
            {summary?.lastEventOrgId
              ? (orgNamesMap[summary.lastEventOrgId] ?? summary.lastEventOrgId)
              : t('parentAttendance.noOrgRecorded')}
          </p>
        </Card>
      </section>

      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('parentAttendance.tableTitle')}
            </h2>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('parentAttendance.tableSubtitle')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label={t('parentAttendance.filterOrgAria')}
              value={orgFilter}
              onChange={(e) => setOrgFilter(e.target.value)}
              options={orgSelectOptions}
            />
            <Select
              aria-label={t('parentAttendance.filterDirectionAria')}
              value={directionFilter}
              onChange={(e) =>
                setDirectionFilter(e.target.value as TurnstileDirection | 'all')
              }
              options={[
                {
                  value: 'all',
                  label: t('parentAttendance.filterAllDirections'),
                },
                { value: 'in', label: t('parentAttendance.directionIn') },
                { value: 'out', label: t('parentAttendance.directionOut') },
              ]}
            />
          </div>
        </div>

        {logs.length === 0 ? (
          <EmptyState
            icon={<DoorOpen className="h-8 w-8" />}
            title={t('parentAttendance.emptyTitle')}
            description={t('parentAttendance.emptyDesc')}
          />
        ) : (
          <>
            <DataTable
              columns={columns}
              data={logs}
              getRowKey={(row) => row.id}
              ariaLabel={t('parentAttendance.tableAria')}
            />
            {hasMore && (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isSubmitting={loadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {t('common.loadMore')}
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
