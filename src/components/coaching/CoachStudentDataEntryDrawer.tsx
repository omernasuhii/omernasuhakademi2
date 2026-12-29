// FILE: src/components/coaching/CoachStudentDataEntryDrawer.tsx
import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  BookOpen,
  ClipboardCheck,
  Loader2,
  Plus,
  ScanBarcode,
  Trash2,
  X,
} from 'lucide-react';
import { BarcodeScannerModal } from '@/components/academic/BarcodeScannerModal';
import { Button, toast } from '@/components/ui';
import { errorService } from '@/lib/services/error.service';
import { examsService } from '@/lib/services/exams.service';
import {
  assignCatalogBookToStudent,
  assignCustomBookToStudent,
  listActiveCatalogResources,
} from '@/lib/services/student-books.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import type { ISODateString } from '@/lib/types/primitives';
import {
  computeExamTotals,
  type SubjectScoreInputRow,
} from '@/lib/utils/exam-analytics';
import { formatIstanbulDateIso } from '@/lib/utils/firestore-safe';

export interface CoachStudentDataEntryDrawerProps {
  isOpen: boolean;
  studentId: string;
  studentName: string;
  orgId: string | null;
  coachId: string;
  onClose: () => void;
  onDataChanged?: () => Promise<void> | void;
}

type DrawerTab = 'exam' | 'book';

interface ExamRowState {
  key: string;
  subjectId: string;
  subjectName: string;
  correct: number;
  wrong: number;
  blank: number;
}

const EXAM_TYPE_OPTIONS = ['TYT', 'AYT_SAY', 'AYT_EA', 'AYT_SOZ', 'LGS'] as const;

const DEFAULT_ROWS_BY_TYPE: Record<string, ReadonlyArray<{ subjectId: string; subjectName: string }>> = {
  TYT: [
    { subjectId: 'tyt_turkce', subjectName: 'Türkçe' },
    { subjectId: 'tyt_matematik', subjectName: 'Matematik' },
    { subjectId: 'tyt_sosyal', subjectName: 'Sosyal Bilimler' },
    { subjectId: 'tyt_fen', subjectName: 'Fen Bilimleri' },
  ],
  AYT_SAY: [
    { subjectId: 'ayt_matematik', subjectName: 'Matematik' },
    { subjectId: 'ayt_fizik', subjectName: 'Fizik' },
    { subjectId: 'ayt_kimya', subjectName: 'Kimya' },
    { subjectId: 'ayt_biyoloji', subjectName: 'Biyoloji' },
  ],
  AYT_EA: [
    { subjectId: 'ayt_matematik', subjectName: 'Matematik' },
    { subjectId: 'ayt_edebiyat', subjectName: 'Edebiyat' },
    { subjectId: 'ayt_tarih1', subjectName: 'Tarih-1' },
    { subjectId: 'ayt_cografya1', subjectName: 'Coğrafya-1' },
  ],
  AYT_SOZ: [
    { subjectId: 'ayt_edebiyat', subjectName: 'Edebiyat' },
    { subjectId: 'ayt_tarih1', subjectName: 'Tarih-1' },
    { subjectId: 'ayt_cografya1', subjectName: 'Coğrafya-1' },
    { subjectId: 'ayt_felsefe', subjectName: 'Felsefe Grubu' },
  ],
  LGS: [
    { subjectId: 'lgs_turkce', subjectName: 'Türkçe' },
    { subjectId: 'lgs_matematik', subjectName: 'Matematik' },
    { subjectId: 'lgs_fen', subjectName: 'Fen Bilimleri' },
    { subjectId: 'lgs_inkilap', subjectName: 'İnkılap Tarihi' },
  ],
};

function buildInitialRows(examType: string): ExamRowState[] {
  const preset = DEFAULT_ROWS_BY_TYPE[examType] ?? DEFAULT_ROWS_BY_TYPE.TYT;
  return preset.map((item, idx) => ({
    key: `${examType}_${idx}`,
    subjectId: item.subjectId,
    subjectName: item.subjectName,
    correct: 0,
    wrong: 0,
    blank: 0,
  }));
}

export const CoachStudentDataEntryDrawer: React.FC<CoachStudentDataEntryDrawerProps> = ({
  isOpen,
  studentId,
  studentName,
  orgId,
  coachId,
  onClose,
  onDataChanged,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();
  const [activeTab, setActiveTab] = useState<DrawerTab>('exam');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Deneme state
  const [examName, setExamName] = useState('');
  const [examType, setExamType] = useState<string>('TYT');
  const [examDate, setExamDate] = useState<string>(() => formatIstanbulDateIso(Date.now()));
  const [rows, setRows] = useState<ExamRowState[]>(() => buildInitialRows('TYT'));

  // Kitap state
  const [catalogBooks, setCatalogBooks] = useState<ResourceCatalogDoc[]>([]);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [customBookTitle, setCustomBookTitle] = useState('');
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setExamName('');
    setExamType('TYT');
    setExamDate(formatIstanbulDateIso(Date.now()));
    setRows(buildInitialRows('TYT'));
    setCustomBookTitle('');
    setCatalogQuery('');

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting && !isScannerOpen) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isSubmitting, isScannerOpen, onClose]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'book' || catalogBooks.length > 0) return;
    let cancelled = false;
    setIsLoadingCatalog(true);
    listActiveCatalogResources({ limit: 60 })
      .then((list) => {
        if (!cancelled) setCatalogBooks(list);
      })
      .catch((err) => {
        errorService.capture(err, {
          source: 'client',
          collection: 'resources_catalog',
          operation: 'CoachStudentDataEntryDrawer.loadCatalog',
        });
      })
      .finally(() => {
        if (!cancelled) setIsLoadingCatalog(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, catalogBooks.length]);

  const handleExamTypeChange = (nextType: string) => {
    setExamType(nextType);
    setRows(buildInitialRows(nextType));
  };

  const updateRowField = (
    rowKey: string,
    field: 'correct' | 'wrong' | 'blank' | 'subjectName',
    value: string
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.key !== rowKey) return row;
        if (field === 'subjectName') return { ...row, subjectName: value };
        const parsed = Math.max(0, Math.min(200, Math.trunc(Number(value) || 0)));
        return { ...row, [field]: parsed };
      })
    );
  };

  const addCustomSubjectRow = () => {
    const idx = rows.length + 1;
    setRows((prev) => [
      ...prev,
      {
        key: `custom_${Date.now()}_${idx}`,
        subjectId: `ders_${idx}`,
        subjectName: '',
        correct: 0,
        wrong: 0,
        blank: 0,
      },
    ]);
  };

  const removeSubjectRow = (rowKey: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== rowKey) : prev));
  };

  const liveTotals = useMemo(() => {
    const inputRows: SubjectScoreInputRow[] = rows
      .filter((r) => r.subjectName.trim().length > 0 && (r.correct > 0 || r.wrong > 0 || r.blank > 0))
      .map((r) => ({
        subjectId: r.subjectId,
        correct: r.correct,
        wrong: r.wrong,
        empty: r.blank,
      }));
    return computeExamTotals(examType, inputRows, null);
  }, [examType, rows]);

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !examName.trim()) return;
    const inputRows: SubjectScoreInputRow[] = rows
      .filter((r) => r.subjectName.trim().length > 0 && (r.correct > 0 || r.wrong > 0 || r.blank > 0))
      .map((r) => ({
        subjectId: r.subjectId,
        correct: r.correct,
        wrong: r.wrong,
        empty: r.blank,
      }));
    if (inputRows.length === 0) {
      toast.error(t('coachDataEntry.examNoRowsError'));
      return;
    }

    setIsSubmitting(true);
    try {
      await examsService.createExamResult({
        studentId,
        orgId,
        examName: examName.trim(),
        examType,
        examDate: examDate as ISODateString,
        rows: inputRows,
        actorId: coachId,
      });
      toast.success(t('coachDataEntry.examSavedSuccess'));
      setExamName('');
      setRows(buildInitialRows(examType));
      await onDataChanged?.();
    } catch (err) {
      errorService.capture(err, {
        source: 'client',
        collection: 'exam_results',
        operation: 'CoachStudentDataEntryDrawer.saveExam',
      });
      toast.error(err instanceof Error ? err.message : t('coachDataEntry.saveFailed'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAssignCatalog = useCallback(
    async (resource: ResourceCatalogDoc) => {
      if (isSubmitting) return;
      setIsSubmitting(true);
      try {
        await assignCatalogBookToStudent({
          studentId,
          assignedByProviderId: coachId,
          orgId,
          resource,
          actorId: coachId,
        });
        toast.success(t('coachDataEntry.bookAssignedSuccess', { title: resource.title }));
        await onDataChanged?.();
      } catch (err) {
        errorService.capture(err, {
          source: 'client',
          collection: 'student_books',
          operation: 'CoachStudentDataEntryDrawer.assignCatalog',
        });
        toast.error(err instanceof Error ? err.message : t('coachDataEntry.saveFailed'));
      } finally {
        setIsSubmitting(false);
      }
    },
    [coachId, isSubmitting, onDataChanged, orgId, studentId, t]
  );

  const handleAssignCustomBook = async (titleToSave: string) => {
    const clean = titleToSave.trim();
    if (isSubmitting || !clean) return;
    setIsSubmitting(true);
    try {
      await assignCustomBookToStudent({
        studentId,
        assignedByProviderId: coachId,
        orgId,
        customTitle: clean,
        actorId: coachId,
      });
      toast.success(t('coachDataEntry.bookAssignedSuccess', { title: clean }));
      setCustomBookTitle('');
      await onDataChanged?.();
    } catch (err) {
      errorService.capture(err, {
        source: 'client',
        collection: 'student_books',
        operation: 'CoachStudentDataEntryDrawer.assignCustom',
      });
      toast.error(err instanceof Error ? err.message : t('coachDataEntry.saveFailed'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredCatalog = useMemo(() => {
    const q = catalogQuery.trim().toLocaleLowerCase('tr-TR');
    if (!q) return catalogBooks.slice(0, 15);
    return catalogBooks
      .filter(
        (b) =>
          b.title.toLocaleLowerCase('tr-TR').includes(q) ||
          (b.isbn && b.isbn.toLowerCase().includes(q))
      )
      .slice(0, 15);
  }, [catalogBooks, catalogQuery]);

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-[var(--z-modal)] flex justify-end bg-[var(--bg-overlay)] backdrop-blur-[2px]">
        <aside
          role="dialog"
          aria-modal="true"
          aria-labelledby={headingId}
          className="flex h-full w-full max-w-xl flex-col border-l border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)]"
        >
          <header className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
            <div className="min-w-0">
              <h2 id={headingId} className="truncate text-base font-bold text-[var(--text-primary)]">
                {t('coachDataEntry.title')}
              </h2>
              <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                {t('coachDataEntry.subtitle', { student: studentName })}
              </p>
            </div>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              aria-label={t('coachDataEntry.closeAria')}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </header>

          {/* Sekmeler */}
          <div className="flex border-b border-[var(--border-subtle)] px-5 pt-2 gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('exam')}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'exam'
                  ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {t('coachDataEntry.tabExam')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('book')}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'book'
                  ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              {t('coachDataEntry.tabBook')}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4">
            {activeTab === 'exam' ? (
              <form onSubmit={(e) => void handleSaveExam(e)} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                      {t('coachDataEntry.examNameLabel')}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={examName}
                      onChange={(e) => setExamName(e.target.value)}
                      placeholder={t('coachDataEntry.examNamePlaceholder')}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                      {t('coachDataEntry.examTypeLabel')}
                    </label>
                    <select
                      value={examType}
                      onChange={(e) => handleExamTypeChange(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                    >
                      {EXAM_TYPE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                      {t('coachDataEntry.examDateLabel')}
                    </label>
                    <input
                      type="date"
                      required
                      value={examDate}
                      onChange={(e) => setExamDate(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--border-focus)] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Ders Satırları */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {t('coachDataEntry.subjectScoresTitle')}
                    </span>
                    <button
                      type="button"
                      onClick={addCustomSubjectRow}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('coachDataEntry.addSubjectRow')}
                    </button>
                  </div>

                  <div className="space-y-2">
                    {rows.map((row) => (
                      <div
                        key={row.key}
                        className="grid grid-cols-[minmax(0,1fr)_56px_56px_56px_28px] items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-2"
                      >
                        <input
                          type="text"
                          value={row.subjectName}
                          onChange={(e) => updateRowField(row.key, 'subjectName', e.target.value)}
                          placeholder={t('coachDataEntry.subjectPlaceholder')}
                          className="min-w-0 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                        />
                        <input
                          type="number"
                          min={0}
                          max={200}
                          aria-label="Doğru"
                          value={row.correct}
                          onChange={(e) => updateRowField(row.key, 'correct', e.target.value)}
                          className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-center text-xs text-[var(--status-success)] tabular-nums"
                        />
                        <input
                          type="number"
                          min={0}
                          max={200}
                          aria-label="Yanlış"
                          value={row.wrong}
                          onChange={(e) => updateRowField(row.key, 'wrong', e.target.value)}
                          className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-center text-xs text-[var(--status-danger)] tabular-nums"
                        />
                        <input
                          type="number"
                          min={0}
                          max={200}
                          aria-label="Boş"
                          value={row.blank}
                          onChange={(e) => updateRowField(row.key, 'blank', e.target.value)}
                          className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-center text-xs text-[var(--text-muted)] tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => removeSubjectRow(row.key)}
                          disabled={rows.length <= 1}
                          aria-label={t('coachDataEntry.removeRowAria')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--status-danger)] disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between rounded-[var(--radius-md)] border border-[var(--accent-primary)]/30 bg-[var(--accent-primary-soft)] px-3 py-2 text-xs">
                    <span className="font-medium text-[var(--text-primary)]">
                      {t('coachDataEntry.computedTotalNet')}
                    </span>
                    <span className="font-bold text-[var(--accent-primary)] tabular-nums">
                      {liveTotals.totalNet.toFixed(2)} Net
                    </span>
                  </div>
                </div>

                <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting}>
                  {isSubmitting && <Loader2 className="h-4 w-4 animate-spin mr-1.5" aria-hidden="true" />}
                  {t('coachDataEntry.saveExamBtn')}
                </Button>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {t('coachDataEntry.isbnQuickTitle')}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {t('coachDataEntry.isbnQuickSubtitle')}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={isSubmitting}
                    onClick={() => setIsScannerOpen(true)}
                  >
                    <ScanBarcode className="h-4 w-4 mr-1.5" aria-hidden="true" />
                    {t('coachDataEntry.scanIsbnBtn')}
                  </Button>
                </div>

                {/* Özel Kitap Ekleme */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAssignCustomBook(customBookTitle);
                  }}
                  className="space-y-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] p-3"
                >
                  <label className="block text-xs font-semibold text-[var(--text-primary)]">
                    {t('coachDataEntry.customBookLabel')}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={140}
                      value={customBookTitle}
                      onChange={(e) => setCustomBookTitle(e.target.value)}
                      placeholder={t('coachDataEntry.customBookPlaceholder')}
                      className="flex-1 min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                    />
                    <Button
                      type="submit"
                      variant="secondary"
                      size="sm"
                      disabled={isSubmitting || !customBookTitle.trim()}
                    >
                      {t('coachDataEntry.assignBtn')}
                    </Button>
                  </div>
                </form>

                {/* Katalogtan Hızlı Atama */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[var(--text-primary)]">
                    {t('coachDataEntry.catalogSearchLabel')}
                  </label>
                  <input
                    type="search"
                    value={catalogQuery}
                    onChange={(e) => setCatalogQuery(e.target.value)}
                    placeholder={t('coachDataEntry.catalogSearchPlaceholder')}
                    className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                  />

                  {isLoadingCatalog ? (
                    <div className="space-y-2 py-2">
                      <div className="ui-skeleton-shimmer h-10 rounded-[var(--radius-md)]" />
                      <div className="ui-skeleton-shimmer h-10 rounded-[var(--radius-md)]" />
                    </div>
                  ) : filteredCatalog.length === 0 ? (
                    <p className="py-4 text-center text-xs text-[var(--text-muted)]">
                      {t('coachDataEntry.catalogEmpty')}
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                      {filteredCatalog.map((res) => (
                        <div
                          key={res.id}
                          className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                              {res.title}
                            </p>
                            {res.isbn && (
                              <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                ISBN: {res.isbn}
                              </p>
                            )}
                          </div>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={isSubmitting}
                            onClick={() => void handleAssignCatalog(res)}
                          >
                            {t('coachDataEntry.assignBtn')}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      <BarcodeScannerModal
        isOpen={isScannerOpen}
        isSubmitting={isSubmitting}
        onClose={() => setIsScannerOpen(false)}
        onSelectCatalogBook={handleAssignCatalog}
        onFallbackCustomBook={async (isbn, title) => {
          await handleAssignCustomBook(`${title} (ISBN: ${isbn})`);
        }}
      />
    </>
  );
};

export default CoachStudentDataEntryDrawer;
