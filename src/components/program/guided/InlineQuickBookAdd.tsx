// FILE: src/components/program/guided/InlineQuickBookAdd.tsx
import React, { useEffect, useState } from 'react';
import { BookPlus, Loader2, Plus, Search } from 'lucide-react';
import {
  quickAddStudentBookForProgram,
  searchQuickAddCatalogBooks,
} from '@/lib/services/program-guided-resources.service';
import type { StudentActiveBookOption } from '@/lib/services/weekly-program.service';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';

export interface InlineQuickBookAddProps {
  studentId: string;
  actorUid: string;
  orgId: string | null;
  assignedByProviderId: string | null;
  subjectId?: string | null;
  subjectTitle?: string | null;
  onBookCreated: (book: StudentActiveBookOption) => void;
  onCancel: () => void;
}

const INPUT_CLS =
  'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none';

export const InlineQuickBookAdd: React.FC<InlineQuickBookAddProps> = ({
  studentId,
  actorUid,
  orgId,
  assignedByProviderId,
  subjectId,
  subjectTitle,
  onBookCreated,
  onCancel,
}) => {
  const [mode, setMode] = useState<'catalog' | 'custom'>('catalog');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogMatches, setCatalogMatches] = useState<ResourceCatalogDoc[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const [customTitle, setCustomTitle] = useState('');
  const [publisher, setPublisher] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== 'catalog') return;
    let cancelled = false;
    setIsSearching(true);
    searchQuickAddCatalogBooks(subjectId, catalogQuery)
      .then((list) => {
        if (!cancelled) setCatalogMatches(list);
      })
      .catch(() => {
        if (!cancelled) setCatalogMatches([]);
      })
      .finally(() => {
        if (!cancelled) setIsSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, subjectId, catalogQuery]);

  const handleAssignCatalog = async (catalogBook: ResourceCatalogDoc) => {
    if (isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const created = await quickAddStudentBookForProgram({
        studentId,
        actorUid,
        orgId,
        assignedByProviderId,
        catalogBook,
        subjectId,
        subjectTitle,
      });
      onBookCreated(created);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Kitap eklenemedi.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim() || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const created = await quickAddStudentBookForProgram({
        studentId,
        actorUid,
        orgId,
        assignedByProviderId,
        customTitle: customTitle.trim(),
        publisher: publisher.trim() || null,
        subjectId,
        subjectTitle,
      });
      onBookCreated(created);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Kitap eklenemedi.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]/65 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <BookPlus className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
          <span>Hızlı Kitap Ekle {subjectTitle ? `(${subjectTitle})` : ''}</span>
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          Vazgeç
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          onClick={() => setMode('catalog')}
          className={`h-7 rounded-[var(--radius-sm)] border text-[11px] font-medium transition-colors ${
            mode === 'catalog'
              ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
          }`}
        >
          Katalogdan Seç
        </button>
        <button
          type="button"
          onClick={() => setMode('custom')}
          className={`h-7 rounded-[var(--radius-sm)] border text-[11px] font-medium transition-colors ${
            mode === 'custom'
              ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
          }`}
        >
          Kendi Kitabını Yaz
        </button>
      </div>

      {mode === 'catalog' ? (
        <div className="flex flex-col gap-1.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={catalogQuery}
              onChange={(e) => setCatalogQuery(e.target.value)}
              placeholder="Kitap veya yayın adı ara..."
              className={`${INPUT_CLS} pl-8`}
            />
          </div>

          {isSearching ? (
            <div className="flex items-center justify-center gap-1.5 py-3 text-[11px] text-[var(--text-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Katalog aranıyor...</span>
            </div>
          ) : catalogMatches.length === 0 ? (
            <div className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-subtle)] px-2.5 py-2 text-[11px] text-[var(--text-muted)]">
              <span>Katalogda eşleşen kitap bulunamadı.</span>
              <button
                type="button"
                onClick={() => setMode('custom')}
                className="font-semibold text-[var(--accent-primary)] hover:underline shrink-0"
              >
                Kendin yaz →
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-1 max-h-36 overflow-y-auto pr-0.5">
              {catalogMatches.map((res) => (
                <button
                  key={res.id}
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleAssignCatalog(res)}
                  className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-left text-xs text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-50"
                >
                  <span className="truncate font-medium">{res.title}</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-primary)] shrink-0">
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Ekle</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={(e) => void handleCreateCustom(e)} className="flex flex-col gap-1.5">
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            <input
              type="text"
              required
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Kitap adı (ör. 345 TYT Matematik)"
              className={INPUT_CLS}
            />
            <input
              type="text"
              value={publisher}
              onChange={(e) => setPublisher(e.target.value)}
              placeholder="Yayınevi (opsiyonel)"
              className={INPUT_CLS}
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSaving || !customTitle.trim()}
              className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3 text-[11px] font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
              <span>Kitaplığa Ekle ve Seç</span>
            </button>
          </div>
        </form>
      )}

      {errorMsg && (
        <p role="alert" className="text-[11px] text-[var(--status-danger)]">
          {errorMsg}
        </p>
      )}
    </div>
  );
};
