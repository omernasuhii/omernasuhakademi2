// FILE: src/components/program/ProgramTemplatesDrawer.tsx
import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Archive, CheckCircle2, ChevronDown, ChevronUp, LayoutTemplate, Loader2, Pencil, RefreshCw, Search, X,
} from 'lucide-react';
import { ResponsiveTabs, type ResponsiveTabItem } from '@/components/ui/ResponsiveTabs';
import type { WeeklyProgramTemplateItem } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ExtendedWeeklyProgramBlock } from '@/lib/utils/program-calculations';
import { PROGRAM_DAYS_OF_WEEK, type IstanbulWeekDescriptor, type ProgramDayOfWeek } from '@/lib/utils/weekly-program-calendar';
import type { WeeklyProgramBlock, WeeklyProgramTemplateBlock } from '@/lib/utils/weekly-program-engine';
import { formatMinutesCompact } from './WeeklyProgramKpiBar';

export type TemplateScope = 'personal' | 'institution' | 'system';
export type TemplateExamCategory = 'YKS' | 'LGS' | 'KPSS' | 'SCHOOL' | 'OTHER';

export interface ProgramTemplatesDrawerProps {
  isOpen: boolean; actorUid: string | null; actorRoleId: string | null | undefined;
  isSuperAdmin: boolean; hasOrgScope: boolean; weekDescriptor: IstanbulWeekDescriptor;
  currentWeekBlocks: readonly (ExtendedWeeklyProgramBlock | WeeklyProgramBlock)[];
  templates: readonly WeeklyProgramTemplateItem[];
  isLoadingTemplates: boolean; isSavingTemplate: boolean; isApplyingTemplate: boolean;
  onClose: () => void; onRefreshTemplates: () => void;
  onSaveTemplate: (input: {
    templateId?: string | null; title: string; description?: string | null; scope?: TemplateScope;
    examCategory?: TemplateExamCategory; trackId?: string | null; tags?: string[];
    blocks: WeeklyProgramTemplateBlock[]; archive?: boolean;
  }) => Promise<unknown>;
  onApplyTemplate: (input: { templateId: string; mode: 'replace_planned' | 'merge_append'; lockAppliedBlocks: boolean }) => Promise<unknown>;
}

const INPUT_CLS = 'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60';
const SCOPE_FILTERS: readonly ('all' | TemplateScope)[] = ['all', 'personal', 'institution', 'system'];
const EXAM_CATEGORIES: readonly TemplateExamCategory[] = ['YKS', 'LGS', 'KPSS', 'SCHOOL', 'OTHER'];
const CATEGORY_FILTERS: readonly ('all' | TemplateExamCategory)[] = ['all', ...EXAM_CATEGORIES];
const TRACK_OPTIONS = ['', 'SAY', 'EA', 'SOZ', 'DIL', 'TYT'] as const;

function stripExecutionToTemplateBlock(b: ExtendedWeeklyProgramBlock | WeeklyProgramBlock): WeeklyProgramTemplateBlock {
  return {
    id: b.id, dayOfWeek: b.dayOfWeek, orderIndex: b.orderIndex, blockType: b.blockType, title: b.title,
    levelId: b.levelId, subjectId: b.subjectId, subjectTitle: b.subjectTitle, topicId: b.topicId,
    topicTitle: b.topicTitle, subtopicIds: [...b.subtopicIds], resourceId: b.resourceId,
    resourceTitle: b.resourceTitle, startTime: b.startTime, endTime: b.endTime,
    plannedMinutes: b.plannedMinutes, targetQuestions: b.targetQuestions,
    lockedByCoach: b.lockedByCoach, coachNote: b.coachNote,
  };
}

function groupTemplateBlocksByDay(blocks: readonly WeeklyProgramTemplateBlock[]): Array<{
  dayOfWeek: ProgramDayOfWeek; totalMinutes: number; items: WeeklyProgramTemplateBlock[];
}> {
  const byDay = new Map<ProgramDayOfWeek, WeeklyProgramTemplateBlock[]>();
  for (const b of blocks) {
    const list = byDay.get(b.dayOfWeek) ?? [];
    list.push(b);
    byDay.set(b.dayOfWeek, list);
  }
  return PROGRAM_DAYS_OF_WEEK
    .filter((dow) => (byDay.get(dow)?.length ?? 0) > 0)
    .map((dow) => {
      const items = [...(byDay.get(dow) ?? [])].sort((a, b) => a.orderIndex - b.orderIndex);
      return { dayOfWeek: dow, totalMinutes: items.reduce((s, x) => s + Math.max(0, x.plannedMinutes), 0), items };
    });
}

export const ProgramTemplatesDrawer: React.FC<ProgramTemplatesDrawerProps> = ({
  isOpen, actorUid, isSuperAdmin, hasOrgScope, currentWeekBlocks, templates,
  isLoadingTemplates, isSavingTemplate, isApplyingTemplate, onClose, onRefreshTemplates,
  onSaveTemplate, onApplyTemplate,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();
  const isBusy = isSavingTemplate || isApplyingTemplate;

  const [activeTab, setActiveTab] = useState<'apply' | 'create'>('apply');
  const [searchQuery, setSearchQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | TemplateScope>('all');
  const [examFilter, setExamFilter] = useState<'all' | TemplateExamCategory>('all');
  const [expandedTemplateId, setExpandedTemplateId] = useState<string | null>(null);
  const [applyMode, setApplyMode] = useState<'replace_planned' | 'merge_append'>('replace_planned');
  const [lockApplied, setLockApplied] = useState(true);
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [editingTemplateName, setEditingTemplateName] = useState<string>('');
  const [tplTitle, setTplTitle] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [tplExam, setTplExam] = useState<TemplateExamCategory>('YKS');
  const [tplTrack, setTplTrack] = useState<string>('');
  const [tplScope, setTplScope] = useState<TemplateScope>('personal');
  const [tplTags, setTplTags] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setConfirmArchiveId(null);
    setSavedSuccess(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !isBusy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isBusy, onClose]);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr');
    return templates.filter((tpl) => {
      if (scopeFilter !== 'all' && tpl.scope !== scopeFilter) return false;
      if (examFilter !== 'all' && tpl.examCategory !== examFilter) return false;
      if (!q) return true;
      return `${tpl.title} ${tpl.description ?? ''} ${tpl.examCategory} ${tpl.trackId ?? ''} ${tpl.tags.join(' ')}`.toLocaleLowerCase('tr').includes(q);
    });
  }, [templates, scopeFilter, examFilter, searchQuery]);

  const tabs = useMemo<ResponsiveTabItem<'apply' | 'create'>[]>(
    () => [
      { id: 'apply', label: t('weeklyProgram.templates.tabApply'), badge: templates.length },
      { id: 'create', label: t('weeklyProgram.templates.tabCreate') },
    ],
    [t, templates.length]
  );

  if (!isOpen) return null;

  const availableScopes: TemplateScope[] = ['personal', ...(hasOrgScope ? ['institution' as const] : []), ...(isSuperAdmin ? ['system' as const] : [])];
  const scopeLabelMap: Record<'all' | TemplateScope, string> = {
    all: t('weeklyProgram.templates.scopeAll'), personal: t('weeklyProgram.templates.scopePersonal'),
    institution: t('weeklyProgram.templates.scopeInstitution'), system: t('weeklyProgram.templates.scopeSystem'),
  };

  const resetCreateForm = () => {
    setEditingTemplateId(null); setEditingTemplateName('');
    setTplTitle(''); setTplDesc(''); setTplExam('YKS'); setTplTrack(''); setTplScope('personal'); setTplTags('');
  };

  const handleStartUpdateTemplate = (tpl: WeeklyProgramTemplateItem) => {
    setEditingTemplateId(tpl.id);
    setEditingTemplateName(tpl.title);
    setTplTitle(tpl.title);
    setTplDesc(tpl.description ?? '');
    setTplExam(tpl.examCategory);
    setTplTrack(tpl.trackId ?? '');
    setTplScope(availableScopes.includes(tpl.scope) ? tpl.scope : 'personal');
    setTplTags(tpl.tags.join(', '));
    setSavedSuccess(false);
    setActiveTab('create');
  };

  const handleSaveTemplateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy || !tplTitle.trim() || currentWeekBlocks.length === 0) return;
    const result = await onSaveTemplate({
      templateId: editingTemplateId ?? undefined,
      title: tplTitle.trim(), description: tplDesc.trim() || null,
      scope: availableScopes.includes(tplScope) ? tplScope : 'personal',
      examCategory: tplExam, trackId: tplTrack || null,
      tags: tplTags.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 8),
      blocks: currentWeekBlocks.map(stripExecutionToTemplateBlock),
    });
    if (result !== null && result !== undefined) {
      resetCreateForm();
      setSavedSuccess(true);
      setActiveTab('apply');
    }
  };

  return (
    <div className="fixed inset-0 z-[calc(var(--z-drawer,60)+12)] flex justify-end bg-[var(--bg-overlay)] backdrop-blur-[2px]">
      <aside role="dialog" aria-modal="true" aria-labelledby={headingId} className="flex h-[100dvh] w-[min(100vw,500px)] flex-col border-l border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <LayoutTemplate className="h-4 w-4 shrink-0 text-[var(--accent-secondary)]" aria-hidden="true" />
            <h2 id={headingId} className="truncate text-base font-semibold text-[var(--text-primary)]">{t('weeklyProgram.templates.drawerTitle')}</h2>
          </div>
          <button type="button" disabled={isBusy} onClick={onClose} aria-label={t('weeklyProgram.editor.closeAria')} className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-50">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="border-b border-[var(--border-subtle)] px-5 pt-2.5">
          <ResponsiveTabs tabs={tabs} activeTab={activeTab} onChange={setActiveTab} ariaLabel={t('weeklyProgram.templates.drawerTitle')} variant="underline" size="sm" idPrefix="wp-templates" />
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 min-w-0">
          {savedSuccess && (
            <div className="mb-3 flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--status-success)]/40 bg-[var(--status-success-soft)] px-3 py-2 text-xs font-medium text-[var(--status-success)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('weeklyProgram.templates.savedSuccessNotice')}</span>
            </div>
          )}

          {activeTab === 'apply' ? (
            <div className="flex flex-col gap-3 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="relative flex-1 min-w-0">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                  <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={t('weeklyProgram.templates.searchPlaceholder')} className={`${INPUT_CLS} pl-8`} />
                </div>
                <button type="button" disabled={isLoadingTemplates} onClick={onRefreshTemplates} aria-label={t('weeklyProgram.templates.refreshAria')} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50">
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoadingTemplates ? 'animate-spin' : ''}`} aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {SCOPE_FILTERS.map((sc) => (
                  <button key={sc} type="button" aria-pressed={scopeFilter === sc} onClick={() => setScopeFilter(sc)} className={`h-7 rounded-[var(--radius-sm)] border px-2.5 text-[11px] font-medium transition-colors ${scopeFilter === sc ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'}`}>
                    {scopeLabelMap[sc]}
                  </button>
                ))}
              </div>

              {/* Sınav Kategorisi Filtresi */}
              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_FILTERS.map((cat) => (
                  <button key={cat} type="button" aria-pressed={examFilter === cat} onClick={() => setExamFilter(cat)} className={`h-6 rounded-[var(--radius-sm)] border px-2 text-[10px] font-semibold transition-colors ${examFilter === cat ? 'border-[var(--accent-secondary)] bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}>
                    {cat === 'all' ? t('weeklyProgram.templates.categoryAll') : cat}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/65 p-3">
                <span className="text-xs font-semibold text-[var(--text-primary)]">{t('weeklyProgram.templates.applyModeLabel')}</span>
                <label className="flex items-start gap-2 cursor-pointer text-xs">
                  <input type="radio" name="tplApplyMode" checked={applyMode === 'replace_planned'} onChange={() => setApplyMode('replace_planned')} className="mt-0.5 accent-[var(--accent-primary)]" />
                  <span><span className="font-medium text-[var(--text-primary)]">{t('weeklyProgram.templates.modeReplacePlanned')}</span><span className="block text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.templates.modeReplacePlannedHint')}</span></span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer text-xs">
                  <input type="radio" name="tplApplyMode" checked={applyMode === 'merge_append'} onChange={() => setApplyMode('merge_append')} className="mt-0.5 accent-[var(--accent-primary)]" />
                  <span><span className="font-medium text-[var(--text-primary)]">{t('weeklyProgram.templates.modeMergeAppend')}</span><span className="block text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.templates.modeMergeAppendHint')}</span></span>
                </label>
                <label className="mt-1 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-2 cursor-pointer text-xs text-[var(--text-secondary)]">
                  <input type="checkbox" checked={lockApplied} onChange={(e) => setLockApplied(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--accent-primary)]" />
                  <span>{t('weeklyProgram.templates.lockAppliedLabel')}</span>
                </label>
              </div>

              {isLoadingTemplates ? (
                <div className="flex flex-col gap-2">
                  <div className="ui-skeleton-shimmer h-24 rounded-[var(--radius-md)]" />
                  <div className="ui-skeleton-shimmer h-24 rounded-[var(--radius-md)]" />
                </div>
              ) : filteredTemplates.length === 0 ? (
                <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] py-8 text-center text-xs text-[var(--text-muted)]">{t('weeklyProgram.templates.emptyTemplates')}</p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {filteredTemplates.map((tpl) => {
                    const canManageTpl = isSuperAdmin || (Boolean(actorUid) && tpl.ownerUid === actorUid);
                    const isConfirming = confirmArchiveId === tpl.id;
                    const isExpanded = expandedTemplateId === tpl.id;
                    const dayGroups = isExpanded ? groupTemplateBlocksByDay(tpl.blocks) : [];

                    return (
                      <article key={tpl.id} className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/40 p-3 min-w-0">
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <h3 className="text-xs font-semibold text-[var(--text-primary)] break-words">{tpl.title}</h3>
                          <span className="shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">{scopeLabelMap[tpl.scope]}</span>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {tpl.examCategory}{tpl.trackId ? ` · ${tpl.trackId}` : ''} · {t('weeklyProgram.templates.blocksMeta', { blocks: tpl.blocks.length, duration: formatMinutesCompact(tpl.totalPlannedMinutes), questions: tpl.totalTargetQuestions })}
                        </p>
                        {tpl.description && <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{tpl.description}</p>}

                        {/* Gün-Gün Şablon İçeriği Önizleme Tetikleyici */}
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedTemplateId(isExpanded ? null : tpl.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                          >
                            {isExpanded ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
                            <span>{isExpanded ? t('weeklyProgram.templates.previewHide') : t('weeklyProgram.templates.previewShow')}</span>
                          </button>
                          {canManageTpl && (
                            <button
                              type="button"
                              disabled={isBusy || currentWeekBlocks.length === 0}
                              onClick={() => handleStartUpdateTemplate(tpl)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              <span>{t('weeklyProgram.templates.updateWithCurrentWeek')}</span>
                            </button>
                          )}
                        </div>

                        {isExpanded && (
                          <div className="flex flex-col gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-[11px]">
                            {dayGroups.length === 0 ? (
                              <p className="text-[var(--text-muted)]">{t('weeklyProgram.templates.previewEmpty')}</p>
                            ) : dayGroups.map((g) => (
                              <div key={g.dayOfWeek} className="min-w-0">
                                <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                                  {t(`weeklyProgram.days.${g.dayOfWeek}`)} ({g.items.length} · {formatMinutesCompact(g.totalMinutes)}):
                                </span>{' '}
                                <span className="text-[var(--text-secondary)]">
                                  {g.items.map((b) => b.title).join(', ')}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                          <button type="button" disabled={isBusy} onClick={() => void onApplyTemplate({ templateId: tpl.id, mode: applyMode, lockAppliedBlocks: lockApplied })} className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-55">
                            {isApplyingTemplate && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                            <span>{isApplyingTemplate ? t('weeklyProgram.templates.applyingButton') : t('weeklyProgram.templates.applyButton')}</span>
                          </button>
                          {canManageTpl && (isConfirming ? (
                            <div className="flex items-center gap-1.5">
                              <button type="button" disabled={isBusy} onClick={() => { setConfirmArchiveId(null); void onSaveTemplate({ templateId: tpl.id, title: tpl.title, blocks: tpl.blocks, archive: true }); }} className="inline-flex h-7 items-center rounded-[var(--radius-sm)] bg-[var(--status-danger)] px-2.5 text-[11px] font-semibold text-[var(--text-on-danger)] disabled:opacity-55">{t('weeklyProgram.templates.confirmArchiveButton')}</button>
                              <button type="button" onClick={() => setConfirmArchiveId(null)} className="inline-flex h-7 items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2 text-[11px] text-[var(--text-secondary)]">{t('weeklyProgram.templates.cancelArchiveButton')}</button>
                            </div>
                          ) : (
                            <button type="button" disabled={isBusy} onClick={() => setConfirmArchiveId(tpl.id)} className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger)] disabled:opacity-50">
                              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t('weeklyProgram.templates.archiveButton')}</span>
                            </button>
                          ))}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          ) : currentWeekBlocks.length === 0 ? (
            <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] px-4 py-10 text-center text-xs text-[var(--text-muted)]">{t('weeklyProgram.templates.createEmptyWeekNotice')}</p>
          ) : (
            <form onSubmit={(e) => void handleSaveTemplateSubmit(e)} className="flex flex-col gap-3 min-w-0">
              {editingTemplateId && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--accent-primary)]/40 bg-[var(--accent-primary-soft)] px-3 py-2 text-xs">
                  <span className="font-medium text-[var(--text-primary)]">
                    {t('weeklyProgram.templates.editingTemplateBanner', { title: editingTemplateName })}
                  </span>
                  <button type="button" onClick={resetCreateForm} className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline">
                    {t('weeklyProgram.templates.switchToCreateNew')}
                  </button>
                </div>
              )}
              <div><label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">{t('weeklyProgram.templates.titleLabel')}</label><input type="text" required maxLength={100} disabled={isBusy} value={tplTitle} onChange={(e) => setTplTitle(e.target.value)} placeholder={t('weeklyProgram.templates.titlePlaceholder')} className={INPUT_CLS} /></div>
              <div><label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">{t('weeklyProgram.templates.descriptionLabel')}</label><textarea rows={2} maxLength={400} disabled={isBusy} value={tplDesc} onChange={(e) => setTplDesc(e.target.value)} placeholder={t('weeklyProgram.templates.descriptionPlaceholder')} className={`${INPUT_CLS} resize-none`} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">{t('weeklyProgram.templates.examCategoryLabel')}</label><select disabled={isBusy} value={tplExam} onChange={(e) => setTplExam(e.target.value as TemplateExamCategory)} className={INPUT_CLS}>{EXAM_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
                <div><label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">{t('weeklyProgram.templates.trackLabel')}</label><select disabled={isBusy} value={tplTrack} onChange={(e) => setTplTrack(e.target.value)} className={INPUT_CLS}>{TRACK_OPTIONS.map((tr) => <option key={tr || 'gen'} value={tr}>{tr || t('weeklyProgram.templates.trackGeneral')}</option>)}</select></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">{t('weeklyProgram.templates.scopeLabel')}</label><select disabled={isBusy} value={tplScope} onChange={(e) => setTplScope(e.target.value as TemplateScope)} className={INPUT_CLS}>{availableScopes.map((sc) => <option key={sc} value={sc}>{scopeLabelMap[sc]}</option>)}</select></div>
                <div><label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">{t('weeklyProgram.templates.tagsLabel')}</label><input type="text" maxLength={120} disabled={isBusy} value={tplTags} onChange={(e) => setTplTags(e.target.value)} placeholder={t('weeklyProgram.templates.tagsPlaceholder')} className={INPUT_CLS} /></div>
              </div>
              <button type="submit" disabled={isBusy || !tplTitle.trim()} className="mt-2 inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55">
                {isSavingTemplate && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>
                  {isSavingTemplate
                    ? t('weeklyProgram.templates.savingTemplateButton')
                    : editingTemplateId
                      ? t('weeklyProgram.templates.updateTemplateButton')
                      : t('weeklyProgram.templates.saveTemplateButton')}
                </span>
              </button>
            </form>
          )}
        </div>
      </aside>
    </div>
  );
};
