// FILE: src/components/program/task-pool/TaskPoolRightSidebar.tsx
import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Repeat,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { PersistentTaskPoolItem } from '@/lib/services/program-studio-extras.service';
import type { StudentActiveBookOption } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  DynamicProgramTaskTypeConfig,
  DynamicSubjectMultiplierSummary,
  ExtendedWeeklyProgramBlock,
} from '@/lib/utils/program-calculations';
import type { SpacedRepetitionModel } from '@/lib/utils/program-spaced-repetition';
import {
  getDayOfWeekFromIsoDate,
  type IstanbulWeekDescriptor,
  type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockEditorDraftValue } from '../ProgramBlockEditorModal';
import type { TaskPoolInsertOptions } from '../TaskPoolModal';
import { TaskPoolBrowseTabs } from './TaskPoolBrowseTabs';
import { type TaskPoolTabId, useTaskPoolController } from './useTaskPoolController';

export interface TaskPoolRightSidebarProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  requestedTab?: { tab: TaskPoolTabId; seq: number } | null;
  defaultDayOfWeek: ProgramDayOfWeek;
  weekDescriptor: IstanbulWeekDescriptor;
  coachUid: string | null;
  studentDisplayName: string;
  existingWeekBlocks: readonly ExtendedWeeklyProgramBlock[];
  existingDayLoadMinutes: Readonly<Record<number, number>>;
  subjectMultipliers?: DynamicSubjectMultiplierSummary | null;
  availableTaskTypes: readonly DynamicProgramTaskTypeConfig[];
  studentActiveBooks: readonly StudentActiveBookOption[];
  studentTrackId?: string | null;
  canLockBlocks: boolean;
  repetitionModel?: SpacedRepetitionModel;
  stagedItems: readonly PersistentTaskPoolItem[];
  onChangeStagedItems: (next: PersistentTaskPoolItem[]) => void;
  onInsertBlocks: (
    blocks: readonly ProgramBlockEditorDraftValue[],
    options?: TaskPoolInsertOptions
  ) => void;
}

const INPUT_CLS =
  'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none';

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]';

export const TaskPoolRightSidebar: React.FC<TaskPoolRightSidebarProps> = ({
  isOpen,
  onToggleOpen,
  onClose,
  requestedTab,
  defaultDayOfWeek,
  weekDescriptor,
  coachUid,
  studentDisplayName,
  existingWeekBlocks,
  existingDayLoadMinutes,
  subjectMultipliers,
  availableTaskTypes,
  studentActiveBooks,
  studentTrackId,
  canLockBlocks,
  repetitionModel = 'daily_1_3_7_14_30',
  stagedItems,
  onChangeStagedItems,
  onInsertBlocks,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const controller = useTaskPoolController({
    isActive: isOpen,
    defaultDayOfWeek,
    existingWeekBlocks,
    availableTaskTypes,
    studentTrackId,
    canLockBlocks,
    stagedItems,
    onChangeStagedItems,
    onInsertBlocks,
    keepPanelOpenOnInsert: true,
  });

  useEffect(() => {
    if (!requestedTab) return;
    controller.setActiveTab(requestedTab.tab);
    if (requestedTab.tab === 'pool_ai') {
      controller.setDistributionMode('ai_distribute');
    }
  }, [requestedTab?.seq]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && typeof window !== 'undefined' && window.innerWidth < 1280) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const quickTargetDayLabel = useMemo(() => {
    const dayMeta = weekDescriptor.days.find((d) => d.dayOfWeek === controller.singleDay);
    const realDow = dayMeta ? getDayOfWeekFromIsoDate(dayMeta.dateIso) : controller.singleDay;
    return t(`weeklyProgram.daysShort.${realDow}`);
  }, [weekDescriptor.days, controller.singleDay, t]);

  const tabItems = useMemo<Array<{ id: TaskPoolTabId; label: string; count?: number }>>(
    () => [
      { id: 'curriculum', label: 'Müfredat' },
      { id: 'books_resources', label: 'Kitap / YT', count: studentActiveBooks.length > 0 ? studentActiveBooks.length : undefined },
      { id: 'quick_routines', label: 'Rutin' },
      { id: 'pool_ai', label: 'Havuz & AI', count: stagedItems.length > 0 ? stagedItems.length : undefined },
    ],
    [studentActiveBooks.length, stagedItems.length]
  );

  const distributionSummary = useMemo(() => {
    const modeLabel =
      controller.distributionMode === 'ai_distribute'
        ? 'AI Dağıt'
        : controller.distributionMode === 'single_day'
          ? `Tek Gün (${quickTargetDayLabel})`
          : `Dengeli (${controller.selectedDays.length} gün)`;
    return `${modeLabel} · ${controller.defaultMinutes} dk · ${controller.defaultQuestions} soru`;
  }, [
    controller.distributionMode,
    controller.selectedDays.length,
    controller.defaultMinutes,
    controller.defaultQuestions,
    quickTargetDayLabel,
  ]);

  const renderPanelContent = (isDrawer: boolean) => (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-surface)] min-w-0">
      {/* Üst Başlık */}
      <header className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
          <h2 id={isDrawer ? undefined : headingId} className="truncate text-sm font-semibold text-[var(--text-primary)]">
            {t('weeklyProgram.taskPool.title')}
          </h2>
          {stagedItems.length > 0 && (
            <span className="shrink-0 rounded-[var(--radius-sm)] bg-[var(--accent-primary-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums">
              {stagedItems.length}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          title={isDrawer ? t('weeklyProgram.editor.closeAria') : 'Sağ menüyü daralt'}
          aria-label={isDrawer ? t('weeklyProgram.editor.closeAria') : 'Görev havuzu sağ menüsünü daralt'}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] ${FOCUS_RING}`}
        >
          {isDrawer ? (
            <X className="h-4 w-4" aria-hidden="true" />
          ) : (
            <PanelRightClose className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </header>

      {/* Hızlı Ekle Hedef Gün Şeridi */}
      <div className="flex flex-col gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/45 px-3.5 py-2 shrink-0">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-[var(--text-secondary)]">Hızlı Ekle (+) Hedef Günü</span>
          <span className="text-[10px] text-[var(--text-muted)]">Seç &amp; programa anında ekle</span>
        </div>
        <div className="grid grid-cols-7 gap-1" role="group" aria-label="Hızlı ekleme hedef günü">
          {weekDescriptor.days.map((d) => {
            const realDow = getDayOfWeekFromIsoDate(d.dateIso);
            const active = controller.singleDay === d.dayOfWeek;
            return (
              <button
                key={d.dayOfWeek}
                type="button"
                aria-pressed={active}
                onClick={() => controller.setSingleDay(d.dayOfWeek)}
                className={`h-7 rounded-[var(--radius-sm)] border text-[11px] font-medium transition-colors ${FOCUS_RING} ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t(`weeklyProgram.daysShort.${realDow}`)}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4 Sekmeli Yan Menü Gezinme Çubuğu */}
      <nav
        aria-label="Görev havuzu kategorileri"
        className="grid grid-cols-4 border-b border-[var(--border-subtle)] px-2 pt-1.5 shrink-0"
      >
        {tabItems.map((tab) => {
          const active = controller.activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                controller.setActiveTab(tab.id);
                if (tab.id === 'pool_ai') controller.setDistributionMode('ai_distribute');
              }}
              className={`relative flex items-center justify-center gap-1 border-b-2 px-1 pb-2 pt-1 text-[11px] font-medium whitespace-nowrap transition-colors ${FOCUS_RING} ${
                active
                  ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="truncate">{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`shrink-0 rounded-[var(--radius-sm)] px-1 text-[10px] font-semibold tabular-nums ${
                    active
                      ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Kaydırılabilir Görev Seçim Alanı */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 min-w-0">
        <TaskPoolBrowseTabs
          controller={controller}
          coachUid={coachUid}
          studentDisplayName={studentDisplayName}
          weekDescriptor={weekDescriptor}
          existingDayLoadMinutes={existingDayLoadMinutes}
          subjectMultipliers={subjectMultipliers}
          studentActiveBooks={studentActiveBooks}
          studentTrackId={studentTrackId}
          stagedItems={stagedItems}
          onChangeStagedItems={onChangeStagedItems}
          quickTargetDayLabel={quickTargetDayLabel}
        />
      </div>

      {/* Katlanabilir Toplu Dağıtım & Varsayılan Ayarlar */}
      <section className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/50 shrink-0">
        <button
          type="button"
          onClick={() => setIsSettingsOpen((prev) => !prev)}
          aria-expanded={isSettingsOpen}
          className={`flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-[11px] transition-colors hover:bg-[var(--bg-surface-hover)] ${FOCUS_RING}`}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <span className="truncate font-medium text-[var(--text-secondary)] tabular-nums">
              {distributionSummary}
            </span>
          </span>
          {isSettingsOpen ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          )}
        </button>

        {isSettingsOpen && (
          <div className="flex flex-col gap-2.5 border-t border-[var(--border-subtle)] px-3.5 py-2.5">
            <div className="grid grid-cols-3 gap-1.5">
              <div className="col-span-3">
                <label className="mb-1 block text-[10px] font-medium text-[var(--text-muted)]">
                  {t('weeklyProgram.taskPool.batchSettingsTitle')}
                </label>
                <select
                  value={controller.taskTypeOverride}
                  onChange={(e) => controller.setTaskTypeOverride(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="auto">{t('weeklyProgram.taskPool.taskTypeAuto')}</option>
                  {controller.taskTypeList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.labelTr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-medium text-[var(--text-muted)]">Dakika</label>
                <input
                  type="number"
                  min={5}
                  max={360}
                  value={controller.defaultMinutes}
                  onChange={(e) =>
                    controller.setDefaultMinutes(Math.min(360, Math.max(5, Number(e.target.value) || 45)))
                  }
                  className={`${INPUT_CLS} tabular-nums`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-medium text-[var(--text-muted)]">Soru</label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={controller.defaultQuestions}
                  onChange={(e) =>
                    controller.setDefaultQuestions(Math.min(500, Math.max(0, Number(e.target.value) || 0)))
                  }
                  className={`${INPUT_CLS} tabular-nums`}
                />
              </div>
              {canLockBlocks && (
                <div className="flex flex-col justify-end gap-1 text-[11px] text-[var(--text-primary)]">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={controller.lockBlocks}
                      onChange={(e) => controller.setLockBlocks(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                    />
                    <span className="truncate">Kilitle</span>
                  </label>
                </div>
              )}
            </div>

            {canLockBlocks && (
              <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={controller.enableSpacedRep}
                  onChange={(e) => controller.setEnableSpacedRep(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                />
                <Repeat className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>
                  {repetitionModel === 'milestone_4w_12w'
                    ? 'Tekrar Planı (4. & 12. Hafta)'
                    : t('weeklyProgram.block.spacedRepetitionEnabledBadge')}
                </span>
              </label>
            )}

            <div className="flex flex-col gap-1.5 border-t border-[var(--border-subtle)] pt-2">
              <span className="text-[10px] font-medium text-[var(--text-muted)]">
                Toplu Havuz Dağıtım Modu
              </span>
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => controller.setDistributionMode('single_day')}
                  className={`h-7 rounded-[var(--radius-sm)] border px-1.5 text-[11px] font-medium transition-colors ${
                    controller.distributionMode === 'single_day'
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  Tek Gün
                </button>
                <button
                  type="button"
                  onClick={() => controller.setDistributionMode('spread_balanced')}
                  className={`h-7 rounded-[var(--radius-sm)] border px-1.5 text-[11px] font-medium transition-colors ${
                    controller.distributionMode === 'spread_balanced'
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  Dengeli
                </button>
                <button
                  type="button"
                  onClick={() => {
                    controller.setDistributionMode('ai_distribute');
                    controller.setActiveTab('pool_ai');
                  }}
                  className={`inline-flex h-7 items-center justify-center gap-1 rounded-[var(--radius-sm)] border px-1.5 text-[11px] font-medium transition-colors ${
                    controller.distributionMode === 'ai_distribute'
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Bot className="h-3 w-3" aria-hidden="true" />
                  <span>AI Dağıt</span>
                </button>
              </div>

              {controller.distributionMode === 'spread_balanced' && (
                <div className="grid grid-cols-7 gap-1 pt-0.5" aria-label={t('weeklyProgram.taskPool.selectTargetDaysLabel')}>
                  {weekDescriptor.days.map((d) => {
                    const realDow = getDayOfWeekFromIsoDate(d.dateIso);
                    const active = controller.selectedDays.includes(d.dayOfWeek);
                    return (
                      <button
                        key={d.dayOfWeek}
                        type="button"
                        aria-pressed={active}
                        onClick={() => controller.toggleSpreadDay(d.dayOfWeek)}
                        className={`h-6 rounded-[var(--radius-sm)] border text-[10px] font-medium transition-colors ${
                          active
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {t(`weeklyProgram.daysShort.${realDow}`)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Sabit Alt Aksiyon Çubuğu */}
      <footer className="flex flex-col gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-[var(--text-secondary)] tabular-nums">
            {t('weeklyProgram.taskPool.selectedCount', {
              count: stagedItems.length,
              minutes: controller.estimatedTotalMinutes,
            })}
          </span>
          {stagedItems.length > 0 && (
            <button
              type="button"
              onClick={controller.clearPool}
              className="text-[11px] font-medium text-[var(--text-muted)] underline-offset-2 hover:text-[var(--status-danger)] hover:underline"
            >
              Temizle
            </button>
          )}
        </div>
        <button
          type="button"
          disabled={!controller.canInsert}
          onClick={controller.handleConfirmInsert}
          className={`inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
        >
          <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {controller.isAiMode
              ? `AI Planını Uygula (${controller.aiPreview?.assignments.length ?? 0})`
              : stagedItems.length > 0
                ? t('weeklyProgram.taskPool.insertButton', { count: stagedItems.length })
                : 'Havuzdan Toplu Ekle'}
          </span>
        </button>
      </footer>
    </div>
  );

  return (
    <>
      {/* Masaüstü Sabit Sağ Yan Menü (>= xl) */}
      {isOpen ? (
        <aside
          aria-labelledby={headingId}
          className="hidden xl:flex xl:flex-col w-[372px] 2xl:w-[400px] shrink-0 sticky top-4 h-[calc(100dvh-2rem)] overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] print:hidden"
        >
          {renderPanelContent(false)}
        </aside>
      ) : (
        <div className="hidden xl:flex shrink-0 sticky top-4 self-start print:hidden">
          <button
            type="button"
            onClick={onToggleOpen}
            title="Görev Havuzu sağ menüsünü aç"
            aria-label="Görev Havuzu sağ menüsünü aç"
            className={`flex w-11 flex-col items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-3.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] ${FOCUS_RING}`}
          >
            <PanelRightOpen className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            {stagedItems.length > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-1 text-[10px] font-semibold text-[var(--text-on-accent)] tabular-nums">
                {stagedItems.length}
              </span>
            )}
            <span className="text-[11px] font-semibold tracking-wide [writing-mode:vertical-rl] rotate-180 whitespace-nowrap">
              {t('weeklyProgram.taskPool.title')}
            </span>
          </button>
        </div>
      )}

      {/* Mobil / Tablet Sağdan Açılan Çekmece (< xl) */}
      {isOpen && (
        <div className="fixed inset-0 z-[var(--z-modal)] flex justify-end bg-[var(--bg-overlay)] backdrop-blur-[2px] xl:hidden print:hidden">
          <button
            type="button"
            aria-label={t('weeklyProgram.editor.closeAria')}
            onClick={onClose}
            className="flex-1 cursor-default"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t('weeklyProgram.taskPool.title')}
            className="flex h-full w-full max-w-md flex-col border-l border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]"
          >
            {renderPanelContent(true)}
          </aside>
        </div>
      )}
    </>
  );
};
