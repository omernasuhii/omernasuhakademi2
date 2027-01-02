// FILE: src/components/program/guided/InlineQuickBookAdd.tsx
import React, { useEffect, useState } from 'react';
import {
  BookPlus,
  Camera,
  CheckCircle2,
  Loader2,
  Plus,
  ScanBarcode,
  Search,
} from 'lucide-react';
import { BarcodeScannerModal } from '@/components/academic/BarcodeScannerModal';
import {
  lookupBookByBarcode,
  submitCommunityBarcodeBook,
} from '@/lib/services/book-barcode-consensus.service';
import {
  quickAddStudentBookForProgram,
  searchQuickAddCatalogBooks,
} from '@/lib/services/program-guided-resources.service';
import type { StudentActiveBookOption } from '@/lib/services/weekly-program.service';
import type { ResourceType } from '@/lib/types/constants';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import {
  BOOK_RESOURCE_TYPE_LABELS,
  isValidBookBarcode,
  normalizeBookBarcode,
  SELECTABLE_BOOK_RESOURCE_TYPES,
} from '@/lib/utils/book-question-consensus';

export interface InlineQuickBookAddProps {
  studentId: string;
  actorUid: string;
  orgId: string | null;
  assignedByProviderId: string | null;
  levelId?: string | null;
  subjectId?: string | null;
  subjectTitle?: string | null;
  defaultResourceType?: ResourceType;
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
  levelId = null,
  subjectId,
  subjectTitle,
  defaultResourceType = 'question_bank',
  onBookCreated,
  onCancel,
}) => {
  const [mode, setMode] = useState<'barcode' | 'catalog'>('barcode');
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);

  // Barkod akışı durumları
  const [isbnInput, setIsbnInput] = useState('');
  const [isLookingUpIsbn, setIsLookingUpIsbn] = useState(false);
  const [hasLookedUpIsbn, setHasLookedUpIsbn] = useState(false);
  const [matchedBarcodeBook, setMatchedBarcodeBook] = useState<ResourceCatalogDoc | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newPublisher, setNewPublisher] = useState('');
  const [newResourceType, setNewResourceType] = useState<ResourceType>(defaultResourceType);

  // Katalog arama durumları
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogMatches, setCatalogMatches] = useState<ResourceCatalogDoc[]>([]);
  const [isSearchingCatalog, setIsSearchingCatalog] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setNewResourceType(defaultResourceType);
  }, [defaultResourceType]);

  useEffect(() => {
    if (mode !== 'catalog') return;
    let cancelled = false;
    setIsSearchingCatalog(true);
    searchQuickAddCatalogBooks(subjectId, catalogQuery)
      .then((list) => {
        if (!cancelled) setCatalogMatches(list);
      })
      .catch(() => {
        if (!cancelled) setCatalogMatches([]);
      })
      .finally(() => {
        if (!cancelled) setIsSearchingCatalog(false);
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

  const handleBarcodeLookup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = normalizeBookBarcode(isbnInput);
    setIsbnInput(clean);
    setErrorMsg(null);
    setMatchedBarcodeBook(null);
    if (!isValidBookBarcode(clean)) {
      setHasLookedUpIsbn(false);
      setErrorMsg('Lütfen 10 veya 13 haneli geçerli bir kitap barkodu (ISBN) girin.');
      return;
    }
    setIsLookingUpIsbn(true);
    try {
      const res = await lookupBookByBarcode(clean);
      setMatchedBarcodeBook(res.resource);
      setHasLookedUpIsbn(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Barkod sorgulanamadı.');
    } finally {
      setIsLookingUpIsbn(false);
    }
  };

  const handleSubmitNewBarcodeBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || !newTitle.trim()) return;
    const cleanIsbn = normalizeBookBarcode(isbnInput);
    if (!isValidBookBarcode(cleanIsbn)) {
      setErrorMsg('Geçerli bir 10 veya 13 haneli barkod zorunludur.');
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const createdCatalog = await submitCommunityBarcodeBook({
        actorUid,
        isbn: cleanIsbn,
        title: newTitle.trim(),
        publisher: newPublisher.trim() || null,
        resourceType: newResourceType,
        levelId,
        subjectId,
        subjectTitle,
      });
      const assigned = await quickAddStudentBookForProgram({
        studentId,
        actorUid,
        orgId,
        assignedByProviderId,
        catalogBook: createdCatalog.resource,
        subjectId,
        subjectTitle,
        publisher: newPublisher.trim() || null,
      });
      onBookCreated(assigned);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Barkodlu kitap kaydedilemedi.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]/65 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <BookPlus className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
          <span>Barkodla Kitap Ekle {subjectTitle ? `(${subjectTitle})` : ''}</span>
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
        >
          Vazgeç
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          onClick={() => setMode('barcode')}
          className={`inline-flex h-7 items-center justify-center gap-1 rounded-[var(--radius-sm)] border text-[11px] font-medium transition-colors whitespace-nowrap ${
            mode === 'barcode'
              ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
          }`}
        >
          <ScanBarcode className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Barkod Tara / Gir</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('catalog')}
          className={`inline-flex h-7 items-center justify-center gap-1 rounded-[var(--radius-sm)] border text-[11px] font-medium transition-colors whitespace-nowrap ${
            mode === 'catalog'
              ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
          }`}
        >
          <Search className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Katalogdan Seç</span>
        </button>
      </div>

      {mode === 'barcode' ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              inputMode="numeric"
              value={isbnInput}
              onChange={(e) => {
                setIsbnInput(e.target.value);
                setHasLookedUpIsbn(false);
                setMatchedBarcodeBook(null);
                setErrorMsg(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleBarcodeLookup();
                }
              }}
              placeholder="10 veya 13 haneli barkod (ör. 978...)"
              className={`${INPUT_CLS} font-mono tabular-nums`}
            />
            <button
              type="button"
              disabled={isLookingUpIsbn || isSaving}
              onClick={() => void handleBarcodeLookup()}
              className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--accent-primary)] bg-[var(--accent-primary)] px-2.5 text-[11px] font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isLookingUpIsbn ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Search className="h-3 w-3" />
              )}
              <span>Sorgula</span>
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setIsCameraModalOpen(true)}
              title="Kamerayla barkod tara"
              className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] whitespace-nowrap shrink-0"
            >
              <Camera className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
              <span className="hidden sm:inline">Kamera</span>
            </button>
          </div>

          {matchedBarcodeBook && (
            <div className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--status-success)]/40 bg-[var(--status-success-soft)]/20 px-2.5 py-2">
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-xs font-semibold text-[var(--text-primary)] truncate">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--status-success)]" />
                  <span className="truncate">{matchedBarcodeBook.title}</span>
                </p>
                <p className="text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
                  ISBN {matchedBarcodeBook.isbn ?? isbnInput} ·{' '}
                  {BOOK_RESOURCE_TYPE_LABELS[matchedBarcodeBook.resourceType] ?? 'Kitap'}
                </p>
              </div>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleAssignCatalog(matchedBarcodeBook)}
                className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2.5 text-[11px] font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isSaving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                <span>Ekle ve Seç</span>
              </button>
            </div>
          )}

          {hasLookedUpIsbn && !matchedBarcodeBook && (
            <form
              onSubmit={(e) => void handleSubmitNewBarcodeBook(e)}
              className="flex flex-col gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2"
            >
              <p className="text-[11px] text-[var(--text-secondary)]">
                Barkod ortak katalogda yok. Bilgileri girerek hemen ekleyin; yönetici onayıyla
                ortak havuzda doğrulanır.
              </p>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Kitap adı (ör. 345 TYT Matematik)"
                  className={INPUT_CLS}
                />
                <select
                  value={newResourceType}
                  onChange={(e) => setNewResourceType(e.target.value as ResourceType)}
                  className={INPUT_CLS}
                  aria-label="Kaynak türü"
                >
                  {SELECTABLE_BOOK_RESOURCE_TYPES.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newPublisher}
                  onChange={(e) => setNewPublisher(e.target.value)}
                  placeholder="Yayınevi (opsiyonel)"
                  className={INPUT_CLS}
                />
                <button
                  type="submit"
                  disabled={isSaving || !newTitle.trim()}
                  className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3 text-[11px] font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isSaving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                  <span>Kaydet ve Seç</span>
                </button>
              </div>
            </form>
          )}
        </div>
      ) : (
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
              placeholder="Onaylı katalogda kitap, yayın veya ISBN ara..."
              className={`${INPUT_CLS} pl-8`}
            />
          </div>

          {isSearchingCatalog ? (
            <div className="flex items-center justify-center gap-1.5 py-3 text-[11px] text-[var(--text-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Katalog aranıyor...</span>
            </div>
          ) : catalogMatches.length === 0 ? (
            <div className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-subtle)] px-2.5 py-2 text-[11px] text-[var(--text-muted)]">
              <span>Katalogda eşleşen kitap bulunamadı.</span>
              <button
                type="button"
                onClick={() => setMode('barcode')}
                className="font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap shrink-0"
              >
                Barkodla ekle →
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
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{res.title}</span>
                    {res.isbn ? (
                      <span className="ml-1.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                        · {res.isbn}
                      </span>
                    ) : null}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-primary)] whitespace-nowrap shrink-0">
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Ekle</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <p role="alert" className="text-[11px] text-[var(--status-danger)]">
          {errorMsg}
        </p>
      )}

      <BarcodeScannerModal
        isOpen={isCameraModalOpen}
        isSubmitting={isSaving}
        actorUid={actorUid}
        defaultLevelId={levelId}
        defaultSubjectId={subjectId}
        defaultSubjectTitle={subjectTitle}
        defaultResourceType={defaultResourceType}
        onClose={() => setIsCameraModalOpen(false)}
        onSelectCatalogBook={async (resource) => {
          await handleAssignCatalog(resource);
        }}
        onCreatedCommunityBook={async (resource) => {
          await handleAssignCatalog(resource);
        }}
      />
    </div>
  );
};
