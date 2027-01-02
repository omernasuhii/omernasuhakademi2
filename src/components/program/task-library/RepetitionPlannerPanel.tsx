// FILE: src/components/program/task-library/RepetitionPlannerPanel.tsx
import React from 'react';
import { BookOpen, EyeOff, Sparkles } from 'lucide-react';
import type { RepetitionStartStep } from '@/lib/utils/program-calculations';
import type { TaskLibraryRepetitionConfig } from './task-library-drag';

export interface RepetitionPlannerPanelProps {
  config: TaskLibraryRepetitionConfig;
  onChange: (next: TaskLibraryRepetitionConfig) => void;
  onHide: () => void;
}

const STEPS: ReadonlyArray<{ id: RepetitionStartStep; label: string; hint: string }> = [
  {
    id: 'level1',
    label: '1. ADIM',
    hint: 'Aynı anda 1. Ay (4. Hafta) ve 3. Ay (12. Hafta) tekrarlarını otomatik oluşturur.',
  },
  {
    id: 'level2',
    label: '2. ADIM',
    hint: 'Görev 2. Adım (4. Hafta) olarak eklenir ve 8 hafta sonraki 3. Ay tekrarını planlar.',
  },
  {
    id: 'level3',
    label: '3. ADIM',
    hint: 'Görev doğrudan 3. Adım (12. Hafta) olarak eklenir ve sonraki adımları tetiklemez.',
  },
];

export const RepetitionPlannerPanel: React.FC<RepetitionPlannerPanelProps> = ({
  config,
  onChange,
  onHide,
}) => {
  const activeStepMeta = STEPS.find((s) => s.id === config.startingRepeatLevel) ?? STEPS[0];

  return (
    <div
      className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/70 p-3"
      aria-label="Tekrar Planlayıcı"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
          <h3 className="truncate text-[11px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
            TEKRAR PLANLAYICI
          </h3>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onHide}
            title="Tekrarlayıcı panelini gizle"
            aria-label="Tekrarlayıcı panelini gizle"
            className="inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={config.enabled}
            aria-label="Tekrar Planlayıcıyı aç veya kapat"
            onClick={() => onChange({ ...config, enabled: !config.enabled })}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
              config.enabled ? 'bg-[var(--accent-primary)]' : 'bg-[var(--border-strong)]'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-[var(--bg-surface)] shadow-sm transition-transform ${
                config.enabled ? 'translate-x-4' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
      </div>

      {config.enabled ? (
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Başlangıç Tekrar Adımı
            </span>
            <div className="grid grid-cols-3 gap-1">
              {STEPS.map((st) => {
                const active = config.startingRepeatLevel === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChange({ ...config, startingRepeatLevel: st.id })}
                    className={`rounded-[var(--radius-sm)] border px-1.5 py-1.5 text-[10px] font-bold uppercase tracking-wider transition-colors ${
                      active
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] leading-snug text-[var(--text-muted)]">{activeStepMeta.hint}</p>
          </div>

          <div className="flex flex-col gap-1 border-t border-[var(--border-subtle)] pt-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                <BookOpen className="h-3 w-3 text-[var(--status-success)]" aria-hidden="true" />
                <span>SANAL KİTAP DESTEĞİ</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={config.allowVirtualBooks}
                aria-label="Sanal kitap desteğini aç veya kapat"
                onClick={() => onChange({ ...config, allowVirtualBooks: !config.allowVirtualBooks })}
                className={`relative inline-flex h-4 w-8 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
                  config.allowVirtualBooks ? 'bg-[var(--status-success)]' : 'bg-[var(--border-strong)]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-[var(--bg-surface)] shadow-sm transition-transform ${
                    config.allowVirtualBooks ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
            <p className="text-[10px] leading-snug text-[var(--text-muted)]">
              Öğrencinin 2. ve 3. kitabı kayıtlı değilse &ldquo;Planlanan Kitap&rdquo; adıyla tekrar hedefleri ekler.
            </p>
          </div>
        </div>
      ) : (
        <p className="text-[10px] leading-snug text-[var(--text-muted)]">
          Açıldığında sürüklenen veya eklenen soru/konu görevleri için 4. Hafta ve 12. Hafta tekrarları otomatik planlanır.
        </p>
      )}
    </div>
  );
};
