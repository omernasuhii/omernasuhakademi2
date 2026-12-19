// FILE: src/components/layout/DevNotesDrawer.tsx
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { StickyNote, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  Drawer,
  FormField,
  Input,
  toast,
  type BadgeTone,
} from '@/components/ui';
import {
  DEV_NOTE_PRIORITIES,
  DEV_NOTE_STATUSES,
  devNotesService,
  type DevNotePriority,
  type DevNoteStatus,
} from '@/lib/services/dev-notes.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AdminDevNoteDoc } from '@/lib/types/domains/system';

export interface DevNotesDrawerProps {
  open: boolean;
  onClose: () => void;
  currentPath: string;
  onOpenCountChange?: (openCount: number) => void;
}

const PRIORITY_BADGE_TONE: Record<DevNotePriority, BadgeTone> = {
  low: 'neutral',
  normal: 'info',
  high: 'danger',
};

const STATUS_BADGE_TONE: Record<DevNoteStatus, BadgeTone> = {
  open: 'warning',
  in_progress: 'accent',
  done: 'success',
};

export function DevNotesDrawer({
  open,
  onClose,
  currentPath,
  onOpenCountChange,
}: DevNotesDrawerProps) {
  const { firebaseUser, claims } = useAuthStore();
  const { t } = useI18nStore();

  const [notes, setNotes] = useState<AdminDevNoteDoc[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<unknown | null>(null);

  const [title, setTitle] = useState<string>('');
  const [noteBody, setNoteBody] = useState<string>('');
  const [priority, setPriority] = useState<DevNotePriority>('normal');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const isSuperAdmin = Boolean(claims.isSuperAdmin);

  const loadNotes = useCallback(async () => {
    if (!isSuperAdmin || !currentPath) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await devNotesService.listByRoute(currentPath, {
        pageSize: 50,
      });
      setNotes(result.items);
      const openCount = result.items.filter(
        (item) => item.status !== 'done'
      ).length;
      onOpenCountChange?.(openCount);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [currentPath, isSuperAdmin, onOpenCountChange]);

  useEffect(() => {
    if (isSuperAdmin) {
      void loadNotes();
    }
  }, [isSuperAdmin, currentPath, open, loadNotes]);

  if (!isSuperAdmin) {
    return null;
  }

  const handleCreateNote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!firebaseUser?.uid) {
      return;
    }
    if (!title.trim() || !noteBody.trim()) {
      toast.warning(t('devNotes.validationErrorToast'));
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await devNotesService.createNote({
        authorId: firebaseUser.uid,
        routePath: currentPath,
        title,
        noteBody,
        priority,
        status: 'open',
      });
      const updatedList = [created, ...notes];
      setNotes(updatedList);
      onOpenCountChange?.(
        updatedList.filter((item) => item.status !== 'done').length
      );
      setTitle('');
      setNoteBody('');
      setPriority('normal');
      toast.success(t('devNotes.noteCreatedToast'));
    } catch (err) {
      setError(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: DevNoteStatus) => {
    setUpdatingId(id);
    try {
      const updated = await devNotesService.updateNoteStatus(id, nextStatus);
      const nextList = notes.map((n) =>
        n.id === id ? (updated ?? { ...n, status: nextStatus }) : n
      );
      setNotes(nextList);
      onOpenCountChange?.(
        nextList.filter((item) => item.status !== 'done').length
      );
      toast.success(t('devNotes.noteUpdatedToast'));
    } catch (err) {
      setError(err);
    } finally {
      setUpdatingId(null);
    }
  };

  const handlePriorityChange = async (
    id: string,
    nextPriority: DevNotePriority
  ) => {
    setUpdatingId(id);
    try {
      const updated = await devNotesService.updateNote(id, {
        priority: nextPriority,
      });
      setNotes((prev) =>
        prev.map((n) =>
          n.id === id ? (updated ?? { ...n, priority: nextPriority }) : n
        )
      );
      toast.success(t('devNotes.noteUpdatedToast'));
    } catch (err) {
      setError(err);
    } finally {
      setUpdatingId(null);
    }
  };

  const getPriorityLabel = (p: string): string => {
    if (p === 'low') return t('devNotes.priorityLow');
    if (p === 'high') return t('devNotes.priorityHigh');
    return t('devNotes.priorityNormal');
  };

  const getStatusLabel = (s: string): string => {
    if (s === 'in_progress') return t('devNotes.statusInProgress');
    if (s === 'done') return t('devNotes.statusDone');
    return t('devNotes.statusOpen');
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      side="right"
      widthClassName="max-w-lg"
      title={t('devNotes.drawerTitle')}
      description={t('devNotes.drawerDescription', { routePath: currentPath })}
    >
      <div className="flex flex-col gap-[var(--space-5)]">
        <form
          onSubmit={(e) => void handleCreateNote(e)}
          className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] flex flex-col gap-[var(--space-3)]"
        >
          <Input
            label={t('devNotes.newNoteTitleLabel')}
            placeholder={t('devNotes.newNoteTitlePlaceholder')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />

          <FormField label={t('devNotes.newNoteBodyLabel')} required>
            <textarea
              rows={3}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder={t('devNotes.newNoteBodyPlaceholder')}
              required
              className="w-full rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] text-[length:var(--text-sm)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] focus:border-[var(--border-focus)] p-3 transition-colors"
            />
          </FormField>

          <div className="flex items-end justify-between gap-[var(--space-3)]">
            <FormField
              label={t('devNotes.priorityLabel')}
              className="flex-1"
            >
              <select
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as DevNotePriority)
                }
                className="w-full min-h-[40px] px-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] text-[length:var(--text-sm)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              >
                {DEV_NOTE_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {getPriorityLabel(p)}
                  </option>
                ))}
              </select>
            </FormField>

            <Button
              type="submit"
              variant="primary"
              size="md"
              isSubmitting={isSubmitting}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              {t('devNotes.addNoteCta')}
            </Button>
          </div>
        </form>

        <DataStateBoundary
          loading={loading}
          error={error}
          isEmpty={notes.length === 0}
          skeletonVariant="list"
          skeletonCount={3}
          emptyIcon={<StickyNote className="h-6 w-6" />}
          emptyTitle={t('devNotes.emptyNotesTitle')}
          emptyDescription={t('devNotes.emptyNotesDescription')}
          onRetry={() => void loadNotes()}
        >
          <div className="flex flex-col gap-[var(--space-3)]">
            {notes.map((note) => {
              const safePriority: DevNotePriority =
                note.priority === 'low' || note.priority === 'high'
                  ? note.priority
                  : 'normal';
              const safeStatus: DevNoteStatus =
                note.status === 'in_progress' || note.status === 'done'
                  ? note.status
                  : 'open';

              return (
                <article
                  key={note.id}
                  className="rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] flex flex-col gap-[var(--space-3)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                      {note.title}
                    </h4>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge
                        tone={PRIORITY_BADGE_TONE[safePriority]}
                        size="sm"
                      >
                        {getPriorityLabel(safePriority)}
                      </Badge>
                      <Badge
                        tone={STATUS_BADGE_TONE[safeStatus]}
                        size="sm"
                        dot
                      >
                        {getStatusLabel(safeStatus)}
                      </Badge>
                    </div>
                  </div>

                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                    {note.noteBody}
                  </p>

                  <div className="pt-2 border-t border-[var(--border-subtle)] grid grid-cols-2 gap-2">
                    <select
                      aria-label={t('devNotes.priorityLabel')}
                      disabled={updatingId === note.id}
                      value={safePriority}
                      onChange={(e) =>
                        void handlePriorityChange(
                          note.id,
                          e.target.value as DevNotePriority
                        )
                      }
                      className="min-h-[34px] px-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] text-[length:var(--text-xs)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
                    >
                      {DEV_NOTE_PRIORITIES.map((p) => (
                        <option key={p} value={p}>
                          {getPriorityLabel(p)}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label={t('devNotes.statusLabel')}
                      disabled={updatingId === note.id}
                      value={safeStatus}
                      onChange={(e) =>
                        void handleStatusChange(
                          note.id,
                          e.target.value as DevNoteStatus
                        )
                      }
                      className="min-h-[34px] px-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] text-[length:var(--text-xs)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
                    >
                      {DEV_NOTE_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {getStatusLabel(s)}
                        </option>
                      ))}
                    </select>
                  </div>
                </article>
              );
            })}
          </div>
        </DataStateBoundary>
      </div>
    </Drawer>
  );
}
