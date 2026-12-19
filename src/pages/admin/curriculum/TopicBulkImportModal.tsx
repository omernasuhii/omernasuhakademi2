// FILE: src/pages/admin/curriculum/TopicBulkImportModal.tsx
import { useMemo, useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Upload,
} from 'lucide-react';
import {
  Badge,
  Button,
  type ColumnDef,
  ConfirmModal,
  DataTable,
  FormField,
  Input,
  Modal,
  Tabs,
  type TabItem,
  Textarea,
  toast,
} from '@/components/ui';
import {
  AppError,
  curriculumImportService,
  curriculumService,
  generateTopicsCsvTemplate,
  type ImportSourceType,
  mapRawMatrixToTopicImportRows,
  parseCsvText,
  type TopicImportValidationReport,
  type ValidatedTopicImportRow,
  validateTopicImportRows,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';

export interface TopicBulkImportModalProps {
  open: boolean;
  onClose: () => void;
  levels: readonly CurriculumLevelDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  onImported: () => Promise<void>;
}

export function TopicBulkImportModal({
  open,
  onClose,
  levels,
  subjects,
  onImported,
}: TopicBulkImportModalProps) {
  const { t } = useI18nStore();
  const [sourceTab, setSourceTab] = useState<ImportSourceType>('csv');
  const [sheetsUrl, setSheetsUrl] = useState('');
  const [sheetsRange, setSheetsRange] = useState('Konular!A1:M500');
  const [csvText, setCsvText] = useState('');
  const [isLoadingSource, setIsLoadingSource] = useState(false);
  const [report, setReport] = useState<TopicImportValidationReport | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);

  const sourceTabs = useMemo<TabItem<ImportSourceType>[]>(
    () => [
      {
        key: 'csv',
        label: t('adminCurriculum.bulkSourceCsvTab'),
        icon: <FileText className="h-4 w-4" aria-hidden="true" />,
      },
      {
        key: 'google_sheets',
        label: t('adminCurriculum.bulkSourceSheetsTab'),
        icon: <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />,
      },
    ],
    [t]
  );

  const handleClose = () => {
    if (isLoadingSource || isCommitting) return;
    setReport(null);
    setConfirmOpen(false);
    onClose();
  };

  const handleDownloadTemplate = () => {
    const content = generateTopicsCsvTemplate();
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'mufredat_konular_sablon.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const runValidation = async (rawRowsPromise: Promise<ReturnType<typeof mapRawMatrixToTopicImportRows>>) => {
    setIsLoadingSource(true);
    try {
      const [rawRows, existingTopicIds] = await Promise.all([
        rawRowsPromise,
        curriculumService.listExistingTopicIds(500),
      ]);
      const validation = validateTopicImportRows(
        rawRows,
        levels,
        subjects,
        existingTopicIds
      );
      setReport(validation);
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsLoadingSource(false);
    }
  };

  const handleValidateCsv = () => {
    const matrix = parseCsvText(csvText);
    const rawRows = mapRawMatrixToTopicImportRows(matrix);
    void runValidation(Promise.resolve(rawRows));
  };

  const handleFetchGoogleSheets = () => {
    void runValidation(
      curriculumImportService.fetchGoogleSheetsTopicRows(sheetsUrl, sheetsRange)
    );
  };

  const handleCommitBatch = async () => {
    if (!report || report.validRows.length === 0 || isCommitting) return;
    setIsCommitting(true);
    try {
      const result = await curriculumImportService.commitTopicImportBatch(
        report.validRows,
        sourceTab
      );
      toast.success(
        t('adminCurriculum.bulkCommitSuccessToast', {
          total: result.importedCount,
          created: result.createdCount,
          updated: result.updatedCount,
        })
      );
      setConfirmOpen(false);
      setReport(null);
      onClose();
      await onImported();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsCommitting(false);
    }
  };

  const previewColumns: ColumnDef<ValidatedTopicImportRow>[] = [
    {
      key: 'rowNumber',
      label: t('adminCurriculum.bulkColRow'),
      widthClassName: 'w-16',
      render: (row) => (
        <span className="tabular-nums font-medium text-[var(--text-secondary)]">
          #{row.rowNumber}
        </span>
      ),
    },
    {
      key: 'action',
      label: t('adminCurriculum.bulkColAction'),
      widthClassName: 'w-28',
      render: (row) => {
        if (row.action === 'create') {
          return (
            <Badge tone="success" size="sm">
              {t('adminCurriculum.bulkActionCreate')}
            </Badge>
          );
        }
        if (row.action === 'update') {
          return (
            <Badge tone="info" size="sm">
              {t('adminCurriculum.bulkActionUpdate')}
            </Badge>
          );
        }
        return (
          <Badge tone="danger" size="sm">
            {t('adminCurriculum.bulkActionInvalid')}
          </Badge>
        );
      },
    },
    {
      key: 'name',
      label: t('adminCurriculum.bulkColTopic'),
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-[var(--text-primary)]">
            {row.name || '—'}
          </div>
          <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {row.levelId} / {row.subjectId} ({row.resolvedTopicId || '—'})
          </div>
        </div>
      ),
    },
    {
      key: 'errors',
      label: t('adminCurriculum.bulkColValidation'),
      render: (row) =>
        row.errors.length === 0 ? (
          <span className="inline-flex items-center gap-1 text-[length:var(--text-xs)] text-[var(--status-success)] font-medium">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t('adminCurriculum.bulkValidBadge')}
          </span>
        ) : (
          <ul className="space-y-0.5 text-[length:var(--text-xs)] text-[var(--status-danger)]">
            {row.errors.map((errMsg) => (
              <li key={errMsg}>{errMsg}</li>
            ))}
          </ul>
        ),
    },
  ];

  const validCount = report ? report.createCount + report.updateCount : 0;

  return (
    <>
      <Modal
        open={open}
        onClose={handleClose}
        title={t('adminCurriculum.bulkModalTitle')}
        description={t('adminCurriculum.bulkModalDesc')}
        size="xl"
        footer={
          report ? (
            <>
              <Button
                variant="outline"
                disabled={isCommitting}
                onClick={() => setReport(null)}
              >
                {t('adminCurriculum.bulkResetStepCta')}
              </Button>
              <Button
                variant="primary"
                disabled={validCount === 0 || isCommitting}
                onClick={() => setConfirmOpen(true)}
              >
                {t('adminCurriculum.bulkCommitCta', { count: validCount })}
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              disabled={isLoadingSource}
              onClick={handleClose}
            >
              {t('common.cancel')}
            </Button>
          )
        }
      >
        {!report ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Tabs
                items={sourceTabs}
                activeKey={sourceTab}
                onChange={setSourceTab}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
                onClick={handleDownloadTemplate}
              >
                {t('adminCurriculum.bulkDownloadTemplateCta')}
              </Button>
            </div>

            {sourceTab === 'csv' ? (
              <div className="space-y-4">
                <FormField label={t('adminCurriculum.bulkCsvFileLabel')}>
                  <input
                    type="file"
                    accept=".csv,.tsv,text/csv"
                    onChange={handleFileUpload}
                    className="block w-full text-[length:var(--text-sm)] text-[var(--text-secondary)] file:mr-3 file:py-2 file:px-3 file:rounded-[var(--radius-md)] file:border file:border-[var(--border-subtle)] file:bg-[var(--bg-surface-muted)] file:text-[var(--text-primary)] file:cursor-pointer"
                  />
                </FormField>

                <Textarea
                  label={t('adminCurriculum.bulkCsvPasteLabel')}
                  placeholder={t('adminCurriculum.bulkCsvPastePlaceholder')}
                  rows={8}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                />

                <div className="flex justify-end">
                  <Button
                    variant="primary"
                    disabled={!csvText.trim()}
                    isSubmitting={isLoadingSource}
                    leftIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
                    onClick={handleValidateCsv}
                  >
                    {t('adminCurriculum.bulkRunDryRunCta')}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <Input
                  label={t('adminCurriculum.bulkSheetsUrlLabel')}
                  placeholder={t('adminCurriculum.bulkSheetsUrlPlaceholder')}
                  value={sheetsUrl}
                  onChange={(e) => setSheetsUrl(e.target.value)}
                />
                <Input
                  label={t('adminCurriculum.bulkSheetsRangeLabel')}
                  placeholder={t('adminCurriculum.bulkSheetsRangePlaceholder')}
                  value={sheetsRange}
                  onChange={(e) => setSheetsRange(e.target.value)}
                />
                <div className="flex justify-end">
                  <Button
                    variant="primary"
                    disabled={!sheetsUrl.trim() || !sheetsRange.trim()}
                    isSubmitting={isLoadingSource}
                    leftIcon={
                      <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                    }
                    onClick={handleFetchGoogleSheets}
                  >
                    {t('adminCurriculum.bulkFetchSheetsCta')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)]">
                <div className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                  {t('adminCurriculum.bulkTotalRows')}
                </div>
                <div className="text-[length:var(--text-lg)] font-bold tabular-nums text-[var(--text-primary)]">
                  {report.totalCount}
                </div>
              </div>
              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--status-success-soft)] border border-[var(--border-subtle)]">
                <div className="text-[length:var(--text-xs)] text-[var(--status-success)]">
                  {t('adminCurriculum.bulkCreateRows')}
                </div>
                <div className="text-[length:var(--text-lg)] font-bold tabular-nums text-[var(--status-success)]">
                  {report.createCount}
                </div>
              </div>
              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--status-info-soft)] border border-[var(--border-subtle)]">
                <div className="text-[length:var(--text-xs)] text-[var(--status-info)]">
                  {t('adminCurriculum.bulkUpdateRows')}
                </div>
                <div className="text-[length:var(--text-lg)] font-bold tabular-nums text-[var(--status-info)]">
                  {report.updateCount}
                </div>
              </div>
              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--status-danger-soft)] border border-[var(--border-subtle)]">
                <div className="text-[length:var(--text-xs)] text-[var(--status-danger)]">
                  {t('adminCurriculum.bulkErrorRows')}
                </div>
                <div className="text-[length:var(--text-lg)] font-bold tabular-nums text-[var(--status-danger)]">
                  {report.errorCount}
                </div>
              </div>
            </div>

            <DataTable
              columns={previewColumns}
              data={report.rows}
              getRowKey={(row) => `${row.rowNumber}_${row.resolvedTopicId}`}
            />
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={confirmOpen}
        onClose={() => {
          if (!isCommitting) setConfirmOpen(false);
        }}
        onConfirm={handleCommitBatch}
        tone="primary"
        isSubmitting={isCommitting}
        title={t('adminCurriculum.bulkConfirmTitle')}
        description={t('adminCurriculum.bulkConfirmDesc', {
          createCount: report?.createCount ?? 0,
          updateCount: report?.updateCount ?? 0,
        })}
      />
    </>
  );
}
