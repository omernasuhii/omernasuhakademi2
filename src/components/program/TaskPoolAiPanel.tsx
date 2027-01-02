// FILE: src/components/program/TaskPoolAiPanel.tsx
import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Bot,
  CalendarDays,
  CheckCircle2,
  Loader2,
  Scissors,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  readCoachAiPromptPresets,
  requestAiTaskPoolDistribution,
  writeCoachAiPromptPresets,
  type AiPoolDistributionResponse,
  type CoachAiPromptPreset,
  type PersistentTaskPoolItem,
} from '@/lib/services/program-studio-extras.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  resolveBlockSubjectMultiplier,
  WEAK_SUBJECT_MULTIPLIER_THRESHOLD,
  type DynamicSubjectMultiplierSummary,
} from '@/lib/utils/program-calculations';
import {
  getDayOfWeekFromIsoDate,
  PROGRAM_DAYS_OF_WEEK,
  type IstanbulWeekDescriptor,
  type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import { formatMinutesCompact } from './WeeklyProgramKpiBar';

export interface TaskPoolAiPanelProps {
  coachUid: string | null;
  studentDisplayName: string;
  weekDescriptor: IstanbulWeekDescriptor;
  existingDayLoadMinutes: Readonly<Record<number, number>>;
  subjectMultipliers?: DynamicSubjectMultiplierSummary | null;
  stagedItems: readonly PersistentTaskPoolItem[];
  selectedDays: readonly ProgramDayOfWeek[];
  defaultMinutes: number;
  defaultQuestions: number;
  aiPreview: AiPoolDistributionResponse | null;
  aiApplyMode: 'merge' | 'replace_selected_days';
  compact?: boolean;
  onChangeAiPreview: (next: AiPoolDistributionResponse | null) => void;
  onChangeAiApplyMode: (mode: 'merge' | 'replace_selected_days') => void;
  onUpdateItem: (key: string, patch: Partial<PersistentTaskPoolItem>) => void;
  onRemoveItem: (key: string) => void;
  onToggleTargetDay: (day: ProgramDayOfWeek) => void;
}

const INPUT_CLS =
  'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none';

export const TaskPoolAiPanel: React.FC<TaskPoolAiPanelProps> = ({
  coachUid,
  studentDisplayName,
  weekDescriptor,
  existingDayLoadMinutes,
  subjectMultipliers,
  stagedItems,
  selectedDays,
  defaultMinutes,
  defaultQuestions,
  aiPreview,
  aiApplyMode,
  compact = false,
  onChangeAiPreview,
  onChangeAiApplyMode,
  onUpdateItem,
  onRemoveItem,
  onToggleTargetDay,
}) => {
  const { t } = useI18nStore();
  const [presets, setPresets] = useState<CoachAiPromptPreset[]>(() => readCoachAiPromptPresets(coachUid));
  const [coachInstruction, setCoachInstruction] = useState<string>(presets[0]?.instruction ?? '');
  const [newPresetLabel, setNewPresetLabel] = useState('');
  const [poolSearch, setPoolSearch] = useState('');
  const [idealTasksPerDay, setIdealTasksPerDay] = useState(4);
  const [preserveVideoOrder, setPreserveVideoOrder] = useState(true);
  const [prioritizeMockExams, setPrioritizeMockExams] = useState(true);
  const [prioritizeWeakSubjects, setPrioritizeWeakSubjects] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const flatMultipliers = subjectMultipliers?.flatMultipliers ?? null;

  const poolStats = useMemo(() => {
    let totalQuestions = 0;
    let videoMinutes = 0;
    let weakSubjectTasks = 0;
    for (const item of stagedItems) {
      const isVideo = item.blockType === 'video_lesson' || item.taskTypeId === 'video_lesson';
      if (isVideo) {
        videoMinutes += Math.max(0, item.suggestedMinutes ?? defaultMinutes);
      } else {
        totalQuestions += Math.max(0, item.suggestedQuestions ?? defaultQuestions);
      }
      const mult = resolveBlockSubjectMultiplier(
        { subjectId: item.subjectId, subjectTitle: item.subjectTitle },
        flatMultipliers
      );
      if (mult > WEAK_SUBJECT_MULTIPLIER_THRESHOLD) weakSubjectTasks += 1;
    }
    return {
      totalTasks: stagedItems.length,
      totalQuestions,
      videoMinutes,
      weakSubjectTasks,
    };
  }, [stagedItems, defaultMinutes, defaultQuestions, flatMultipliers]);

  const visibleStagedItems = useMemo(() => {
    const q = poolSearch.trim().toLocaleLowerCase('tr-TR');
    if (!q) return stagedItems;
    return stagedItems.filter((item) => {
      const hay = `${item.title} ${item.subjectTitle ?? ''} ${item.bookTitle ?? ''} ${item.taskTypeId}`.toLocaleLowerCase('tr-TR');
      return hay.includes(q);
    });
  }, [stagedItems, poolSearch]);

  const dayLabels = useMemo<Record<number, string>>(() => {
    const map: Record<number, string> = {};
    for (const dayInfo of weekDescriptor.days) {
      const realDow = getDayOfWeekFromIsoDate(dayInfo.dateIso);
      map[dayInfo.dayOfWeek] = `${t(`weeklyProgram.days.${realDow}`)} (${dayInfo.dateIso.slice(5)})`;
    }
    return map;
  }, [weekDescriptor.days, t]);

  const itemByKey = useMemo(() => new Map(stagedItems.map((it) => [it.key, it])), [stagedItems]);

  const previewGroupedByDay = useMemo(() => {
    if (!aiPreview) return [];
    const map = new Map<ProgramDayOfWeek, typeof aiPreview.assignments>();
    for (const a of aiPreview.assignments) {
      const list = map.get(a.dayOfWeek) ?? [];
      list.push(a);
      map.set(a.dayOfWeek, list);
    }
    return PROGRAM_DAYS_OF_WEEK
      .filter((d) => map.has(d))
      .map((d) => ({ dayOfWeek: d, label: dayLabels[d] ?? `Gün ${d}`, items: map.get(d) ?? [] }));
  }, [aiPreview, dayLabels]);

  const handleSavePreset = () => {
    const label = newPresetLabel.trim();
    const instruction = coachInstruction.trim();
    if (!label || !instruction) return;
    const next: CoachAiPromptPreset[] = [
      ...presets,
      { id: `preset_${Date.now()}`, label, instruction },
    ];
    setPresets(next);
    writeCoachAiPromptPresets(coachUid, next);
    setNewPresetLabel('');
  };

  const handleDeletePreset = (id: string) => {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    writeCoachAiPromptPresets(coachUid, next);
  };

  const handleGenerateAiPreview = async () => {
    if (stagedItems.length === 0 || selectedDays.length === 0 || isGenerating) return;
    setIsGenerating(true);
    setAiError(null);
    try {
      const res = await requestAiTaskPoolDistribution({
        studentLabel: studentDisplayName,
        selectedDays,
        dayLabels,
        existingDayLoadMinutes: { ...existingDayLoadMinutes },
        idealTasksPerDay,
        preserveVideoOrder,
        prioritizeMockExams,
        prioritizeWeakSubjects,
        subjectMultipliers: flatMultipliers ? { ...flatMultipliers } : undefined,
        coachInstruction: coachInstruction.trim(),
        items: stagedItems,
        defaultMinutes,
        defaultQuestions,
      });
      onChangeAiPreview(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Yapay zekâ dağıtımı alınamadı.');
    } finally {
      setIsGenerating(false);
    }
  };

  if (stagedItems.length === 0) {
    return (
      <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] px-4 py-10 text-center">
        <p className="text-xs font-medium text-[var(--text-primary)]">Görev havuzu şu an boş</p>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Müfredat, Kitap &amp; Kaynak veya Hızlı Rutin sekmelerinden görev ekleyin; havuz pencereyi kapatsanız da saklanır.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {/* 0) 4'lü Havuz Anlık Özet Şeridi */}
      <div className="grid grid-cols-2 gap-1.5 text-[11px] tabular-nums">
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/65 px-2.5 py-1.5">
          <p className="text-[10px] text-[var(--text-muted)]">Toplam Görev</p>
          <p className="font-bold text-[var(--text-primary)]">{poolStats.totalTasks} Adet</p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/65 px-2.5 py-1.5">
          <p className="text-[10px] text-[var(--text-muted)]">Hedef Soru</p>
          <p className="font-bold text-[var(--text-primary)]">{poolStats.totalQuestions} Soru</p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/65 px-2.5 py-1.5">
          <p className="text-[10px] text-[var(--text-muted)]">Video Süresi</p>
          <p className="font-bold text-[var(--text-primary)]">{formatMinutesCompact(poolStats.videoMinutes)}</p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/65 px-2.5 py-1.5">
          <p className="text-[10px] text-[var(--text-muted)]">Öncelikli Ders</p>
          <p className="font-bold text-[var(--status-warning)]">{poolStats.weakSubjectTasks} Görev</p>
        </div>
      </div>

      {/* Öğrenci Ders Çarpanları Şeridi (Son Genel Denemelerden) */}
      {subjectMultipliers && subjectMultipliers.entries.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/45 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <span className="font-semibold text-[var(--text-secondary)]">
              Ders Çarpanları (Son {subjectMultipliers.evaluatedExamCount} Genel Deneme)
            </span>
            <span className="text-[var(--text-muted)] tabular-nums">{subjectMultipliers.entries.length} ders</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {subjectMultipliers.entries.slice(0, 8).map((entry) => (
              <span
                key={entry.subjectKey}
                title={`Ort. Net: ${entry.averageNet}/${entry.maxQuestions}`}
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                  entry.isWeakArea
                    ? 'bg-[var(--status-warning-soft)] text-[var(--status-warning)]'
                    : 'bg-[var(--status-success-soft)] text-[var(--status-success)]'
                }`}
              >
                {entry.subjectTitle}: x{entry.multiplier.toFixed(2)}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 1) Bekleyen Görev Havuzu & Gün Bölme Ayarları */}
      <div className="flex flex-col gap-2 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            Havuzdaki Görevler ({stagedItems.length})
          </h3>
          <span className="text-[11px] text-[var(--text-muted)]">
            Soru/dk &amp; gün bölme
          </span>
        </div>

        {stagedItems.length > 3 && (
          <div className="relative min-w-0">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            <input
              type="text"
              value={poolSearch}
              onChange={(e) => setPoolSearch(e.target.value)}
              placeholder="Havuzda görev, ders veya kitap ara..."
              className={`${INPUT_CLS} pl-8`}
            />
          </div>
        )}

        <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto pr-1">
          {visibleStagedItems.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--text-muted)]">Aramanıza uygun görev bulunamadı.</p>
          ) : (
            visibleStagedItems.map((item) => {
              const mult = resolveBlockSubjectMultiplier(
                { subjectId: item.subjectId, subjectTitle: item.subjectTitle },
                flatMultipliers
              );
              const isWeak = mult > WEAK_SUBJECT_MULTIPLIER_THRESHOLD;
              return (
                <div
                  key={item.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/70 px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="truncate text-xs font-medium text-[var(--text-primary)]">{item.title}</p>
                      {isWeak && (
                        <span
                          title="Gelişim öncelikli ders çarpanı"
                          className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-semibold bg-[var(--status-warning-soft)] text-[var(--status-warning)] tabular-nums"
                        >
                          <Zap className="h-2.5 w-2.5" aria-hidden="true" />
                          x{mult.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-[var(--text-muted)]">
                      {[item.subjectTitle, item.bookTitle, item.subtopicIds.length > 0 ? `${item.subtopicIds.length} alt konu` : null]
                        .filter(Boolean)
                        .join(' · ') || item.taskTypeId}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <label className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                      <span>dk</span>
                      <input
                        type="number"
                        min={5}
                        max={360}
                        value={item.suggestedMinutes ?? defaultMinutes}
                        onChange={(e) => {
                          const val = Math.min(360, Math.max(5, Math.trunc(Number(e.target.value) || defaultMinutes)));
                          onUpdateItem(item.key, { suggestedMinutes: val });
                          onChangeAiPreview(null);
                        }}
                        className="h-7 w-14 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--border-focus)] focus:outline-none"
                      />
                    </label>

                    <label className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                      <span>soru</span>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        value={item.suggestedQuestions ?? defaultQuestions}
                        onChange={(e) => {
                          const val = Math.min(500, Math.max(0, Math.trunc(Number(e.target.value) || 0)));
                          onUpdateItem(item.key, { suggestedQuestions: val });
                          onChangeAiPreview(null);
                        }}
                        className="h-7 w-14 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--border-focus)] focus:outline-none"
                      />
                    </label>

                    <div className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5">
                      <Scissors className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
                      <select
                        aria-label="Gün bölme kuralı"
                        value={item.splitMode === 'manual' ? String(item.splitDays) : 'auto'}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === 'auto') {
                            onUpdateItem(item.key, { splitMode: 'auto', splitDays: 1 });
                          } else {
                            onUpdateItem(item.key, { splitMode: 'manual', splitDays: Math.min(7, Math.max(1, Number(v) || 1)) });
                          }
                          onChangeAiPreview(null);
                        }}
                        className="bg-transparent text-[11px] font-medium text-[var(--text-primary)] focus:outline-none"
                      >
                        <option value="auto">Otomatik</option>
                        <option value="1">1 gün</option>
                        <option value="2">2 güne böl</option>
                        <option value="3">3 güne böl</option>
                        <option value="4">4 güne böl</option>
                        <option value="5">5 güne böl</option>
                        <option value="6">6 güne böl</option>
                        <option value="7">7 güne böl</option>
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onRemoveItem(item.key);
                        onChangeAiPreview(null);
                      }}
                      aria-label={`${item.title} görevini havuzdan çıkar`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 2) Yapay Zekâ (AI) Akıllı Dağıtım Ayarları */}
      <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--accent-primary)]/35 bg-[var(--accent-primary-soft)]/40 p-3.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <h4 className="text-xs font-semibold text-[var(--text-primary)]">
              Yapay Zekâ Akıllı Haftalık Dağıtım
            </h4>
          </div>
          <span className="text-[11px] text-[var(--text-muted)]">
            Mevcut gün yoğunluklarını dikkate alarak dengeli yerleştirir
          </span>
        </div>

        <div className={compact ? 'grid grid-cols-1 gap-2.5' : 'grid grid-cols-1 gap-3 sm:grid-cols-2'}>
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Hedef Günler</span>
            <div className="flex flex-wrap gap-1">
              {weekDescriptor.days.map((d) => {
                const realDow = getDayOfWeekFromIsoDate(d.dateIso);
                const active = selectedDays.includes(d.dayOfWeek);
                return (
                  <button
                    key={d.dayOfWeek}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      onToggleTargetDay(d.dayOfWeek);
                      onChangeAiPreview(null);
                    }}
                    className={`h-7 rounded-[var(--radius-sm)] border px-2 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {t(`weeklyProgram.daysShort.${realDow}`)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-[var(--text-primary)]">
              <span>Günlük ideal görev:</span>
              <input
                type="number"
                min={1}
                max={12}
                value={idealTasksPerDay}
                onChange={(e) => setIdealTasksPerDay(Math.min(12, Math.max(1, Number(e.target.value) || 4)))}
                className="h-7 w-14 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] tabular-nums"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={preserveVideoOrder}
                onChange={(e) => setPreserveVideoOrder(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
              />
              <span>Video sırasını koru</span>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={prioritizeMockExams}
                onChange={(e) => setPrioritizeMockExams(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
              />
              <span>Deneme dengesini koru</span>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={prioritizeWeakSubjects}
                onChange={(e) => setPrioritizeWeakSubjects(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
              />
              <span>Çarpan bazlı önceliklendir</span>
            </label>
          </div>
        </div>

        {/* Kayıtlı Koç Talimat Şablonları */}
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Koç Talimat Şablonları
            </span>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newPresetLabel}
                onChange={(e) => setNewPresetLabel(e.target.value)}
                placeholder="Şablon adı..."
                className="h-7 w-32 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSavePreset}
                disabled={!newPresetLabel.trim() || !coachInstruction.trim()}
                className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
              >
                <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                <span>Kaydet</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {presets.map((preset) => (
              <div
                key={preset.id}
                className="inline-flex items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => setCoachInstruction(preset.instruction)}
                  className="px-2 py-1 font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
                >
                  {preset.label}
                </button>
                {presets.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleDeletePreset(preset.id)}
                    aria-label={`${preset.label} şablonunu sil`}
                    className="border-l border-[var(--border-subtle)] px-1.5 py-1 text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>

          <textarea
            rows={2}
            value={coachInstruction}
            onChange={(e) => setCoachInstruction(e.target.value)}
            placeholder="Örn: Salı ve Perşembe okul yoğun, ağır matematik bloklarını Çarşamba ve Cumartesi günlerine yerleştir..."
            className={`${INPUT_CLS} resize-none`}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Uygulama Modu:</span>
            <button
              type="button"
              onClick={() => onChangeAiApplyMode('merge')}
              className={`rounded-[var(--radius-sm)] border px-2 py-1 text-[11px] font-medium ${
                aiApplyMode === 'merge'
                  ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)]'
              }`}
            >
              Mevcutların Üzerine Ekle
            </button>
            <button
              type="button"
              onClick={() => onChangeAiApplyMode('replace_selected_days')}
              className={`rounded-[var(--radius-sm)] border px-2 py-1 text-[11px] font-medium ${
                aiApplyMode === 'replace_selected_days'
                  ? 'border-[var(--status-warning)] bg-[var(--status-warning-soft)] text-[var(--status-warning)]'
                  : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)]'
              }`}
            >
              Seçili Günleri Temizleyip Değiştir
            </button>
          </div>

          <button
            type="button"
            disabled={isGenerating || selectedDays.length === 0 || stagedItems.length === 0}
            onClick={() => void handleGenerateAiPreview()}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-55"
          >
            {isGenerating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isGenerating ? 'AI Planlıyor...' : 'AI Önizleme Oluştur'}</span>
          </button>
        </div>

        {aiError && (
          <p role="alert" className="rounded-[var(--radius-sm)] border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-2.5 py-1.5 text-xs text-[var(--status-danger)]">
            {aiError}
          </p>
        )}

        {/* AI Dağıtım Önizlemesi */}
        {aiPreview && (
          <div className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-[var(--status-success)]/40 bg-[var(--bg-surface)] p-3">
            <div className="flex items-start gap-2">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  AI Dağıtım Önizlemesi Hazır ({aiPreview.assignments.length} blok)
                </p>
                {aiPreview.strategySummary && (
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{aiPreview.strategySummary}</p>
                )}
              </div>
            </div>

            <div className={compact ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3'}>
              {previewGroupedByDay.map((grp) => (
                <div
                  key={grp.dayOfWeek}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 p-2"
                >
                  <p className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-[var(--text-primary)]">
                    <CalendarDays className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
                    <span>{grp.label}</span>
                  </p>
                  <ul className="flex flex-col gap-1">
                    {grp.items.map((a, idx) => {
                      const src = itemByKey.get(a.itemId);
                      const label = src ? src.title : a.itemId;
                      return (
                        <li key={`${a.itemId}_${idx}`} className="text-[11px] text-[var(--text-secondary)]">
                          <span className="font-medium text-[var(--text-primary)]">
                            {label}
                            {a.totalParts > 1 ? ` (${a.partIndex}/${a.totalParts})` : ''}
                          </span>{' '}
                          <span className="text-[var(--text-muted)] tabular-nums">
                            · {a.plannedMinutes} dk{a.targetQuestions > 0 ? ` · ${a.targetQuestions} soru` : ''}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>

            <p className="flex items-center gap-1.5 text-[11px] text-[var(--status-success)]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Onaylamak için aşağıdaki &quot;Program Tahtasına Uygula&quot; butonuna tıklayın.</span>
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
