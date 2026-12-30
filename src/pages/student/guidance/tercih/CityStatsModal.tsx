// FILE: src/pages/student/guidance/tercih/CityStatsModal.tsx
import React, { useMemo, useState } from 'react';
import { Building2, Filter, MapPin, Search } from 'lucide-react';
import { Button, Input, Modal } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { NormalizedGuidanceDepartment } from '@/lib/utils/legacy-youtube-tercih-normalizer';

export interface CityStatsModalProps {
  open: boolean;
  onClose: () => void;
  departments: readonly NormalizedGuidanceDepartment[];
  onSelectCityFilter: (city: string) => void;
}

interface CityStatRow {
  city: string;
  programCount: number;
  universityCount: number;
  devletCount: number;
  vakifCount: number;
  totalQuota: number;
  bestRank: number | null;
  avgMinScore: number | null;
}

export const CityStatsModal: React.FC<CityStatsModalProps> = ({
  open,
  onClose,
  departments,
  onSelectCityFilter,
}) => {
  const { formatNumber } = useI18nStore();
  const [search, setSearch] = useState('');

  const cityRows = useMemo<CityStatRow[]>(() => {
    const map = new Map<
      string,
      {
        city: string;
        programCount: number;
        unis: Set<string>;
        devlet: number;
        vakif: number;
        quota: number;
        bestRank: number | null;
        scoreSum: number;
        scoreCount: number;
      }
    >();

    for (const d of departments) {
      const entry = map.get(d.city) ?? {
        city: d.city,
        programCount: 0,
        unis: new Set<string>(),
        devlet: 0,
        vakif: 0,
        quota: 0,
        bestRank: null,
        scoreSum: 0,
        scoreCount: 0,
      };
      entry.programCount += 1;
      entry.unis.add(d.universityName);
      if (d.universityType === 'devlet') entry.devlet += 1;
      if (d.universityType === 'vakif') entry.vakif += 1;
      if (d.quota !== null) entry.quota += d.quota;
      if (d.minRank !== null) {
        entry.bestRank =
          entry.bestRank === null ? d.minRank : Math.min(entry.bestRank, d.minRank);
      }
      if (d.minScore !== null) {
        entry.scoreSum += d.minScore;
        entry.scoreCount += 1;
      }
      map.set(d.city, entry);
    }

    const q = search.trim().toLocaleLowerCase('tr-TR');
    return Array.from(map.values())
      .filter((r) => (!q ? true : r.city.toLocaleLowerCase('tr-TR').includes(q)))
      .map((r) => ({
        city: r.city,
        programCount: r.programCount,
        universityCount: r.unis.size,
        devletCount: r.devlet,
        vakifCount: r.vakif,
        totalQuota: r.quota,
        bestRank: r.bestRank,
        avgMinScore:
          r.scoreCount > 0
            ? Math.round((r.scoreSum / r.scoreCount) * 100) / 100
            : null,
      }))
      .sort((a, b) => b.programCount - a.programCount || a.city.localeCompare(b.city, 'tr'));
  }, [departments, search]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Şehir İstatistikleri"
      description="Mevcut arama kapsamındaki programların şehirlere göre üniversite, devlet/vakıf, kontenjan ve taban sıralama dağılımı."
      footer={
        <Button variant="outline" onClick={onClose}>
          Kapat
        </Button>
      }
    >
      <div className="space-y-4">
        <Input
          placeholder="Şehir ara (örn. İstanbul, Ankara, İzmir)..."
          leftAddon={<Search className="h-4 w-4" />}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        {cityRows.length === 0 ? (
          <p className="text-center text-[length:var(--text-sm)] text-[var(--text-muted)] py-8">
            Eşleşen şehir istatistiği bulunamadı.
          </p>
        ) : (
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] overflow-x-auto max-h-[55vh]">
            <table className="w-full text-left border-collapse text-[length:var(--text-xs)]">
              <thead className="bg-[var(--bg-surface-elevated)] sticky top-0 border-b border-[var(--border-subtle)] text-[var(--text-muted)] uppercase">
                <tr>
                  <th className="py-2.5 px-3">Şehir</th>
                  <th className="py-2.5 px-3 text-right">Üniversite</th>
                  <th className="py-2.5 px-3 text-right">Program</th>
                  <th className="py-2.5 px-3 text-right">Devlet / Vakıf</th>
                  <th className="py-2.5 px-3 text-right">Kontenjan</th>
                  <th className="py-2.5 px-3 text-right">En İyi Sıra</th>
                  <th className="py-2.5 px-3 text-right">Ort. Puan</th>
                  <th className="py-2.5 px-3 text-right">Filtre</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {cityRows.map((row) => (
                  <tr
                    key={row.city}
                    className="hover:bg-[var(--bg-surface-hover)] transition-colors"
                  >
                    <td className="py-2.5 px-3 font-semibold text-[var(--text-primary)]">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
                        {row.city}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1 justify-end">
                        <Building2 className="h-3 w-3" />
                        {formatNumber(row.universityCount)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatNumber(row.programCount)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[var(--text-secondary)]">
                      {formatNumber(row.devletCount)} / {formatNumber(row.vakifCount)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[var(--text-secondary)]">
                      {formatNumber(row.totalQuota)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-medium text-[var(--text-primary)]">
                      {row.bestRank !== null ? `#${formatNumber(row.bestRank)}` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[var(--accent-primary)] font-semibold">
                      {row.avgMinScore !== null ? formatNumber(row.avgMinScore) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon={<Filter className="h-3 w-3" />}
                        onClick={() => {
                          onSelectCityFilter(row.city);
                          onClose();
                        }}
                      >
                        Seç
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
};
