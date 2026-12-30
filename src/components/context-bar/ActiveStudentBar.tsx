// FILE: src/components/context-bar/ActiveStudentBar.tsx
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, RefreshCw, Search, Users, X } from 'lucide-react';
import { useActiveStudentStore } from '@/lib/stores/activeStudentStore';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  buildStudentSubtitle, filterSelectableStudents, formatStudentRelationBadge,
  type SelectableStudentItem, type StudentBadgeLabels,
} from '@/lib/utils/active-student-context';

export interface ActiveStudentBarProps {
  /** Opsiyonel: seçim değiştiğinde dışarıyı haberdar eder (ör. Koç'un rota senkronu için) */
  onStudentChanged?: (student: SelectableStudentItem | null) => void;
  /** Seçili öğrenciyi temizleme ("Genel Görünüme Dön" / X) butonuna izin verilip verilmeyeceği */
  allowClear?: boolean;
  /** Görünüm varyantı: üst çubuk (varsayılan) veya sol menüdeki seçili öğrenci kartı */
  variant?: 'topbar' | 'sidebar-card';
  /** Daraltılmış sol menü (ikon modu) için kompakt görünüm */
  compact?: boolean;
  className?: string;
}

export type TranslateFn = (key: string, params?: Record<string, string | number>) => string;

export function resolveLocalizedStudentBadge(student: SelectableStudentItem, t: TranslateFn): StudentBadgeLabels {
  const base = formatStudentRelationBadge(student);
  const orgName = typeof student.orgName === 'string' && student.orgName.trim() ? student.orgName.trim() : null;
  if (student.relationKind === 'independent_coaching') return { label: t('studentBar.badge.independent'), tone: base.tone };
  if (student.relationKind === 'institutional_coaching' || student.relationKind === 'org_student') {
    const inst = t('studentBar.badge.institutional');
    return { label: orgName ? `${orgName} • ${inst}` : inst, tone: base.tone };
  }
  if (student.relationKind === 'external_coaching') {
    const ext = t('studentBar.badge.externalCoaching');
    return { label: orgName ? `${orgName} • ${ext}` : ext, tone: base.tone };
  }
  if (student.relationKind === 'family_child') {
    const child = t('studentBar.badge.familyChild');
    return { label: orgName ? `${orgName} • ${child}` : child, tone: base.tone };
  }
  if (student.relationKind === 'private_tutoring') {
    const credit = student.creditSummary;
    if (!credit) return { label: orgName ? `${orgName} • ${t('studentBar.badge.tutoring')}` : t('studentBar.badge.tutoring'), tone: base.tone };
    if (credit.isUnlimited) return { label: orgName ? `${orgName} • ${t('studentBar.badge.unlimitedCredits')}` : t('studentBar.badge.unlimitedCredits'), tone: base.tone };
    if (credit.remainingCredits !== null && credit.remainingCredits <= 0) return { label: t('studentBar.badge.creditsDepleted'), tone: 'danger' };
    if (credit.remainingCredits !== null && credit.totalCredits !== null) return { label: `${credit.remainingCredits}/${credit.totalCredits} ${t('studentBar.badge.lessonUnit')}`, tone: base.tone };
    if (credit.remainingCredits !== null) return { label: `${credit.remainingCredits} ${t('studentBar.badge.lessonUnit')}`, tone: base.tone };
    return { label: orgName ? `${orgName} • ${t('studentBar.badge.tutoring')}` : t('studentBar.badge.tutoring'), tone: base.tone };
  }
  return base;
}

export function getBadgeToneClass(student: SelectableStudentItem, tone: StudentBadgeLabels['tone']): string {
  if (tone === 'danger') return 'bg-[var(--status-danger-soft)] text-[var(--status-danger)] border-[color-mix(in_srgb,var(--status-danger)_35%,transparent)]';
  if (tone === 'warning') return 'bg-[var(--accent-warm-soft)] text-[var(--accent-gold)] border-[color-mix(in_srgb,var(--accent-gold)_35%,transparent)]';
  if (student.relationKind === 'institutional_coaching' || student.relationKind === 'org_student') {
    return 'bg-[color-mix(in_srgb,var(--accent-gold)_15%,transparent)] text-[var(--accent-gold)] border-[color-mix(in_srgb,var(--accent-gold)_32%,transparent)]';
  }
  if (tone === 'success') return 'bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)] border-[color-mix(in_srgb,var(--accent-secondary)_32%,transparent)]';
  return 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[color-mix(in_srgb,var(--accent-primary)_32%,transparent)]';
}

export function getStudentInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Ö';
  if (parts.length === 1) return parts[0].slice(0, 2).toLocaleUpperCase('tr-TR');
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toLocaleUpperCase('tr-TR');
}

export function ActiveStudentBar({
  onStudentChanged,
  allowClear = true,
  variant = 'topbar',
  compact = false,
  className,
}: ActiveStudentBarProps) {
  const { t } = useI18nStore();
  const {
    actorScope, selectedStudent, selectableStudents, searchQuery,
    isLoading, error, selectActiveStudent, clearActiveStudent,
    setSearchQuery, loadSelectableStudents, searchAdminStudents,
  } = useActiveStudentStore();

  const [isOpen, setIsOpen] = useState(false);
  const [localQuery, setLocalQuery] = useState(searchQuery);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const focusId = window.setTimeout(() => inputRef.current?.focus(), 10);
    const onMouseDown = (event: MouseEvent) => {
      if (event.target instanceof Node && containerRef.current && !containerRef.current.contains(event.target)) setIsOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setIsOpen(false); };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusId);
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || actorScope !== 'admin') return;
    const timer = window.setTimeout(() => {
      if (localQuery.trim().length >= 2) void searchAdminStudents(localQuery);
      else setSearchQuery(localQuery);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [isOpen, actorScope, localQuery, searchAdminStudents, setSearchQuery]);

  const filteredList = useMemo(
    () => (actorScope === 'admin' && localQuery.trim().length >= 2
      ? selectableStudents
      : filterSelectableStudents(selectableStudents, localQuery)),
    [actorScope, selectableStudents, localQuery]
  );

  if (actorScope === 'none') return null;

  const isParentSingle = actorScope === 'parent' && selectableStudents.length <= 1;
  const canClear = allowClear && actorScope !== 'parent' && Boolean(selectedStudent);
  const selectedBadge = selectedStudent ? resolveLocalizedStudentBadge(selectedStudent, t) : null;
  const placeholderText = t(`studentBar.placeholder.${actorScope}`);

  const handleSelect = (student: SelectableStudentItem) => {
    selectActiveStudent(student);
    setIsOpen(false);
    onStudentChanged?.(student);
  };

  const handleClear = () => {
    clearActiveStudent();
    setIsOpen(false);
    onStudentChanged?.(null);
  };

  const handleRefresh = () => {
    if (actorScope === 'admin' && localQuery.trim().length >= 2) {
      void searchAdminStudents(localQuery);
      return;
    }
    void loadSelectableStudents(true);
  };

  if (isParentSingle) {
    const onlyChild = selectableStudents[0] ?? selectedStudent;
    const onlyBadge = onlyChild ? resolveLocalizedStudentBadge(onlyChild, t) : null;
    return (
      <div
        data-tour-id="topbar-student-selector"
        className={`inline-flex items-center gap-2 min-w-0 max-w-[min(100%,340px)] px-2.5 py-1.5 rounded-[var(--radius-full)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] ${className ?? ''}`}
      >
        <span className="h-6 w-6 shrink-0 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] text-[11px] font-bold flex items-center justify-center">
          {onlyChild ? getStudentInitials(onlyChild.displayName) : <Users className="h-3.5 w-3.5" aria-hidden="true" />}
        </span>
        <span className="truncate text-[length:var(--text-xs)] font-medium text-[var(--text-primary)]">
          {onlyChild ? onlyChild.displayName : t('studentBar.parentPendingLink')}
        </span>
        {onlyChild && onlyBadge && (
          <span className={`hidden sm:inline-flex shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${getBadgeToneClass(onlyChild, onlyBadge.tone)}`}>
            {onlyBadge.label}
          </span>
        )}
      </div>
    );
  }

  const isSidebarCard = variant === 'sidebar-card';
  const selectedSubtitle = selectedStudent ? buildStudentSubtitle(selectedStudent) : null;

  const dropdownPositionClass = isSidebarCard
    ? compact
      ? 'left-[calc(100%+10px)] top-0 w-[min(86vw,300px)] z-[calc(var(--z-sidebar,40)+20)]'
      : 'left-0 right-0 top-[calc(100%+6px)] w-full min-w-[230px] z-[calc(var(--z-sidebar,40)+20)]'
    : 'left-0 top-[calc(100%+6px)] w-[min(92vw,360px)] z-[calc(var(--z-topbar,30)+15)]';

  return (
    <div
      ref={containerRef}
      className={
        isSidebarCard
          ? `relative w-full min-w-0 ${className ?? ''}`
          : `relative inline-flex items-center gap-1 min-w-0 max-w-full ${className ?? ''}`
      }
    >
      {isSidebarCard ? (
        compact ? (
          <button
            type="button"
            data-tour-id="topbar-student-selector"
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            aria-label={selectedStudent ? selectedStudent.displayName : placeholderText}
            title={selectedStudent ? `${selectedStudent.displayName}${selectedSubtitle ? ` • ${selectedSubtitle}` : ''}` : placeholderText}
            onClick={() => setIsOpen((prev) => !prev)}
            className="h-8 w-8 rounded-full bg-[var(--accent-primary-soft)] hover:bg-[color-mix(in_srgb,var(--accent-primary)_22%,transparent)] text-[var(--accent-primary)] font-semibold text-xs flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            {selectedStudent ? getStudentInitials(selectedStudent.displayName) : <Users className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
        ) : (
          <div className="space-y-2">
            <button
              type="button"
              data-tour-id="topbar-student-selector"
              aria-haspopup="listbox"
              aria-expanded={isOpen}
              onClick={() => setIsOpen((prev) => !prev)}
              className="w-full flex items-center gap-2.5 min-w-0 text-left rounded-[var(--radius-sm)] p-1 -m-1 hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
            >
              <span
                aria-hidden="true"
                className="h-8 w-8 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold text-xs flex items-center justify-center shrink-0"
              >
                {selectedStudent ? getStudentInitials(selectedStudent.displayName) : <Users className="h-4 w-4" aria-hidden="true" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] uppercase tracking-wider text-[var(--text-muted)] truncate">
                  {t('panelShell.sidebar.selectedStudentLabel')}
                </span>
                <span className="block text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)] overflow-hidden text-ellipsis whitespace-nowrap">
                  {selectedStudent ? selectedStudent.displayName : placeholderText}
                </span>
                {selectedSubtitle && (
                  <span className="block text-[11px] text-[var(--text-secondary)] truncate">
                    {selectedSubtitle}
                  </span>
                )}
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform ${isOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>

            {selectedStudent && selectedBadge && (
              <div className={`inline-flex max-w-full items-center px-2 py-0.5 rounded-[var(--radius-full)] border text-[11px] font-medium truncate ${getBadgeToneClass(selectedStudent, selectedBadge.tone)}`}>
                {selectedBadge.label}
              </div>
            )}
          </div>
        )
      ) : (
        <>
          <button
            type="button"
            data-tour-id="topbar-student-selector"
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            onClick={() => setIsOpen((prev) => !prev)}
            style={{ borderColor: selectedStudent ? 'color-mix(in srgb, var(--accent-primary) 42%, var(--border-subtle))' : 'var(--border-subtle)' }}
            className="inline-flex items-center gap-2 min-w-0 max-w-[min(100%,340px)] px-2.5 py-1.5 rounded-[var(--radius-full)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface-hover)] border text-left transition-colors"
          >
            <span className="h-6 w-6 shrink-0 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] text-[11px] font-bold flex items-center justify-center">
              {selectedStudent ? getStudentInitials(selectedStudent.displayName) : <Users className="h-3.5 w-3.5" aria-hidden="true" />}
            </span>
            <span className="min-w-0 flex-1 flex items-center gap-1.5">
              <span className="truncate text-[length:var(--text-xs)] font-medium text-[var(--text-primary)]">
                {selectedStudent ? selectedStudent.displayName : placeholderText}
              </span>
              {selectedStudent && selectedBadge && (
                <span className={`hidden md:inline-flex shrink-0 px-1.5 py-0.5 rounded-full border text-[10px] font-semibold leading-none ${getBadgeToneClass(selectedStudent, selectedBadge.tone)}`}>
                  {selectedBadge.label}
                </span>
              )}
            </span>
            <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>

          {canClear && (
            <button
              type="button"
              onClick={handleClear}
              aria-label={t('studentBar.clearSelection')}
              title={t('studentBar.clearSelection')}
              className="h-7 w-7 shrink-0 inline-flex items-center justify-center rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </>
      )}

      {isOpen && (
        <div
          role="listbox"
          aria-label={placeholderText}
          className={`absolute ${dropdownPositionClass} rounded-[var(--shell-radius-md,12px)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-[var(--shadow-glass)] overflow-hidden`}
        >
          <div className="flex items-center gap-1.5 p-2 border-b border-[var(--border-subtle)]">
            <div className="relative flex-1 min-w-0 flex items-center">
              <Search className="h-3.5 w-3.5 absolute left-2.5 text-[var(--text-muted)] pointer-events-none" aria-hidden="true" />
              <input
                ref={inputRef}
                type="search"
                value={localQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setLocalQuery(val);
                  if (actorScope !== 'admin') setSearchQuery(val);
                }}
                placeholder={actorScope === 'admin' ? t('studentBar.adminSearchPlaceholder') : t('studentBar.searchPlaceholder')}
                className="w-full h-8 pl-8 pr-7 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[length:var(--text-xs)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-focus)]"
              />
              {localQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setLocalQuery('');
                    setSearchQuery('');
                    if (actorScope === 'admin') {
                      void loadSelectableStudents(true);
                    }
                  }}
                  aria-label={t('studentBar.clearSelection')}
                  className="absolute right-1.5 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isLoading}
              aria-label={t('studentBar.refreshList')}
              title={t('studentBar.refreshList')}
              className="h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>

          <div className="max-h-[300px] overflow-y-auto p-1.5 space-y-1">
            {isLoading && (
              <div className="space-y-1.5 p-1">
                {[0, 1, 2].map((idx) => <div key={idx} className="h-11 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] animate-pulse" />)}
              </div>
            )}

            {!isLoading && error && (
              <div className="p-3 text-center space-y-2">
                <p className="text-[length:var(--text-xs)] text-[var(--status-danger)]">{error}</p>
                <button type="button" onClick={handleRefresh} className="px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] text-[length:var(--text-xs)] font-semibold">
                  {t('studentBar.retry')}
                </button>
              </div>
            )}

            {!isLoading && !error && actorScope === 'admin' && localQuery.trim().length < 2 && filteredList.length === 0 && (
              <p className="p-3 text-center text-[length:var(--text-xs)] text-[var(--text-muted)]">{t('studentBar.adminMinCharsHint')}</p>
            )}

            {!isLoading && !error && !(actorScope === 'admin' && localQuery.trim().length < 2 && filteredList.length === 0) && filteredList.length === 0 && (
              <p className="p-3 text-center text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {selectableStudents.length === 0 && actorScope !== 'admin' ? t('studentBar.noLinkedStudents') : t('studentBar.noResults')}
              </p>
            )}

            {!isLoading && !error && filteredList.map((item) => {
              const isSelected = selectedStudent?.studentUid === item.studentUid;
              const subtitle = buildStudentSubtitle(item);
              const badge = resolveLocalizedStudentBadge(item, t);
              return (
                <button
                  key={item.studentUid}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => handleSelect(item)}
                  className={`w-full flex items-center gap-2.5 p-2 rounded-[var(--radius-sm)] text-left transition-colors ${isSelected ? 'bg-[var(--accent-primary-soft)]' : 'hover:bg-[var(--bg-surface-hover)]'}`}
                >
                  <span className="h-7 w-7 shrink-0 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-bold text-[var(--text-primary)] flex items-center justify-center">
                    {getStudentInitials(item.displayName)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">{item.displayName}</span>
                    {subtitle && <span className="block truncate text-[11px] text-[var(--text-muted)]">{subtitle}</span>}
                  </span>
                  <span className={`shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${getBadgeToneClass(item, badge.tone)}`}>{badge.label}</span>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          {canClear && (
            <div className="p-1.5 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={handleClear}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-[var(--radius-sm)] text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('studentBar.backToGeneral')}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
