// FILE: src/components/program/task-pool/TaskPoolBrowseTabs.tsx
import React, { useMemo, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  EyeOff,
  Loader2,
  Minus,
  PlayCircle,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import { getDynamicCurriculumTopics } from '@/lib/services/dynamic-catalog.service';
import type { PersistentTaskPoolItem } from '@/lib/services/program-studio-extras.service';
import type { StudentActiveBookOption } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  BOOK_RESOURCE_TYPE_LABELS,
  resolveBookTopicQuestionState,
} from '@/lib/utils/book-question-consensus';
import type { NormalizedCurriculumTopic } from '@/lib/utils/legacy-curriculum-normalizer';
import type { DynamicSubjectMultiplierSummary } from '@/lib/utils/program-calculations';
import {
  buildVirtualBookOption,
  VIRTUAL_BOOK_TIERS,
} from '@/lib/utils/program-spaced-repetition';
import type { IstanbulWeekDescriptor } from '@/lib/utils/weekly-program-calendar';
import { TaskPoolAiPanel } from '../TaskPoolAiPanel';
import {
  YoutubeChannelPlaylistPicker,
  type SelectedYoutubeVideoPayload,
} from '../guided/YoutubeChannelPlaylistPicker';
import {
  createStagedTaskItem,
  getRoutineDefaultTargets,
  type TaskPoolControllerState,
} from './useTaskPoolController';

export interface TaskPoolBrowseTabsProps {
  controller: TaskPoolControllerState;
  coachUid: string | null;
  studentDisplayName: string;
  weekDescriptor: IstanbulWeekDescriptor;
  existingDayLoadMinutes: Readonly<Record<number, number>>;
  subjectMultipliers?: DynamicSubjectMultiplierSummary | null;
  studentActiveBooks: readonly StudentActiveBookOption[];
  studentTrackId?: string | null;
  stagedItems: readonly PersistentTaskPoolItem[];
  onChangeStagedItems: (next: PersistentTaskPoolItem[]) => void;
  quickTargetDayLabel: string;
}

const INPUT_CLS =
  'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none';
const EMPTY_CLS =
  'rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] py-6 px-3 text-center text-xs text-[var(--text-muted)]';

interface SidebarTaskRowProps {
  title: string;
  subtitle: string;
  checked: boolean;
  quickAddLabel: string;
  onToggleStage: () => void;
  onQuickAdd: () => void;
}

const SidebarTaskRow: React.FC<SidebarTaskRowProps> = ({
  title,
  subtitle,
  checked,
  quickAddLabel,
  onToggleStage,
  onQuickAdd,
}) => (
  <div
    className={`group flex items-stretch gap-1 rounded-[var(--radius-md)] border transition-colors ${
      checked
        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/50 hover:border-[var(--border-strong)]'
    }`}
  >
    <button
      type="button"
      aria-pressed={checked}
      onClick={onToggleStage}
      className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
    >
      <span
        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border transition-colors ${
          checked
            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
            : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-transparent'
        }`}
      >
        <Check className="h-2.5 w-2.5" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium text-[var(--text-primary)]">{title}</p>
        <p className="truncate text-[11px] text-[var(--text-muted)] tabular-nums">{subtitle}</p>
      </div>
    </button>
    <button
      type="button"
      onClick={onQuickAdd}
      title={quickAddLabel}
      aria-label={quickAddLabel}
      className="inline-flex w-8 shrink-0 items-center justify-center border-l border-[var(--border-subtle)] text-[var(--text-muted)] transition-colors hover:bg-[var(--accent-primary)] hover:text-[var(--text-on-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded-r-[calc(var(--radius-md)-1px)]"
    >
      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  </div>
);

export const TaskPoolBrowseTabs: React.FC<TaskPoolBrowseTabsProps> = ({
  controller,
  coachUid,
  studentDisplayName,
  weekDescriptor,
  existingDayLoadMinutes,
  subjectMultipliers,
  studentActiveBooks,
  studentTrackId,
  stagedItems,
  onChangeStagedItems,
  quickTargetDayLabel,
}) => {
  const { t } = useI18nStore();
  const [hideCompletedTopics, setHideCompletedTopics] = useState(false);
  const [expandedBookIds, setExpandedBookIds] = useState<Record<string, boolean>>({});
  const [bookTopicsCache, setBookTopicsCache] = useState<
    Record<string, NormalizedCurriculumTopic[]>
  >({});
  const [loadingBookTopicsId, setLoadingBookTopicsId] = useState<string | null>(null);

  const toggleExpandBook = (bk: StudentActiveBookOption) => {
    const nextOpen = !expandedBookIds[bk.id];
    setExpandedBookIds((prev) => ({ ...prev, [bk.id]: nextOpen }));
    if (nextOpen && bk.subjectId && !bookTopicsCache[bk.id]) {
      setLoadingBookTopicsId(bk.id);
      getDynamicCurriculumTopics(bk.subjectId, { levelId: bk.levelId || null })
        .then((list) => {
          setBookTopicsCache((prev) => ({ ...prev, [bk.id]: list }));
        })
        .catch(() => {
          setBookTopicsCache((prev) => ({ ...prev, [bk.id]: [] }));
        })
        .finally(() => {
          setLoadingBookTopicsId((cur) => (cur === bk.id ? null : cur));
        });
    }
  };

  const studentBookCountBySubject = useMemo(() => {
    const map = new Map<string, number>();
    for (const bk of studentActiveBooks) {
      if (bk.subjectId) map.set(bk.subjectId, (map.get(bk.subjectId) ?? 0) + 1);
      if (bk.subjectTitle) {
        const key = bk.subjectTitle.trim().toLocaleLowerCase('tr-TR');
        map.set(key, (map.get(key) ?? 0) + 1);
      }
    }
    return map;
  }, [studentActiveBooks]);

  const completedTopicKeySet = useMemo(() => {
    const set = new Set<string>();
    for (const bk of studentActiveBooks) {
      for (const tid of bk.completedTopicIds ?? []) {
        const clean = tid.trim();
        if (clean) {
          set.add(clean);
          set.add(clean.toLocaleLowerCase('tr-TR'));
        }
      }
    }
    return set;
  }, [studentActiveBooks]);

  const visibleTopics = useMemo(() => {
    if (!hideCompletedTopics || completedTopicKeySet.size === 0) return controller.filteredTopics;
    return controller.filteredTopics.filter(
      (tp) =>
        !completedTopicKeySet.has(tp.id) &&
        !completedTopicKeySet.has(tp.title.trim().toLocaleLowerCase('tr-TR'))
    );
  }, [controller.filteredTopics, hideCompletedTopics, completedTopicKeySet]);

  const topicsWithSubtopics = useMemo(
    () => visibleTopics.filter((tp) => tp.subtopics.length > 0),
    [visibleTopics]
  );
  const areAllSubtopicsExpanded =
    topicsWithSubtopics.length > 0 &&
    topicsWithSubtopics.every((tp) => Boolean(controller.expandedTopicIds[tp.id]));

  const handleToggleExpandAllSubtopics = () => {
    for (const tp of topicsWithSubtopics) {
      const isCur = Boolean(controller.expandedTopicIds[tp.id]);
      if (areAllSubtopicsExpanded ? isCur : !isCur) {
        controller.toggleTopicExpanded(tp.id);
      }
    }
  };

  if (controller.activeTab === 'curriculum') {
    return (
      <div className="flex flex-col gap-2.5 min-w-0">
        <div className="grid grid-cols-2 gap-1.5">
          <select
            aria-label="Sınav / Düzey"
            value={controller.selectedLevelId}
            onChange={(e) => controller.setSelectedLevelId(e.target.value)}
            className={INPUT_CLS}
          >
            {controller.levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
          <select
            aria-label="Ders"
            value={controller.selectedSubjectId}
            onChange={(e) => controller.setSelectedSubjectId(e.target.value)}
            className={INPUT_CLS}
          >
            {controller.subjects.map((s) => {
              const cnt =
                studentBookCountBySubject.get(s.id) ??
                studentBookCountBySubject.get(s.title.trim().toLocaleLowerCase('tr-TR')) ??
                0;
              return (
                <option key={s.id} value={s.id}>
                  {cnt > 0 ? `${s.title} (${cnt} kaynak)` : s.title}
                </option>
              );
            })}
          </select>
        </div>

        <div className="relative min-w-0">
          <Search
            className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={controller.topicQuery}
            onChange={(e) => controller.setTopicQuery(e.target.value)}
            placeholder={t('weeklyProgram.taskPool.searchPlaceholder')}
            className={`${INPUT_CLS} pl-8`}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            {studentTrackId && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={controller.showAllTrackSubjects}
                  onChange={(e) => controller.setShowAllTrackSubjects(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                />
                <span>{t('weeklyProgram.taskPool.allTrackSubjectsToggle')}</span>
              </label>
            )}
            {completedTopicKeySet.size > 0 && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={hideCompletedTopics}
                  onChange={(e) => setHideCompletedTopics(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                />
                <EyeOff className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
                <span>Bitenleri gizle</span>
              </label>
            )}
          </div>

          {topicsWithSubtopics.length > 0 && (
            <button
              type="button"
              onClick={handleToggleExpandAllSubtopics}
              className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
            >
              {areAllSubtopicsExpanded ? 'Alt konuları kapat' : 'Tüm alt konuları aç'}
            </button>
          )}
        </div>

        {controller.loading.topics ? (
          <div className="flex items-center justify-center py-8 text-xs text-[var(--text-muted)] gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{t('weeklyProgram.board.loadingAria')}</span>
          </div>
        ) : visibleTopics.length === 0 ? (
          <p className={EMPTY_CLS}>{t('weeklyProgram.taskPool.emptyTopics')}</p>
        ) : (
          <div className="flex flex-col gap-1.5 min-w-0">
            {visibleTopics.map((tp) => {
              const itemKey = `topic:${tp.id}`;
              const isTopicChecked = controller.stagedKeys.has(itemKey);
              const isTopicCompleted =
                completedTopicKeySet.has(tp.id) ||
                completedTopicKeySet.has(tp.title.trim().toLocaleLowerCase('tr-TR'));
              const hasSubtopics = tp.subtopics.length > 0;
              const isExpanded = Boolean(controller.expandedTopicIds[tp.id]);
              const stagedPayload = createStagedTaskItem({
                key: itemKey,
                title: controller.selectedSubject
                  ? `${controller.selectedSubject.title} • ${tp.title}`
                  : tp.title,
                blockType: 'study',
                taskTypeId: 'study',
                levelId: controller.selectedLevelId || null,
                subjectId: controller.selectedSubject?.id ?? null,
                subjectTitle: controller.selectedSubject?.title ?? null,
                topicId: tp.id,
                topicTitle: tp.title,
                suggestedMinutes: tp.estimatedMinutes,
              });

              return (
                <div key={tp.id} className="flex flex-col gap-1 min-w-0">
                  <div className="flex items-stretch gap-1">
                    <div className="min-w-0 flex-1">
                      <SidebarTaskRow
                        title={isTopicCompleted ? `✓ ${tp.title}` : tp.title}
                        subtitle={`${tp.estimatedMinutes ?? controller.defaultMinutes} dk${
                          hasSubtopics ? ` · ${tp.subtopics.length} alt konu` : ''
                        }${isTopicCompleted ? ' · Tamamlandı' : ''}`}
                        checked={isTopicChecked}
                        quickAddLabel={`${tp.title} — ${quickTargetDayLabel} gününe doğrudan ekle`}
                        onToggleStage={() => controller.toggleUnique(stagedPayload)}
                        onQuickAdd={() => controller.handleQuickInsertItem(stagedPayload)}
                      />
                    </div>
                    {hasSubtopics && (
                      <button
                        type="button"
                        onClick={() => controller.toggleTopicExpanded(tp.id)}
                        aria-label="Alt konuları aç/kapat"
                        aria-expanded={isExpanded}
                        className="inline-flex w-7 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>

                  {hasSubtopics && isExpanded && (
                    <div className="ml-3 flex flex-col gap-1 border-l border-[var(--border-subtle)] pl-2">
                      {tp.subtopics.map((st) => {
                        const stKey = `subtopic:${tp.id}:${st.id}`;
                        const stPayload = createStagedTaskItem({
                          key: stKey,
                          title: controller.selectedSubject
                            ? `${controller.selectedSubject.title} • ${st.title}`
                            : st.title,
                          blockType: 'study',
                          taskTypeId: 'study',
                          levelId: controller.selectedLevelId || null,
                          subjectId: controller.selectedSubject?.id ?? null,
                          subjectTitle: controller.selectedSubject?.title ?? null,
                          topicId: tp.id,
                          topicTitle: tp.title,
                          subtopicIds: [st.id],
                          suggestedMinutes: 35,
                        });
                        return (
                          <SidebarTaskRow
                            key={st.id}
                            title={st.title}
                            subtitle={`Alt konu · ${tp.title}`}
                            checked={controller.stagedKeys.has(stKey)}
                            quickAddLabel={`${st.title} — ${quickTargetDayLabel} gününe doğrudan ekle`}
                            onToggleStage={() => controller.toggleUnique(stPayload)}
                            onQuickAdd={() => controller.handleQuickInsertItem(stPayload)}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (controller.activeTab === 'books_resources') {
    return (
      <div className="flex flex-col gap-3.5 min-w-0">
        <div>
          <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            <BookMarked className="h-3.5 w-3.5 text-[var(--accent-warm)]" aria-hidden="true" />
            <span>{t('weeklyProgram.taskPool.booksSectionTitle')}</span>
          </h3>
          {studentActiveBooks.length === 0 ? (
            <p className={EMPTY_CLS}>{t('weeklyProgram.taskPool.emptyBooks')}</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {studentActiveBooks.map((bk) => {
                const isExpanded = Boolean(expandedBookIds[bk.id]);
                const payload = createStagedTaskItem({
                  key: `book:${bk.id}`,
                  title: bk.subjectTitle ? `${bk.subjectTitle} • ${bk.title}` : bk.title,
                  blockType: 'question_practice',
                  taskTypeId: 'question_practice',
                  levelId: bk.levelId ?? null,
                  subjectId: bk.subjectId,
                  subjectTitle: bk.subjectTitle,
                  bookId: bk.id,
                  bookTitle: bk.title,
                });
                const bookTopics =
                  bookTopicsCache[bk.id] ??
                  (bk.subjectId && bk.subjectId === controller.selectedSubject?.id
                    ? controller.topics
                    : []);
                const typeLabel = bk.resourceType
                  ? BOOK_RESOURCE_TYPE_LABELS[bk.resourceType] ?? null
                  : null;
                const canExpandBook =
                  Boolean(bk.subjectId) ||
                  Object.keys(bk.topicQuestionCounts ?? {}).length > 0;

                return (
                  <div key={bk.id} className="flex flex-col gap-1 min-w-0">
                    <div className="flex items-stretch gap-1">
                      <div className="min-w-0 flex-1">
                        <SidebarTaskRow
                          title={bk.title}
                          subtitle={[
                            bk.subjectTitle,
                            typeLabel,
                            bk.isbn ? `ISBN ${bk.isbn}` : bk.publisher,
                            typeof bk.progressPercent === 'number'
                              ? `%${Math.round(bk.progressPercent)}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          checked={controller.stagedKeys.has(`book:${bk.id}`)}
                          quickAddLabel={`${bk.title} — ${quickTargetDayLabel} gününe doğrudan ekle`}
                          onToggleStage={() => controller.toggleUnique(payload)}
                          onQuickAdd={() => controller.handleQuickInsertItem(payload)}
                        />
                      </div>
                      {canExpandBook && (
                        <button
                          type="button"
                          onClick={() => toggleExpandBook(bk)}
                          aria-label={`${bk.title} konularını aç/kapat`}
                          aria-expanded={isExpanded}
                          className="inline-flex w-7 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    {isExpanded && (
                      <div className="ml-3 flex flex-col gap-1 border-l border-[var(--border-subtle)] pl-2">
                        {loadingBookTopicsId === bk.id ? (
                          <div className="flex items-center gap-1.5 py-2 text-[11px] text-[var(--text-muted)]">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            <span>Konular yükleniyor...</span>
                          </div>
                        ) : bookTopics.length === 0 ? (
                          <p className="py-1.5 text-[11px] text-[var(--text-muted)]">
                            Bu kitap için ders konusu eşleşmesi bulunamadı.
                          </p>
                        ) : (
                          bookTopics.map((tp) => {
                            const st = resolveBookTopicQuestionState({
                              topicId: tp.id,
                              topicQuestionCounts: bk.topicQuestionCounts,
                              topicQuestionProposals: bk.topicQuestionProposals,
                              topicQuestionMeta: bk.topicQuestionMeta,
                              solvedCountsByTopic: bk.solvedCountsByTopic,
                              bookVerificationStatus: bk.verificationStatus,
                              actorUid: coachUid,
                            });
                            const suggestedQ =
                              st.remainingQuestions > 0
                                ? Math.min(controller.defaultQuestions || 30, st.remainingQuestions)
                                : (controller.defaultQuestions || 30);
                            const btKey = `booktopic:${bk.id}:${tp.id}`;
                            const btPayload = createStagedTaskItem({
                              key: btKey,
                              title: `${bk.subjectTitle ? `${bk.subjectTitle} • ` : ''}${tp.title} (${bk.title})`,
                              blockType: 'question_practice',
                              taskTypeId: 'question_practice',
                              levelId: bk.levelId ?? controller.selectedLevelId ?? null,
                              subjectId: bk.subjectId ?? null,
                              subjectTitle: bk.subjectTitle ?? null,
                              topicId: tp.id,
                              topicTitle: tp.title,
                              bookId: bk.id,
                              bookTitle: bk.title,
                              suggestedMinutes: controller.defaultMinutes || 45,
                              suggestedQuestions: suggestedQ,
                            });
                            const countText =
                              st.totalQuestions > 0
                                ? `Kalan ${st.remainingQuestions}/${st.totalQuestions} soru · Öneri ${suggestedQ}`
                                : `Soru sayısı girilmemiş · Hedef ${suggestedQ}`;
                            return (
                              <SidebarTaskRow
                                key={btKey}
                                title={st.totalQuestions > 0 && st.remainingQuestions === 0 ? `✓ ${tp.title}` : tp.title}
                                subtitle={countText}
                                checked={controller.stagedKeys.has(btKey)}
                                quickAddLabel={`${tp.title} (${suggestedQ} soru) — ${quickTargetDayLabel} gününe doğrudan ekle`}
                                onToggleStage={() => controller.toggleUnique(btPayload)}
                                onQuickAdd={() => controller.handleQuickInsertItem(btPayload)}
                              />
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            <BookOpen className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>Sanal / Planlanan Kitaplar</span>
          </h3>
          <div className="flex flex-col gap-1.5">
            {VIRTUAL_BOOK_TIERS.map((tier) => {
              const vb = buildVirtualBookOption(
                tier.tier,
                controller.selectedSubject?.id ?? null,
                controller.selectedSubject?.title ?? null
              );
              const vKey = `vbook:${vb.id}:${controller.selectedSubject?.id ?? 'genel'}`;
              const payload = createStagedTaskItem({
                key: vKey,
                title: controller.selectedSubject ? `${controller.selectedSubject.title} • ${vb.title}` : vb.title,
                blockType: 'question_practice',
                taskTypeId: 'question_practice',
                subjectId: controller.selectedSubject?.id ?? null,
                subjectTitle: controller.selectedSubject?.title ?? null,
                bookId: vb.id,
                bookTitle: vb.title,
                suggestedMinutes: 50,
                suggestedQuestions: 40,
              });
              return (
                <SidebarTaskRow
                  key={vKey}
                  title={vb.title}
                  subtitle="Sanal kitap · 50 dk · 40 soru"
                  checked={controller.stagedKeys.has(vKey)}
                  quickAddLabel={`${vb.title} — ${quickTargetDayLabel} gününe doğrudan ekle`}
                  onToggleStage={() => controller.toggleUnique(payload)}
                  onQuickAdd={() => controller.handleQuickInsertItem(payload)}
                />
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-2 flex flex-col gap-1.5">
            <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              <PlayCircle className="h-3.5 w-3.5 text-[var(--status-info)]" aria-hidden="true" />
              <span>YouTube Kanal &amp; Video Seçici</span>
            </h3>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                aria-label="YouTube Düzey Filtresi"
                value={controller.selectedLevelId}
                onChange={(e) => controller.setSelectedLevelId(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="">Tüm Düzeyler</option>
                {controller.levels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
              <select
                aria-label="YouTube Ders Filtresi"
                value={controller.selectedSubjectId}
                onChange={(e) => controller.setSelectedSubjectId(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="">Tüm Dersler</option>
                {controller.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {(() => {
            const selectedLevel =
              controller.levels.find((l) => l.id === controller.selectedLevelId) ?? null;
            const selectedVideoIds = stagedItems
              .filter((item) => item.key.startsWith('ytvid:'))
              .map((item) => item.key.slice('ytvid:'.length));
            const buildVideoPayload = (p: SelectedYoutubeVideoPayload) =>
              createStagedTaskItem({
                key: `ytvid:${p.video.id}`,
                title: `${p.entry.channelName} • ${p.video.title}`,
                blockType: 'video_lesson',
                taskTypeId: 'video_lesson',
                levelId: controller.selectedLevelId || p.entry.levelIds[0] || null,
                subjectId: controller.selectedSubject?.id ?? p.entry.subjectId ?? null,
                subjectTitle: controller.selectedSubject?.title ?? p.entry.subjectTitle ?? null,
                resourceId: p.entry.id,
                resourceTitle: `${p.entry.channelName} — ${p.entry.title} (${p.video.title})`,
                videoId: p.video.id,
                videoUrl: p.video.videoUrl,
                channelTitle: p.entry.channelName,
                suggestedMinutes: Math.max(5, Math.min(360, p.video.durationMinutes || 30)),
                suggestedQuestions: 0,
              });

            return (
              <YoutubeChannelPlaylistPicker
                actorUid={coachUid}
                levelId={controller.selectedLevelId || null}
                levelCode={selectedLevel?.code ?? null}
                subjectId={controller.selectedSubject?.id ?? null}
                subjectTitle={controller.selectedSubject?.title ?? null}
                allowMultiSelect
                compact
                selectedVideoIds={selectedVideoIds}
                onChangeSelection={() => undefined}
                onToggleVideo={(payload) => controller.toggleUnique(buildVideoPayload(payload))}
                onQuickAddVideo={(payload) => controller.handleQuickInsertItem(buildVideoPayload(payload))}
                quickAddLabel={`${quickTargetDayLabel} gününe doğrudan ekle`}
              />
            );
          })()}
        </div>
      </div>
    );
  }

  if (controller.activeTab === 'quick_routines') {
    return (
      <div className="flex flex-col gap-3 min-w-0">
        <form
          onSubmit={controller.handleAddCustomTask}
          className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 p-2.5"
        >
          <p className="text-[11px] font-semibold text-[var(--text-primary)]">Özel Görev Oluştur</p>
          <input
            type="text"
            value={controller.customTitle}
            onChange={(e) => controller.setCustomTitle(e.target.value)}
            placeholder="Örn: TYT Matematik Deneme Analizi"
            className={INPUT_CLS}
          />
          <div className="grid grid-cols-3 gap-1.5">
            <select
              aria-label="Görev Türü"
              value={controller.customTaskTypeId}
              onChange={(e) => controller.setCustomTaskTypeId(e.target.value)}
              className={INPUT_CLS}
            >
              {controller.taskTypeList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.labelTr}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={5}
              max={360}
              aria-label="Dakika"
              value={controller.customMinutes}
              onChange={(e) => controller.setCustomMinutes(Math.max(5, Number(e.target.value) || 45))}
              placeholder="dk"
              className={`${INPUT_CLS} tabular-nums`}
            />
            <input
              type="number"
              min={0}
              max={500}
              aria-label="Soru"
              value={controller.customQuestions}
              onChange={(e) => controller.setCustomQuestions(Math.max(0, Number(e.target.value) || 0))}
              placeholder="soru"
              className={`${INPUT_CLS} tabular-nums`}
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="submit"
              disabled={!controller.customTitle.trim()}
              className="inline-flex h-8 items-center justify-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Havuza Ekle</span>
            </button>
            <button
              type="button"
              disabled={!controller.customTitle.trim()}
              onClick={() => controller.handleQuickInsertCustomTask()}
              className="inline-flex h-8 items-center justify-center gap-1 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-2.5 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="truncate">{quickTargetDayLabel} Ekle</span>
            </button>
          </div>
        </form>

        <div className="flex flex-col gap-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Hızlı Rutin Blokları
          </p>
          {controller.routineTaskTypes.map((cfg) => {
            const def = getRoutineDefaultTargets(cfg);
            const count = stagedItems.filter((i) => i.routineId === cfg.id).length;
            return (
              <div
                key={cfg.id}
                className={`flex items-center justify-between gap-2 rounded-[var(--radius-md)] border px-2.5 py-2 transition-colors ${
                  count > 0
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    {cfg.requiresExamResultOnComplete ? (
                      <Sparkles className="h-3.5 w-3.5 text-[var(--accent-warm)] shrink-0" aria-hidden="true" />
                    ) : (
                      <BookOpen className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">{cfg.labelTr}</span>
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {def.minutes} dk{def.questions > 0 ? ` · ${def.questions} soru` : ''} · {cfg.defaultWeight.toFixed(1)}x
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {count > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => controller.removeLastRoutine(cfg.id)}
                        aria-label={`${cfg.labelTr} sayısını azalt`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        <Minus className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <span className="w-5 text-center text-xs font-semibold text-[var(--accent-primary)] tabular-nums">
                        {count}
                      </span>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => controller.addRoutine(cfg)}
                    title="Havuza ekle"
                    aria-label={`${cfg.labelTr} havuza ekle`}
                    className="inline-flex h-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                  >
                    Havuz
                  </button>
                  <button
                    type="button"
                    onClick={() => controller.handleQuickInsertItem(controller.buildRoutineStagedItem(cfg))}
                    title={`${cfg.labelTr} — ${quickTargetDayLabel} gününe doğrudan ekle`}
                    aria-label={`${cfg.labelTr} ${quickTargetDayLabel} gününe doğrudan ekle`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent-primary)] text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <TaskPoolAiPanel
      coachUid={coachUid}
      studentDisplayName={studentDisplayName}
      weekDescriptor={weekDescriptor}
      existingDayLoadMinutes={existingDayLoadMinutes}
      subjectMultipliers={subjectMultipliers}
      stagedItems={stagedItems}
      selectedDays={controller.selectedDays}
      defaultMinutes={controller.defaultMinutes}
      defaultQuestions={controller.defaultQuestions}
      aiPreview={controller.aiPreview}
      aiApplyMode={controller.aiApplyMode}
      compact
      onChangeAiPreview={controller.setAiPreview}
      onChangeAiApplyMode={controller.setAiApplyMode}
      onUpdateItem={(key, patch) =>
        onChangeStagedItems(stagedItems.map((it) => (it.key === key ? { ...it, ...patch } : it)))
      }
      onRemoveItem={(key) => onChangeStagedItems(stagedItems.filter((it) => it.key !== key))}
      onToggleTargetDay={controller.toggleSpreadDay}
    />
  );
};
