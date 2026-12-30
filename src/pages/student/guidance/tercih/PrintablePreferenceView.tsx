// FILE: src/pages/student/guidance/tercih/PrintablePreferenceView.tsx
import React from 'react';
import { Printer } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { classifyDepartmentRiskBand } from '@/lib/utils/guidance-engines';
import type { NormalizedGuidanceDepartment } from '@/lib/utils/legacy-youtube-tercih-normalizer';

export interface PrintablePreferenceViewProps {
  open: boolean;
  onClose: () => void;
  basket: readonly NormalizedGuidanceDepartment[];
  studentName: string;
  studentRank: number | null;
  scoreType: string;
  aiSummary?: string | null;
}

function bandLabel(band: string): string {
  if (band === 'reach') return 'İddialı';
  if (band === 'target') return 'Hedef';
  if (band === 'safe') return 'Güvenli';
  return '—';
}

export const PrintablePreferenceView: React.FC<
  PrintablePreferenceViewProps
> = ({
  open,
  onClose,
  basket,
  studentName,
  studentRank,
  scoreType,
  aiSummary,
}) => {
  const { formatNumber } = useI18nStore();

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Yazdırılabilir Tercih Listesi (A4 Önizleme)"
      description="ÖSYM tercih başvurusu veya koç/veli görüşmesi için temiz çıktı alabilirsiniz."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Kapat
          </Button>
          <Button
            variant="primary"
            disabled={basket.length === 0}
            leftIcon={<Printer className="h-4 w-4" />}
            onClick={() => window.print()}
          >
            Yazdır / PDF Kaydet
          </Button>
        </>
      }
    >
      <div className="space-y-4 p-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h3 className="text-[length:var(--text-lg)] font-bold text-[var(--text-primary)]">
              FocusON Akademi — Kişisel Tercih Listesi
            </h3>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              Öğrenci: <strong>{studentName}</strong> · Puan Türü:{' '}
              <strong>{scoreType}</strong>
              {studentRank ? (
                <>
                  {' '}
                  · Tahmini Sıralama:{' '}
                  <strong className="tabular-nums">
                    #{formatNumber(studentRank)}
                  </strong>
                </>
              ) : null}
            </p>
          </div>
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
            Tarih: {new Date().toLocaleDateString('tr-TR')}
          </span>
        </div>

        {aiSummary && (
          <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">
              AI Danışman Özeti:{' '}
            </strong>
            {aiSummary}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[length:var(--text-xs)]">
            <thead>
              <tr className="border-b border-[var(--border-strong)] text-[var(--text-muted)] uppercase">
                <th className="py-2 px-2 w-10">#</th>
                <th className="py-2 px-2">Kod</th>
                <th className="py-2 px-2">Üniversite & Bölüm</th>
                <th className="py-2 px-2">Şehir</th>
                <th className="py-2 px-2 text-right">Taban Sıra</th>
                <th className="py-2 px-2 text-right">Kontenjan</th>
                <th className="py-2 px-2 text-right">Band</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {basket.map((item, idx) => (
                <tr key={item.id}>
                  <td className="py-2 px-2 font-bold tabular-nums text-[var(--text-primary)]">
                    {idx + 1}
                  </td>
                  <td className="py-2 px-2 font-mono text-[var(--text-secondary)]">
                    {item.programCode ?? '—'}
                  </td>
                  <td className="py-2 px-2">
                    <p className="font-semibold text-[var(--text-primary)]">
                      {item.universityName}
                    </p>
                    <p className="text-[var(--text-secondary)]">
                      {item.departmentName}
                      {item.scholarshipType ? ` (${item.scholarshipType})` : ''}
                    </p>
                  </td>
                  <td className="py-2 px-2 text-[var(--text-secondary)]">
                    {item.city}
                  </td>
                  <td className="py-2 px-2 text-right tabular-nums font-medium text-[var(--text-primary)]">
                    {item.minRank !== null ? formatNumber(item.minRank) : '—'}
                  </td>
                  <td className="py-2 px-2 text-right tabular-nums text-[var(--text-secondary)]">
                    {item.quota !== null ? formatNumber(item.quota) : '—'}
                  </td>
                  <td className="py-2 px-2 text-right font-medium text-[var(--text-primary)]">
                    {bandLabel(classifyDepartmentRiskBand(item.minRank, studentRank))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
};
