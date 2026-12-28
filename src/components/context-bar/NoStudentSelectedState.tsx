// FILE: src/components/context-bar/NoStudentSelectedState.tsx
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, RefreshCw, Search, UserSearch } from 'lucide-react';
import { useActiveStudentStore } from '@/lib/stores/activeStudentStore';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { buildStudentSubtitle, filterSelectableStudents, type SelectableStudentItem } from '@/lib/utils/active-student-context';
import { getBadgeToneClass, getStudentInitials, resolveLocalizedStudentBadge } from './ActiveStudentBar';

export interface NoStudentSelectedStateProps {
  title?: string;
  description?: string;
  maxQuickItems?: number;
  onStudentSelected?: (student: SelectableStudentItem) => void;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
}

export function NoStudentSelectedState({
  title,
  description,
  maxQuickItems = 8,
  onStudentSelected,
  emptyActionLabel,
  onEmptyAction,
}: NoStudentSelectedStateProps) {
  const { t } = useI18nStore();
  const {
    actorScope, selectableStudents, isLoading, error,
    selectActiveStudent, loadSelectableStudents, searchAdminStudents,
  } = useActiveStudentStore();

  const [queryText, setQueryText] = useState('');

  useEffect(() => {
    if (actorScope !== 'admin') return;
    const timer = window.setTimeout(() => {
      if (queryText.trim().length >= 2) void searchAdminStudents(queryText);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [actorScope, queryText, searchAdminStudents]);

  const visibleStudents = useMemo(() => {
    const base = actorScope === 'admin'
      ? (queryText.trim().length >= 2 ? selectableStudents : [])
      : filterSelectableStudents(selectableStudents, queryText);
    return base.slice(0, Math.max(1, maxQuickItems));
  }, [actorScope, selectableStudents, queryText, maxQuickItems]);

  const resolvedTitle = title?.trim() || t('noStudentSelected.title');
  const resolvedDesc = description?.trim() || t(`noStudentSelected.description.${actorScope === 'none' ? 'coach' : actorScope}`);

  const handlePick = (student: SelectableStudentItem) => {
    selectActiveStudent(student);
    onStudentSelected?.(student);
  };

  const handleRetry = () => {
    if (actorScope === 'admin') {
      if (queryText.trim().length >= 2) void searchAdminStudents(queryText);
      return;
    }
    void loadSelectableStudents(true);
  };

  const showSearchInput = actorScope === 'admin' || selectableStudents.length > 0;

  return (
    <section
      aria-label={resolvedTitle}
      className="w-full max-w-[560px] mx-auto my-[clamp(1.5rem,4vw,3rem)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--shell-radius-lg,16px)] p-[clamp(1.25rem,3vw,2rem)] shadow-[var(--shadow-sm)] space-y-5"
    >
      <div className="flex flex-col items-center text-center gap-3">
        <span className="h-12 w-12 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center">
          <UserSearch className="h-6 w-6" aria-hidden="true" />
        </span>
        <div className="space-y-1.5">
          <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">{resolvedTitle}</h2>
          <p className="text-[length:var(--text-sm)] text-[var(--text-muted)] leading-relaxed">{resolvedDesc}</p>
        </div>
      </div>

      {showSearchInput && (
        <div className="relative flex items-center">
          <Search className="h-4 w-4 absolute left-3 text-[var(--text-muted)] pointer-events-none" aria-hidden="true" />
          <input
            type="search"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder={actorScope === 'admin' ? t('studentBar.adminSearchPlaceholder') : t('studentBar.searchPlaceholder')}
            className="w-full h-10 pl-9 pr-3 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[length:var(--text-sm)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-focus)]"
          />
        </div>
      )}

      {isLoading && (
        <div className="space-y-2">
          {[0, 1, 2].map((idx) => <div key={idx} className="h-14 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] animate-pulse" />)}
        </div>
      )}

      {!isLoading && error && (
        <div className="p-4 rounded-[var(--radius-md)] bg-[var(--status-danger-soft)] border border-[color-mix(in_srgb,var(--status-danger)_35%,transparent)] text-center space-y-2.5">
          <p className="text-[length:var(--text-xs)] text-[var(--status-danger)]">{error}</p>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] text-[var(--status-danger)] text-[length:var(--text-xs)] font-semibold border border-[color-mix(in_srgb,var(--status-danger)_35%,transparent)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('studentBar.retry')}</span>
          </button>
        </div>
      )}

      {!isLoading && !error && actorScope === 'admin' && queryText.trim().length < 2 && (
        <p className="text-center text-[length:var(--text-xs)] text-[var(--text-muted)]">{t('studentBar.adminMinCharsHint')}</p>
      )}

      {!isLoading && !error && visibleStudents.length > 0 && (
        <div className="space-y-2">
          <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
            {t('noStudentSelected.showingCount')} ({visibleStudents.length})
          </p>
          <div className="space-y-1.5">
            {visibleStudents.map((student) => {
              const subtitle = buildStudentSubtitle(student);
              const badge = resolveLocalizedStudentBadge(student, t);
              return (
                <button
                  key={student.studentUid}
                  type="button"
                  onClick={() => handlePick(student)}
                  className="w-full flex items-center gap-3 p-2.5 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-left transition-colors group"
                >
                  <span className="h-9 w-9 shrink-0 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] text-[length:var(--text-xs)] font-bold flex items-center justify-center">
                    {getStudentInitials(student.displayName)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">{student.displayName}</span>
                    {subtitle && <span className="block truncate text-[length:var(--text-xs)] text-[var(--text-muted)]">{subtitle}</span>}
                  </span>
                  <span className={`hidden sm:inline-flex shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${getBadgeToneClass(student, badge.tone)}`}>
                    {badge.label}
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--accent-primary)] transition-colors" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!isLoading && !error && actorScope !== 'admin' && selectableStudents.length === 0 && (
        <div className="text-center space-y-3 pt-1">
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {actorScope === 'parent' ? t('studentBar.parentPendingLink') : t('studentBar.noLinkedStudents')}
          </p>
          {emptyActionLabel && onEmptyAction && (
            <button
              type="button"
              onClick={onEmptyAction}
              className="inline-flex items-center justify-center px-4 py-2 rounded-[var(--radius-md)] bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-[length:var(--text-xs)] font-semibold hover:bg-[var(--accent-primary-hover)] transition-colors"
            >
              {emptyActionLabel}
            </button>
          )}
        </div>
      )}

      {!isLoading && !error && ((actorScope === 'admin' && queryText.trim().length >= 2) || (actorScope !== 'admin' && selectableStudents.length > 0)) && visibleStudents.length === 0 && (
        <p className="text-center text-[length:var(--text-xs)] text-[var(--text-muted)]">{t('studentBar.noResults')}</p>
      )}
    </section>
  );
}
