// FILE: src/components/library/InteractiveDeskMapGrid.tsx
import React, { useMemo, useState } from 'react';
import {
  Armchair,
  LampDesk,
  PlugZap,
  Users,
  VolumeX,
  Wifi,
  Wrench,
} from 'lucide-react';
import { Badge, EmptyState } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { LibrarySeatDoc } from '@/lib/types/domains/library';
import {
  getFeatureShortLabel,
  type DeskAvailabilityStatus,
} from '@/lib/utils/library-layout';

export interface InteractiveDeskMapGridProps {
  desks: ReadonlyArray<LibrarySeatDoc>;
  availabilityBySeatId: Record<string, DeskAvailabilityStatus>;
  selectedSeatId?: string | null;
  mode: 'admin' | 'student';
  featureFilter?: string[];
  onSelectDesk?: (desk: LibrarySeatDoc, status: DeskAvailabilityStatus) => void;
}

function renderFeatureIcon(featureKey: string): React.ReactNode {
  switch (featureKey) {
    case 'power_outlet':
      return <PlugZap className="h-3 w-3" />;
    case 'silent_zone':
      return <VolumeX className="h-3 w-3" />;
    case 'reading_lamp':
      return <LampDesk className="h-3 w-3" />;
    case 'wifi':
      return <Wifi className="h-3 w-3" />;
    case 'group_table':
      return <Users className="h-3 w-3" />;
    default:
      return <Armchair className="h-3 w-3" />;
  }
}

export const InteractiveDeskMapGrid: React.FC<InteractiveDeskMapGridProps> = ({
  desks,
  availabilityBySeatId,
  selectedSeatId = null,
  mode,
  featureFilter = [],
  onSelectDesk,
}) => {
  const { t } = useI18nStore();
  const [activeZone, setActiveZone] = useState<string>('ALL');

  const zones = useMemo(() => {
    const set = new Set<string>();
    for (const d of desks) {
      set.add(d.zoneName.trim() || 'Genel Salon');
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [desks]);

  const filteredDesks = useMemo(() => {
    return desks.filter((desk) => {
      if (
        activeZone !== 'ALL' &&
        (desk.zoneName.trim() || 'Genel Salon') !== activeZone
      ) {
        return false;
      }
      if (featureFilter.length > 0) {
        const seatFeatures = new Set(desk.features ?? []);
        for (const req of featureFilter) {
          if (!seatFeatures.has(req)) {
            return false;
          }
        }
      }
      return true;
    });
  }, [activeZone, desks, featureFilter]);

  const groupedByZone = useMemo(() => {
    const map = new Map<string, LibrarySeatDoc[]>();
    for (const desk of filteredDesks) {
      const z = desk.zoneName.trim() || 'Genel Salon';
      const list = map.get(z) ?? [];
      list.push(desk);
      map.set(z, list);
    }
    return Array.from(map.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], 'tr')
    );
  }, [filteredDesks]);

  const statusMeta = (
    status: DeskAvailabilityStatus
  ): {
    label: string;
    cardClass: string;
    dotClass: string;
    tone: 'success' | 'neutral' | 'info' | 'warning';
  } => {
    switch (status) {
      case 'available':
        return {
          label: t('libraryAdmin.map.statusAvailable'),
          cardClass:
            'border-[var(--status-success)]/40 bg-[var(--bg-surface)] hover:border-[var(--status-success)] hover:shadow-sm',
          dotClass: 'bg-[var(--status-success)]',
          tone: 'success',
        };
      case 'mine':
        return {
          label: t('libraryAdmin.map.statusMine'),
          cardClass:
            'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 ring-1 ring-[var(--accent-primary)]/40',
          dotClass: 'bg-[var(--accent-primary)]',
          tone: 'info',
        };
      case 'maintenance':
        return {
          label: t('libraryAdmin.map.statusMaintenance'),
          cardClass:
            'border-[var(--status-warning)]/40 bg-[var(--status-warning)]/5 opacity-75',
          dotClass: 'bg-[var(--status-warning)]',
          tone: 'warning',
        };
      case 'occupied':
      default:
        return {
          label: t('libraryAdmin.map.statusOccupied'),
          cardClass:
            'border-[var(--border-subtle)] bg-[var(--bg-canvas)] opacity-70',
          dotClass: 'bg-[var(--text-muted)]',
          tone: 'neutral',
        };
    }
  };

  if (desks.length === 0) {
    return (
      <EmptyState
        title={t('libraryAdmin.map.emptyTitle')}
        description={t('libraryAdmin.map.emptyDesc')}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label={t('libraryAdmin.map.zoneFilterAria')}
          className="flex flex-wrap gap-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeZone === 'ALL'}
            onClick={() => setActiveZone('ALL')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              activeZone === 'ALL'
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]'
            }`}
          >
            {t('libraryAdmin.map.allZones')} ({desks.length})
          </button>
          {zones.map((zone) => {
            const count = desks.filter(
              (d) => (d.zoneName.trim() || 'Genel Salon') === zone
            ).length;
            const isActive = activeZone === zone;
            return (
              <button
                key={zone}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveZone(zone)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  isActive
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]'
                }`}
              >
                {zone} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--status-success)]" />
            {t('libraryAdmin.map.statusAvailable')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--text-muted)]" />
            {t('libraryAdmin.map.statusOccupied')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--accent-primary)]" />
            {t('libraryAdmin.map.statusMine')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--status-warning)]" />
            {t('libraryAdmin.map.statusMaintenance')}
          </span>
        </div>
      </div>

      {groupedByZone.length === 0 ? (
        <EmptyState
          title={t('libraryAdmin.map.noFilterMatchTitle')}
          description={t('libraryAdmin.map.noFilterMatchDesc')}
        />
      ) : (
        <div className="space-y-5">
          {groupedByZone.map(([zoneName, zoneDesks]) => (
            <section key={zoneName} className="space-y-2.5">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-1.5">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  {zoneName}
                </h3>
                <span className="text-xs text-[var(--text-muted)]">
                  {zoneDesks.length} {t('libraryAdmin.map.deskUnit')}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {zoneDesks.map((desk) => {
                  const status = availabilityBySeatId[desk.id] ?? 'available';
                  const meta = statusMeta(status);
                  const isDisabledForStudent =
                    mode === 'student' && status !== 'available';
                  const isSelected = selectedSeatId === desk.id;

                  return (
                    <button
                      key={desk.id}
                      type="button"
                      disabled={isDisabledForStudent}
                      aria-disabled={isDisabledForStudent}
                      aria-pressed={isSelected}
                      onClick={() => onSelectDesk?.(desk, status)}
                      className={`group flex flex-col justify-between rounded-xl border p-3 text-left transition-all focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)] ${
                        meta.cardClass
                      } ${
                        isSelected
                          ? 'ring-2 ring-[var(--accent-primary)]'
                          : ''
                      } ${
                        isDisabledForStudent
                          ? 'cursor-not-allowed'
                          : 'cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-mono text-sm font-bold text-[var(--text-primary)]">
                          {desk.seatCode}
                        </span>
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${meta.dotClass}`}
                          title={meta.label}
                        />
                      </div>

                      <div className="mt-2 flex flex-wrap gap-1">
                        {status === 'maintenance' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--status-warning)]">
                            <Wrench className="h-3 w-3" />
                            {meta.label}
                          </span>
                        ) : (
                          (desk.features ?? []).slice(0, 3).map((feat) => (
                            <span
                              key={feat}
                              className="inline-flex items-center gap-1 rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]"
                              title={getFeatureShortLabel(feat)}
                            >
                              {renderFeatureIcon(feat)}
                              <span>{getFeatureShortLabel(feat)}</span>
                            </span>
                          ))
                        )}
                      </div>

                      <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-[var(--border-subtle)]/70 pt-1.5">
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                        {desk.dailyPrice > 0 ? (
                          <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                            {desk.dailyPrice} ₺
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-[var(--status-success)]">
                            {t('libraryAdmin.map.freeLabel')}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
