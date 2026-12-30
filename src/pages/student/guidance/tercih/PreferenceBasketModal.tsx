// FILE: src/pages/student/guidance/tercih/PreferenceBasketModal.tsx
import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Printer,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Badge, Button, ConfirmModal, Modal } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  classifyDepartmentRiskBand,
  MAX_TERCIH_BASKET_ITEMS,
  reorderBasketItem,
  type TercihRiskBand,
} from '@/lib/utils/guidance-engines';
import type { NormalizedGuidanceDepartment } from '@/lib/utils/legacy-youtube-tercih-normalizer';

export interface PreferenceBasketModalProps {
  open: boolean;
  onClose: () => void;
  basket: readonly NormalizedGuidanceDepartment[];
  studentRank: number | null;
  isLoadingAi: boolean;
  onChangeBasket: (next: NormalizedGuidanceDepartment[]) => void;
  onOpenPrintPreview: () => void;
  onRequestAiAudit: () => void;
}

function renderBandBadge(band: TercihRiskBand): React.ReactNode {
  if (band === 'reach') return <Badge tone="warning" size="sm">İddialı</Badge>;
  if (band === 'target') return <Badge tone="accent" size="sm">Hedef</Badge>;
  if (band === 'safe') return <Badge tone="success" size="sm">Güvenli</Badge>;
  return null;
}

export const PreferenceBasketModal: React.FC<PreferenceBasketModalProps> = ({
  open,
  onClose,
  basket,
  studentRank,
  isLoadingAi,
  onChangeBasket,
  onOpenPrintPreview,
  onRequestAiAudit,
}) => {
  const { formatNumber } = useI18nStore();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const distribution = useMemo(() => {
    let reach = 0;
    let target = 0;
    let safe = 0;
    for (const item of basket) {
      const band = classifyDepartmentRiskBand(item.minRank, studentRank);
      if (band === 'reach') reach += 1;
      else if (band === 'target') target += 1;
      else if (band === 'safe') safe += 1;
    }
    return { reach, target, safe };
  }, [basket, studentRank]);

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="xl"
        title={`Tercih Sepeti (${basket.length}/${MAX_TERCIH_BASKET_ITEMS})`}
        description="ÖSYM 24 tercih hakkınızı sıralayın, risk dengesini kontrol edin, Gemini AI ile değerlendirin veya yazdırılabilir listeye geçin."
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div>
              {basket.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmClearOpen(true)}
                >
                  Sepeti Temizle
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                loading={isLoadingAi}
                leftIcon={<Sparkles className="h-4 w-4" />}
                onClick={onRequestAiAudit}
              >
                AI ile Analiz Et
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={basket.length === 0}
                leftIcon={<Printer className="h-4 w-4" />}
                onClick={() => {
                  onClose();
                  onOpenPrintPreview();
                }}
              >
                Yazdırılabilir Liste
              </Button>
              <Button variant="primary" size="sm" onClick={onClose}>
                Tamam
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {studentRank && basket.length > 0 && (
            <div className="grid grid-cols-3 gap-3 p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-center">
              <div>
                <p className="text-[11px] text-[var(--text-muted)]">İddialı / Hayal</p>
                <p className="text-base font-bold text-[var(--status-warning)] tabular-nums">
                  {distribution.reach}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-muted)]">Hedef Bandı</p>
                <p className="text-base font-bold text-[var(--accent-primary)] tabular-nums">
                  {distribution.target}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-muted)]">Güvenli</p>
                <p className="text-base font-bold text-[var(--status-success)] tabular-nums">
                  {distribution.safe}
                </p>
              </div>
            </div>
          )}

          {basket.length === 0 ? (
            <div className="text-center py-10 space-y-1">
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                Tercih sepetiniz henüz boş
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                Bölüm kartlarındaki &quot;Sepete Ekle&quot; butonlarıyla 24 tercihe kadar listenizi oluşturabilirsiniz.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[52vh] overflow-y-auto pr-1">
              {basket.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary-soft)] text-[length:var(--text-xs)] font-bold text-[var(--accent-primary)] tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                        {item.universityName}
                      </p>
                      <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate">
                        {item.departmentName} · {item.city} · {item.scoreType}
                        {item.minRank !== null
                          ? ` · #${formatNumber(item.minRank)}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {renderBandBadge(
                      classifyDepartmentRiskBand(item.minRank, studentRank)
                    )}
                    <button
                      type="button"
                      disabled={idx === 0}
                      aria-label="Yukarı taşı"
                      onClick={() =>
                        onChangeBasket(reorderBasketItem([...basket], idx, -1))
                      }
                      className="h-7 w-7 inline-flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === basket.length - 1}
                      aria-label="Aşağı taşı"
                      onClick={() =>
                        onChangeBasket(reorderBasketItem([...basket], idx, 1))
                      }
                      className="h-7 w-7 inline-flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Sepetten çıkar"
                      onClick={() =>
                        onChangeBasket(basket.filter((b) => b.id !== item.id))
                      }
                      className="h-7 w-7 inline-flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmModal
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          onChangeBasket([]);
          setConfirmClearOpen(false);
        }}
        title="Tercih Sepetini Temizle"
        description="Sepetinizdeki tüm tercihler kaldırılacak. Devam etmek istiyor musunuz?"
        confirmLabel="Temizle"
      />
    </>
  );
};
