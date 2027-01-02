// FILE: src/components/program/WeeklyProgramHeader.tsx
import React, { useEffect, useId, useState } from 'react';
import {
  AlertCircle, AlertTriangle, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight,
  Clock, Copy, Eye, FileEdit, Flame, Forward, Layers, LayoutTemplate, Loader2, Lock, PlaySquare, Plus,
  Printer, RotateCcw, Save, Send, Unlock, X,
} from 'lucide-react';
import type { DraftAutoSaveStatus } from '@/hooks/useWeeklyProgramStudio';
import type { WeeklyProgramPublishState } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { SpacedRepetitionModel } from '@/lib/utils/program-spaced-repetition';
import type { IstanbulWeekDescriptor } from '@/lib/utils/weekly-program-calendar';
import type { WeeklyProgramPermissionSet } from '@/lib/utils/weekly-program-engine';

export interface WeeklyProgramHeaderProps {
  weekDescriptor: IstanbulWeekDescriptor;
  studentDisplayName?: string | null;
  permissions: WeeklyProgramPermissionSet;
  coachGoalNote: string | null;
  hasUnsavedChanges: boolean;
  hasExternalServerUpdate: boolean;
  isSavingPlan: boolean;
  isCarryingOver: boolean;
  conflictCount: number;
  errorMessage?: string | null;
  publishState?: WeeklyProgramPublishState;
  hasPendingDraftRevision?: boolean;
  autoSaveStatus?: DraftAutoSaveStatus;
  lastAutoSavedAtMs?: number | null;
  taskPoolCount?: number;
  isTaskPoolOpen?: boolean;
  repetitionModel?: SpacedRepetitionModel;
  isSavingDraft?: boolean;
  isPublishing?: boolean;
  isCopyingWeek?: boolean;
  weightedWeeklyPercent?: number;
  streakQualifiedDaysCount?: number;
  spacedRepetitionBlockCount?: number;
  allowStudentSelfProgramTasks?: boolean;
  isUpdatingStudentSelfPermission?: boolean;
  onToggleStudentSelfProgramTasks?: (next: boolean) => void;
  onPrevDay?: () => void;
  onNextDay?: () => void;
  onPrevWeek: () => void;
  onNextWeek: () => void;
  onCurrentWeek: () => void;
  onSelectStartDate?: (dateIso: string) => void;
  onCoachGoalNoteChange: (note: string | null) => void;
  onChangeRepetitionModel?: (model: SpacedRepetitionModel) => void;
  onOpenAddBlock: () => void;
  onOpenTaskPool?: () => void;
  onOpenYoutubeDistributor?: () => void;
  onOpenTemplates?: () => void;
  onOpenCarryOver?: () => void;
  onOpenCopyWeek?: () => void;
  onPrint?: () => void;
  onSaveDraft: () => void;
  onSaveCoachDraft?: () => void;
  onPublishProgram?: (options: {
    applySpacedRepetition: boolean;
    repetitionModel: SpacedRepetitionModel;
    syncBooksOnPublish: boolean;
    notifyStudent: boolean;
  }) => void;
  onDiscardDraft: () => void;
  onAcceptLatestServer: () => void;
  onForceSaveDraft: () => void;
  onClearError?: () => void;
}

const MONTH_SHORT_FMT = new Intl.DateTimeFormat('tr-TR', { month: 'short', timeZone: 'UTC' });
const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]';
const ICON_NAV_BTN = `inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] ${FOCUS_RING}`;
const OUTLINE_BTN = `inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] disabled:cursor-not-allowed disabled:opacity-55 ${FOCUS_RING}`;

function parseIsoUtcNoon(isoDate: string): { year: number; month: number; day: number; date: Date } | null {
  const parts = isoDate.split('-').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [year, month, day] = parts;
  return { year, month, day, date: new Date(Date.UTC(year, month - 1, day, 12, 0, 0)) };
}

/** İki ISO tarih (`YYYY-MM-DD`) arasındaki haftayı kısa Türkçe aralık olarak biçimlendirir. */
export function formatWeekRangeLabel(weekStartIso: string, weekEndIso: string): string {
  const start = parseIsoUtcNoon(weekStartIso);
  const end = parseIsoUtcNoon(weekEndIso);
  if (!start || !end) return `${weekStartIso} – ${weekEndIso}`;
  const startMonth = MONTH_SHORT_FMT.format(start.date);
  const endMonth = MONTH_SHORT_FMT.format(end.date);
  if (start.year === end.year && start.month === end.month) return `${start.day} – ${end.day} ${endMonth} ${end.year}`;
  if (start.year === end.year) return `${start.day} ${startMonth} – ${end.day} ${endMonth} ${end.year}`;
  return `${start.day} ${startMonth} ${start.year} – ${end.day} ${endMonth} ${end.year}`;
}

export const WeeklyProgramHeader: React.FC<WeeklyProgramHeaderProps> = ({
  weekDescriptor, studentDisplayName, permissions, coachGoalNote, hasUnsavedChanges,
  hasExternalServerUpdate, isSavingPlan, isCarryingOver, conflictCount, errorMessage,
  publishState = 'published', hasPendingDraftRevision = false,
  autoSaveStatus = 'idle', lastAutoSavedAtMs = null, taskPoolCount = 0, isTaskPoolOpen = false,
  repetitionModel = 'daily_1_3_7_14_30',
  isSavingDraft = false,
  isPublishing = false, isCopyingWeek = false, weightedWeeklyPercent,
  streakQualifiedDaysCount, spacedRepetitionBlockCount = 0,
  allowStudentSelfProgramTasks = true, isUpdatingStudentSelfPermission = false, onToggleStudentSelfProgramTasks,
  onPrevDay, onNextDay, onPrevWeek, onNextWeek, onCurrentWeek, onSelectStartDate,
  onCoachGoalNoteChange, onChangeRepetitionModel, onOpenAddBlock, onOpenTaskPool,
  onOpenYoutubeDistributor, onOpenTemplates, onOpenCarryOver, onOpenCopyWeek, onPrint, onSaveDraft,
  onSaveCoachDraft, onPublishProgram, onDiscardDraft, onAcceptLatestServer,
  onForceSaveDraft, onClearError,
}) => {
  const { t } = useI18nStore();
  const goalInputId = useId();
  const [isPublishPanelOpen, setIsPublishPanelOpen] = useState(false);
  const [applySpacedRepetition, setApplySpacedRepetition] = useState(true);
  const [syncBooksOnPublish, setSyncBooksOnPublish] = useState(true);
  const [notifyStudent, setNotifyStudent] = useState(true);

  useEffect(() => {
    setIsPublishPanelOpen(false);
  }, [weekDescriptor.weekStartIso]);

  useEffect(() => {
    if (publishState === 'published' && !hasPendingDraftRevision && !hasUnsavedChanges) {
      setIsPublishPanelOpen(false);
    }
  }, [publishState, hasPendingDraftRevision, hasUnsavedChanges]);

  const rangeLabel = formatWeekRangeLabel(weekDescriptor.weekStartIso, weekDescriptor.weekEndIso);
  const isCoachMode = permissions.canLockBlocks === true;
  const canAddBlock = permissions.canManagePlan || permissions.canManageOwnPrivateLessonsOnly;
  const canUseTemplates = permissions.canManagePlan && permissions.canLockBlocks;
  const canCarryOver = permissions.canManagePlan && !permissions.isReadOnly;
  const trimmedNote = coachGoalNote?.trim() ?? '';
  const isBusySaving = isSavingPlan || isSavingDraft || isPublishing;
  const showCoachActionBar =
    isCoachMode && !hasExternalServerUpdate &&
    (hasUnsavedChanges || publishState === 'draft' || hasPendingDraftRevision);

  const handleConfirmPublish = () => {
    if (!onPublishProgram || isPublishing) return;
    onPublishProgram({ applySpacedRepetition, repetitionModel, syncBooksOnPublish, notifyStudent });
  };

  return (
    <section className="min-w-0 flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)]">
      {/* Üst Satır: Sol Başlık, Orta Hafta Gezgini & Sağ Aksiyonlar */}
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
        {/* SOL: HAFTALIK PROGRAM başlık & öğrenci/yayın durumu */}
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-[clamp(1rem,1.4vw,1.2rem)] font-bold tracking-tight text-[var(--text-primary)] uppercase">
                HAFTALIK PROGRAM
              </h1>
              {studentDisplayName && studentDisplayName.trim().length > 0 && (
                <span className="max-w-[200px] truncate rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 text-xs font-semibold text-[var(--text-primary)]">
                  {studentDisplayName.trim()}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              {isCoachMode
                ? 'Dinamik 4×2 Havuz + 7 Gün stüdyosu · Sürükle-bırak & otomatik tekrar planlayıcı'
                : 'Haftalık çalışma planı, hedef takibi ve yürütme kayıtları'}
            </p>
          </div>

          {isCoachMode && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11px] font-medium ${
                publishState === 'draft'
                  ? 'border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] text-[var(--status-warning)]'
                  : hasPendingDraftRevision
                    ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--status-success)]/40 bg-[var(--status-success-soft)] text-[var(--status-success)]'
              }`}
            >
              {publishState === 'draft' ? (
                <FileEdit className="h-3 w-3 shrink-0" aria-hidden="true" />
              ) : hasPendingDraftRevision ? (
                <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              )}
              <span>
                {publishState === 'draft'
                  ? t('weeklyProgram.publish.statusDraft')
                  : hasPendingDraftRevision
                    ? t('weeklyProgram.publish.statusRevision')
                    : t('weeklyProgram.publish.statusPublished')}
              </span>
            </span>
          )}

          {isCoachMode && autoSaveStatus !== 'idle' && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
              {autoSaveStatus === 'saving' && (
                <>
                  <Loader2 className="h-3 w-3 animate-spin text-[var(--accent-primary)]" aria-hidden="true" />
                  <span>Taslak kaydediliyor...</span>
                </>
              )}
              {autoSaveStatus === 'pending' && <span>Otomatik kayıt bekliyor...</span>}
              {autoSaveStatus === 'saved' && (
                <>
                  <CheckCircle2 className="h-3 w-3 text-[var(--status-success)]" aria-hidden="true" />
                  <span>
                    Taslak kaydedildi
                    {lastAutoSavedAtMs
                      ? ` (${new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(lastAutoSavedAtMs)})`
                      : ''}
                  </span>
                </>
              )}
              {autoSaveStatus === 'error' && (
                <span className="text-[var(--status-danger)]">Otomatik kayıt başarısız</span>
              )}
            </span>
          )}

          {typeof weightedWeeklyPercent === 'number' && (
            <span
              title={t('weeklyProgram.publish.weightedHint')}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums"
            >
              <Flame className="h-3 w-3 shrink-0 text-[var(--accent-warm)]" aria-hidden="true" />
              <span>
                {t('weeklyProgram.publish.weightedSummary', {
                  percent: Math.round(weightedWeeklyPercent),
                  streakDays: streakQualifiedDaysCount ?? 0,
                })}
              </span>
            </span>
          )}

          {permissions.isReadOnly && (
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-muted)]">
              <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {t('weeklyProgram.header.readOnlyBadge')}
            </span>
          )}
        </div>

        {/* ORTA: Hafta Navigasyonu + Bugün + Haftayı Kopyala */}
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <div className="inline-flex items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-0.5">
            <button type="button" onClick={onPrevWeek} aria-label={t('weeklyProgram.header.prevWeek')} title={t('weeklyProgram.header.prevWeek')} className={ICON_NAV_BTN}>
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            {onPrevDay && (
              <button
                type="button"
                onClick={onPrevDay}
                aria-label={t('weeklyProgram.header.prevDay')}
                title={t('weeklyProgram.header.prevDay')}
                className={`inline-flex h-8 items-center justify-center rounded-[var(--radius-sm)] px-1.5 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] tabular-nums ${FOCUS_RING}`}
              >
                -1g
              </button>
            )}
            <div className="flex items-center gap-2 px-2.5 min-w-0">
              <CalendarDays className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
              <span className="text-sm font-semibold text-[var(--text-primary)] whitespace-nowrap tabular-nums">{rangeLabel}</span>
              {onSelectStartDate && (
                <input
                  type="date"
                  value={weekDescriptor.weekStartIso}
                  onChange={(e) => {
                    if (e.target.value) onSelectStartDate(e.target.value);
                  }}
                  aria-label={t('weeklyProgram.header.startDateAria')}
                  title={t('weeklyProgram.header.startDateAria')}
                  className="hidden sm:inline-block h-7 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 text-[11px] text-[var(--text-secondary)] tabular-nums focus:border-[var(--border-focus)] focus:outline-none"
                />
              )}
            </div>
            {onNextDay && (
              <button
                type="button"
                onClick={onNextDay}
                aria-label={t('weeklyProgram.header.nextDay')}
                title={t('weeklyProgram.header.nextDay')}
                className={`inline-flex h-8 items-center justify-center rounded-[var(--radius-sm)] px-1.5 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] tabular-nums ${FOCUS_RING}`}
              >
                +1g
              </button>
            )}
            <button type="button" onClick={onNextWeek} aria-label={t('weeklyProgram.header.nextWeek')} title={t('weeklyProgram.header.nextWeek')} className={ICON_NAV_BTN}>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <button type="button" onClick={onCurrentWeek} className={`${OUTLINE_BTN} text-[var(--text-secondary)] hover:text-[var(--text-primary)]`}>
            Bugün
          </button>

          {isCoachMode && onOpenCopyWeek && (
            <button type="button" onClick={onOpenCopyWeek} disabled={isCopyingWeek} className={OUTLINE_BTN}>
              {isCopyingWeek
                ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                : <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />}
              <span>{t('weeklyProgram.copyWeek.button')}</span>
            </button>
          )}
        </div>

        {/* SAĞ: PDF, Şablon, HAVUZ, KAYDET ve yardımcı araçlar */}
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 print:hidden">
          {onPrint && (
            <button type="button" onClick={onPrint} aria-label={t('weeklyProgram.header.print')} title={t('weeklyProgram.header.print')} className={OUTLINE_BTN}>
              <Printer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>PDF</span>
            </button>
          )}
          {canUseTemplates && onOpenTemplates && (
            <button type="button" onClick={onOpenTemplates} className={OUTLINE_BTN}>
              <LayoutTemplate className="h-3.5 w-3.5 shrink-0 text-[var(--accent-secondary)]" aria-hidden="true" />
              <span>Şablon</span>
            </button>
          )}
          {permissions.canManagePlan && onOpenTaskPool && (
            <button
              type="button"
              aria-pressed={isTaskPoolOpen}
              onClick={onOpenTaskPool}
              className={
                isTaskPoolOpen
                  ? `inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-3 text-xs font-bold uppercase tracking-wide text-[var(--accent-primary)] transition-colors ${FOCUS_RING}`
                  : `${OUTLINE_BTN} font-bold uppercase tracking-wide`
              }
            >
              <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
              <span>
                HAVUZ{taskPoolCount > 0 ? ` (${taskPoolCount})` : ''}
              </span>
            </button>
          )}
          {permissions.canManagePlan && onOpenYoutubeDistributor && (
            <button type="button" onClick={onOpenYoutubeDistributor} className={OUTLINE_BTN}>
              <PlaySquare className="h-3.5 w-3.5 shrink-0 text-[var(--status-danger)]" aria-hidden="true" />
              <span className="hidden md:inline">{t('weeklyProgram.header.youtubeDistributor')}</span>
            </button>
          )}
          {canCarryOver && onOpenCarryOver && (
            <button type="button" onClick={onOpenCarryOver} disabled={isCarryingOver} className={OUTLINE_BTN}>
              {isCarryingOver
                ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                : <Forward className="h-3.5 w-3.5 shrink-0 text-[var(--accent-warm)]" aria-hidden="true" />}
              <span className="hidden md:inline">{t('weeklyProgram.header.carryOver')}</span>
            </button>
          )}
          {isCoachMode && onToggleStudentSelfProgramTasks && (
            <button
              type="button"
              role="switch"
              aria-checked={allowStudentSelfProgramTasks}
              disabled={isUpdatingStudentSelfPermission}
              onClick={() => onToggleStudentSelfProgramTasks(!allowStudentSelfProgramTasks)}
              title="Öğrencinin programa kendi ekstra görevlerini ekleme yetkisini aç/kapat"
              className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-[var(--radius-md)] border px-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${FOCUS_RING} ${
                allowStudentSelfProgramTasks
                  ? 'border-[var(--status-success)]/45 bg-[var(--status-success-soft)] text-[var(--status-success)] hover:border-[var(--status-success)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isUpdatingStudentSelfPermission ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
              ) : allowStudentSelfProgramTasks ? (
                <Unlock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="hidden lg:inline">
                Ek Görev: {allowStudentSelfProgramTasks ? 'Açık' : 'Kapalı'}
              </span>
            </button>
          )}
          {canAddBlock && (
            <button type="button" onClick={onOpenAddBlock} className={OUTLINE_BTN}>
              <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
              <span className="hidden sm:inline">{t('weeklyProgram.header.addBlock')}</span>
            </button>
          )}
          {!permissions.isReadOnly && (
            <button
              type="button"
              disabled={isBusySaving}
              onClick={() => {
                if (isCoachMode && onPublishProgram) {
                  setIsPublishPanelOpen((p) => !p);
                } else {
                  onSaveDraft();
                }
              }}
              className={`inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-bold uppercase tracking-wide text-[var(--text-on-accent)] shadow-sm transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-55 ${FOCUS_RING}`}
            >
              {isBusySaving ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>KAYDET</span>
            </button>
          )}
        </div>
      </div>

      {/* Haftalık Koç Hedef Notu */}
      {permissions.canWriteCoachNotes ? (
        <div className="flex flex-col gap-1 min-w-0">
          <label htmlFor={goalInputId} className="text-xs font-medium text-[var(--text-muted)]">
            {t('weeklyProgram.header.coachGoalLabel')}
          </label>
          <textarea
            id={goalInputId}
            rows={2}
            value={coachGoalNote ?? ''}
            onChange={(e) => onCoachGoalNoteChange(e.target.value.length > 0 ? e.target.value : null)}
            placeholder={t('weeklyProgram.header.coachGoalPlaceholder')}
            className="w-full min-w-0 resize-none rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-[var(--border-focus)] focus:outline-none"
          />
        </div>
      ) : trimmedNote.length > 0 ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            {t('weeklyProgram.header.coachGoalLabel')}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)] break-words">{trimmedNote}</p>
        </div>
      ) : null}

      {/* Harici Sunucu Güncelleme Çakışma Uyarı Şeridi */}
      {hasExternalServerUpdate && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] px-3.5 py-2.5 min-w-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--text-primary)]">{t('weeklyProgram.header.externalUpdateTitle')}</p>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{t('weeklyProgram.header.externalUpdateDesc')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button type="button" onClick={onAcceptLatestServer} disabled={isBusySaving} className="inline-flex h-8 items-center rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-hover)] disabled:opacity-55">
              {t('weeklyProgram.header.loadLatestServer')}
            </button>
            <button type="button" onClick={onForceSaveDraft} disabled={isBusySaving} className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--status-warning)] px-3 text-xs font-semibold text-[var(--text-on-accent)] transition-opacity hover:opacity-90 disabled:opacity-55">
              {isBusySaving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>{t('weeklyProgram.header.forceSaveDraft')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Koç Taslak / Yayınlama Şeridi */}
      {showCoachActionBar && (
        <div className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-[var(--accent-primary)]/40 bg-[var(--accent-primary-soft)] px-3.5 py-2.5 min-w-0 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0 text-xs">
              <span className="font-semibold text-[var(--text-primary)]">
                {hasUnsavedChanges
                  ? t('weeklyProgram.publish.unsavedCoachNotice')
                  : publishState === 'draft'
                    ? t('weeklyProgram.publish.draftReadyNotice')
                    : t('weeklyProgram.publish.revisionReadyNotice')}
              </span>
              {conflictCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--status-warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-warning)] tabular-nums">
                  <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {t('weeklyProgram.header.unsavedConflictHint', { count: conflictCount })}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {hasUnsavedChanges && (
                <button type="button" onClick={onDiscardDraft} disabled={isBusySaving} className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-55">
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('weeklyProgram.header.discardDraft')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onSaveCoachDraft ?? onSaveDraft}
                disabled={isBusySaving}
                className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-hover)] disabled:cursor-not-allowed disabled:opacity-55"
              >
                {isSavingDraft ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" /> : <Save className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span>{isSavingDraft ? t('weeklyProgram.publish.savingDraft') : t('weeklyProgram.publish.saveDraftButton')}</span>
              </button>
              {onPublishProgram && (
                <button
                  type="button"
                  onClick={() => setIsPublishPanelOpen((prev) => !prev)}
                  disabled={isBusySaving}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isPublishing ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" /> : <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  <span>{isPublishing ? t('weeklyProgram.publish.publishing') : t('weeklyProgram.publish.publishButton')}</span>
                </button>
              )}
            </div>
          </div>

          {isPublishPanelOpen && onPublishProgram && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs">
              <div className="flex flex-col gap-2 min-w-0">
                <label className="flex items-center gap-2 text-[var(--text-primary)] cursor-pointer">
                  <input type="checkbox" checked={applySpacedRepetition} onChange={(e) => setApplySpacedRepetition(e.target.checked)} className="h-4 w-4 accent-[var(--accent-primary)]" />
                  <span>
                    {t('weeklyProgram.publish.applySpacedRepLabel')}
                    {spacedRepetitionBlockCount > 0 && (
                      <span className="ml-1.5 font-medium text-[var(--accent-primary)] tabular-nums">
                        ({t('weeklyProgram.publish.spacedRepActiveCount', { count: spacedRepetitionBlockCount })})
                      </span>
                    )}
                  </span>
                </label>
                {applySpacedRepetition && onChangeRepetitionModel && (
                  <div className="ml-6 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">Tekrar Modeli:</span>
                    <button
                      type="button"
                      onClick={() => onChangeRepetitionModel('daily_1_3_7_14_30')}
                      className={`rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11px] font-medium ${
                        repetitionModel === 'daily_1_3_7_14_30'
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
                      }`}
                    >
                      1-3-7-14-30 Gün
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeRepetitionModel('milestone_4w_12w')}
                      className={`rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11px] font-medium ${
                        repetitionModel === 'milestone_4w_12w'
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
                      }`}
                    >
                      4. &amp; 12. Hafta (2./3. Kitap)
                    </button>
                  </div>
                )}
                <label className="flex items-center gap-2 text-[var(--text-primary)] cursor-pointer">
                  <input type="checkbox" checked={syncBooksOnPublish} onChange={(e) => setSyncBooksOnPublish(e.target.checked)} className="h-4 w-4 accent-[var(--accent-primary)]" />
                  <span>Gerçek kitap konularını kitap takibine otomatik işle</span>
                </label>
                <label className="flex items-center gap-2 text-[var(--text-primary)] cursor-pointer">
                  <input type="checkbox" checked={notifyStudent} onChange={(e) => setNotifyStudent(e.target.checked)} className="h-4 w-4 accent-[var(--accent-primary)]" />
                  <span>{t('weeklyProgram.publish.notifyStudentLabel')}</span>
                </label>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button type="button" onClick={() => setIsPublishPanelOpen(false)} disabled={isPublishing} className="inline-flex h-8 items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  {t('weeklyProgram.publish.cancelPublishButton')}
                </button>
                <button type="button" onClick={handleConfirmPublish} disabled={isPublishing || isSavingDraft} className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--status-success)] px-3.5 text-xs font-semibold text-[var(--text-on-accent)] transition-opacity hover:opacity-90 disabled:opacity-55">
                  {isPublishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                  <span>{t('weeklyProgram.publish.confirmPublishButton')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Koç Dışı Roller İçin Standart Taslak Kaydetme Şeridi */}
      {!isCoachMode && hasUnsavedChanges && !hasExternalServerUpdate && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--accent-primary)]/40 bg-[var(--accent-primary-soft)] px-3.5 py-2.5 min-w-0 print:hidden">
          <div className="flex flex-wrap items-center gap-2 min-w-0 text-xs">
            <span className="font-semibold text-[var(--text-primary)]">{t('weeklyProgram.header.unsavedNotice')}</span>
            {conflictCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--status-warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-warning)] tabular-nums">
                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                {t('weeklyProgram.header.unsavedConflictHint', { count: conflictCount })}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={onDiscardDraft} disabled={isSavingPlan} className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-55">
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t('weeklyProgram.header.discardDraft')}</span>
            </button>
            <button type="button" onClick={onSaveDraft} disabled={isSavingPlan} className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60">
              {isSavingPlan ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" /> : <Save className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              <span>{isSavingPlan ? t('weeklyProgram.header.savingPlan') : t('weeklyProgram.header.savePlan')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Kapatılabilir Hata Uyarı Şeridi */}
      {errorMessage && errorMessage.trim().length > 0 && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-3.5 py-2 text-xs text-[var(--status-danger)] min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="break-words font-medium">{errorMessage}</span>
          </div>
          {onClearError && (
            <button type="button" onClick={onClearError} aria-label={t('weeklyProgram.header.dismissError')} className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--status-danger)] transition-colors hover:bg-[var(--status-danger)]/15">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </section>
  );
};
