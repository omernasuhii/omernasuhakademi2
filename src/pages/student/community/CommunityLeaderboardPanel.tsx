// FILE: src/pages/student/community/CommunityLeaderboardPanel.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, Flame, Medal, RefreshCw, Trophy } from 'lucide-react';
import { Button, Card, DataStateBoundary } from '@/components/ui';
import {
  communityService,
  type ChampionsLeagueEntry,
} from '@/lib/services/community.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface CommunityLeaderboardPanelProps {
  orgId: string | null;
  currentUserId: string;
}

export const CommunityLeaderboardPanel: React.FC<
  CommunityLeaderboardPanelProps
> = ({ orgId, currentUserId }) => {
  const { formatNumber } = useI18nStore();
  const [period, setPeriod] = useState<'weekly' | 'monthly'>('weekly');
  const [entries, setEntries] = useState<ChampionsLeagueEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLeaderboard = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await communityService.listChampionsLeague({
        orgId,
        period,
        limit: 30,
      });
      setEntries(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Şampiyonlar Ligi verileri yüklenemedi.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [orgId, period]);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard]);

  const topThree = useMemo(() => entries.slice(0, 3), [entries]);
  const currentUserEntry = useMemo(
    () => entries.find((e) => e.uid === currentUserId) ?? null,
    [currentUserId, entries]
  );

  return (
    <div className="space-y-[var(--space-5)]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Trophy className="h-5 w-5 text-[var(--status-warning)]" />
            Şampiyonlar Ligi — {orgId ? 'Kurum Sıralaması' : 'Türkiye Geneli'}
          </h2>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            Başarı puanı (XP) ve aktif çalışma serisine göre{' '}
            {period === 'weekly' ? 'haftalık' : 'aylık'} performans tablosu.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setPeriod('weekly')}
              className={`px-3 py-1.5 text-[length:var(--text-xs)] font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                period === 'weekly'
                  ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Haftalık
            </button>
            <button
              type="button"
              onClick={() => setPeriod('monthly')}
              className={`px-3 py-1.5 text-[length:var(--text-xs)] font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                period === 'monthly'
                  ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Aylık
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => void loadLeaderboard()}
          >
            Yenile
          </Button>
        </div>
      </div>

      {currentUserEntry && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[var(--radius-md)] border border-[var(--accent-primary)]/40 bg-[var(--accent-primary-soft)]">
          <div className="flex items-center gap-3">
            <span className="text-[length:var(--text-sm)] font-bold text-[var(--accent-primary)] tabular-nums">
              #{currentUserEntry.rank}
            </span>
            <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              Senin Sıralaman ({currentUserEntry.displayName})
            </span>
          </div>
          <div className="flex items-center gap-4 text-[length:var(--text-xs)] font-medium text-[var(--text-primary)] tabular-nums">
            <span>{formatNumber(currentUserEntry.periodScore)} Lig Puanı</span>
            <span>{formatNumber(currentUserEntry.xp)} Toplam XP</span>
            <span className="inline-flex items-center gap-1">
              <Flame className="h-3.5 w-3.5 text-[var(--status-warning)]" />
              {currentUserEntry.streakDays} gün seri
            </span>
          </div>
        </div>
      )}

      <DataStateBoundary
        loading={isLoading}
        error={error}
        onRetry={() => void loadLeaderboard()}
        isEmpty={!isLoading && !error && entries.length === 0}
        emptyTitle="Sıralama verisi henüz oluşmadı"
        emptyDescription="Haftalık program görevlerini ve denemelerini tamamladıkça Şampiyonlar Ligi tablosunda yerini alabilirsin."
      >
        <div className="space-y-[var(--space-5)]">
          {topThree.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-[var(--space-4)]">
              {topThree.map((item) => {
                const isFirst = item.rank === 1;
                return (
                  <Card
                    key={item.uid}
                    padding="md"
                    className={
                      isFirst
                        ? 'border-[var(--status-warning)]/60 bg-[var(--bg-surface-elevated)]'
                        : undefined
                    }
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-9 w-9 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] flex items-center justify-center shrink-0">
                          {item.rank === 1 ? (
                            <Trophy className="h-5 w-5 text-[var(--status-warning)]" />
                          ) : item.rank === 2 ? (
                            <Medal className="h-5 w-5 text-[var(--text-secondary)]" />
                          ) : (
                            <Award className="h-5 w-5 text-[var(--accent-primary)]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)] tabular-nums">
                            {item.rank}. SIRA
                          </p>
                          <p className="text-[length:var(--text-sm)] font-bold text-[var(--text-primary)] truncate">
                            {item.displayName}
                          </p>
                        </div>
                      </div>
                      <span className="text-[length:var(--text-base)] font-bold text-[var(--accent-primary)] tabular-nums shrink-0">
                        {formatNumber(item.periodScore)}
                      </span>
                    </div>
                    <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-secondary)] tabular-nums">
                      <span>{formatNumber(item.xp)} XP</span>
                      <span className="inline-flex items-center gap-1">
                        <Flame className="h-3.5 w-3.5 text-[var(--status-warning)]" />
                        {item.streakDays} gün
                      </span>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)] uppercase">
                  <th className="py-2.5 px-4 w-16">Sıra</th>
                  <th className="py-2.5 px-4">Öğrenci</th>
                  <th className="py-2.5 px-4">Hedef</th>
                  <th className="py-2.5 px-4 text-right">Seri</th>
                  <th className="py-2.5 px-4 text-right">Toplam XP</th>
                  <th className="py-2.5 px-4 text-right">Lig Puanı</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-[length:var(--text-sm)]">
                {entries.map((entry) => {
                  const isSelf = entry.uid === currentUserId;
                  return (
                    <tr
                      key={entry.uid}
                      className={
                        isSelf
                          ? 'bg-[var(--accent-primary-soft)] font-medium'
                          : 'hover:bg-[var(--bg-surface-hover)] transition-colors'
                      }
                    >
                      <td className="py-2.5 px-4 font-bold tabular-nums text-[var(--text-primary)]">
                        #{entry.rank}
                      </td>
                      <td className="py-2.5 px-4 text-[var(--text-primary)]">
                        {entry.displayName}
                        {isSelf && (
                          <span className="ml-2 text-[length:var(--text-xs)] text-[var(--accent-primary)] font-semibold">
                            (Sen)
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                        {entry.examGoal ?? '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-[var(--text-secondary)]">
                        {entry.streakDays} gün
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-[var(--text-secondary)]">
                        {formatNumber(entry.xp)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold tabular-nums text-[var(--text-primary)]">
                        {formatNumber(entry.periodScore)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </DataStateBoundary>
    </div>
  );
};
