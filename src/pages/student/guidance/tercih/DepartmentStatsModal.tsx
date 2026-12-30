// FILE: src/pages/student/guidance/tercih/DepartmentStatsModal.tsx
import React, { useMemo, useState } from 'react';
import { Filter, GraduationCap, Search } from 'lucide-react';
import { Badge, Button, Input, Modal } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { NormalizedGuidanceDepartment } from '@/lib/utils/legacy-youtube-tercih-normalizer';

export interface DepartmentStatsModalProps {
  open: boolean;
  onClose: () => void;
  departments: readonly NormalizedGuidanceDepartment[];
  onSelectDepartmentQuery: (departmentName: string) => void;
}

interface DeptStatRow {
  departmentName: string;
  scoreType: string;
  programCount: number;
  universityCount: number;
  totalQuota: number;
  minRank: number | null;
  maxRank: number | null;
  avgMinScore: number | null;
}

export const DepartmentStatsModal: React.FC<DepartmentStatsModalProps> = ({
  open,
  onClose,
  departments,
  onSelectDepartmentQuery,
}) => {
  const { formatNumber } = useI18nStore();
  const [search, setSearch] = useState('');

  const rows = useMemo<DeptStatRow[]>(() => {
    const map = new Map<
      string,
      {
        departmentName: string;
        scoreType: string;
        programCount: number;
        unis: Set<string>;
        totalQuota: number;
        minRank: number | null;
        maxRank: number | null;
        scoreSum: number;
        scoreCount: number;
      }
    >();

    for (const d of departments) {
      const key = `${d.departmentName}__${d.scoreType}`;
      const entry = map.get(key) ?? {
        departmentName: d.departmentName,
        scoreType: d.scoreType,
        programCount: 0,
        unis: new Set<string>(),
        totalQuota: 0,
        minRank: null,
        maxRank: null,
        scoreSum: 0,
        scoreCount: 0,
      };
      entry.programCount += 1;
      entry.unis.add(d.universityName);
      if (d.quota !== null) entry.totalQuota += d.quota;
      if (d.minRank !== null) {
        entry.minRank =
          entry.minRank === null ? d.minRank : Math.min(entry.minRank, d.minRank);
        entry.maxRank =
          entry.maxRank === null ? d.minRank : Math.max(entry.maxRank, d.minRank);
      }
      if (d.minScore !== null) {
        entry.scoreSum += d.minScore;
        entry.scoreCount += 1;
      }
      map.set(key, entry);
    }

    const q = search.trim().toLocaleLowerCase('tr-TR');
    return Array.from(map.values())
      .filter((r) =>
        !q ? true : r.departmentName.toLocaleLowerCase('tr-TR').includes(q)
      )
      .map((r) => ({
        departmentName: r.departmentName,
        scoreType: r.scoreType,
        programCount: r.programCount,
        universityCount: r.unis.size,
        totalQuota: r.totalQuota,
        minRank: r.minRank,
        maxRank: r.maxRank,
        avgMinScore:
          r.scoreCount > 0
            ? Math.round((r.scoreSum / r.scoreCount) * 100) / 100
            : null,
      }))
      .sort(
        (a, b) =>
          b.programCount - a.programCount ||
          a.departmentName.localeCompare(b.departmentName, 'tr')
      );
  }, [departments, search]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Bölüm İstatistikleri"
      description="Bölümlerin toplam kontenjanı, açıldığı üniversite sayısı ve Türkiye geneli taban-tavan sıralama aralığı."
      footer={
        <Button variant="outline" onClick={onClose}>
          Kapat
        </Button>
      }
    >
      <div className="space-y-4">
        <Input
          placeholder="Bölüm adı ara (örn. Bilgisayar Mühendisliği, Hukuk, Tıp)..."
          leftAddon={<Search className="h-4 w-4" />}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        {rows.length === 0 ? (
          <p className="text-center text-[length:var(--text-sm)] text-[var(--text-muted)] py-8">
            Eşleşen bölüm istatistiği bulunamadı.
          </p>
        ) : (
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] overflow-x-auto max-h-[55vh]">
            <table className="w-full text-left border-collapse text-[length:var(--text-xs)]">
              <thead className="bg-[var(--bg-surface-elevated)] sticky top-0 border-b border-[var(--border-subtle)] text-[var(--text-muted)] uppercase">
                <tr>
                  <th className="py-2.5 px-3">Bölüm</th>
                  <th className="py-2.5 px-3">Puan</th>
                  <th className="py-2.5 px-3 text-right">Üniversite</th>
                  <th className="py-2.5 px-3 text-right">Kontenjan</th>
                  <th className="py-2.5 px-3 text-right">Sıralama Bandı</th>
                  <th className="py-2.5 px-3 text-right">Ort. Puan</th>
                  <th className="py-2.5 px-3 text-right">Filtre</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {rows.map((row) => (
                  <tr
                    key={`${row.departmentName}_${row.scoreType}`}
                    className="hover:bg-[var(--bg-surface-hover)] transition-colors"
                  >
                    <td className="py-2.5 px-3 font-semibold text-[var(--text-primary)]">
                      <span className="inline-flex items-center gap-1.5">
                        <GraduationCap className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
                        {row.departmentName}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <Badge tone="accent" size="sm">
                        {row.scoreType}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[var(--text-secondary)]">
                      {formatNumber(row.universityCount)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[var(--text-secondary)]">
                      {formatNumber(row.totalQuota)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[var(--text-primary)] font-medium">
                      {row.minRank !== null && row.maxRank !== null
                        ? `#${formatNumber(row.minRank)} – #${formatNumber(row.maxRank)}`
                        : '—'}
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
                          onSelectDepartmentQuery(row.departmentName);
                          onClose();
                        }}
                      >
                        Filtrele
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
