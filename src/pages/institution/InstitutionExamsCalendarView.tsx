// FILE: src/pages/institution/InstitutionExamsCalendarView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  CalendarDays,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Megaphone,
  Plus,
  Upload,
} from 'lucide-react';
import {
  InstitutionContextGuard,
  useInstitutionContext,
} from '@/components/institution/InstitutionContextGuard';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  FormField,
  Modal,
  SkeletonLoader,
  Tabs,
  Textarea,
  type ColumnDef,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import {
  institutionExamImportService,
  type OrgMockExamDryRunReport,
} from '@/lib/services/institution-exam-import.service';
import { institutionService } from '@/lib/services/institution.service';
import { resolveUserLabel } from '@/lib/services/user-directory.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import type { ExamResultDoc } from '@/lib/types/domains/academic';
import type {
  AcademicCalendarDoc,
  AcademyEventDoc,
  AnnouncementDoc,
} from '@/lib/types/domains/engagement';
import type { OrgEnabledModules } from '@/lib/types/domains/identity';
import type { ISODateString } from '@/lib/types/primitives';

export interface InstitutionExamsCalendarViewProps {
  defaultTab?: 'mock_exams' | 'calendar_events' | 'announcements';
  requiredModule?: keyof OrgEnabledModules;
}

const InstitutionExamsCalendarInner: React.FC<
  InstitutionExamsCalendarViewProps
> = ({ defaultTab = 'mock_exams' }) => {
  const { t } = useI18nStore();
  const { firebaseUser } = useAuthStore();
  const { orgId } = useInstitutionContext();

  const [activeTab, setActiveTab] = useState<string>(defaultTab);
  const [mockExams, setMockExams] = useState<ExamResultDoc[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<AcademicCalendarDoc[]>(
    []
  );
  const [academyEvents, setAcademyEvents] = useState<AcademyEventDoc[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementDoc[]>([]);

  const [examTypeFilter, setExamTypeFilter] = useState<string>('all');
  const [examSearch, setExamSearch] = useState<string>('');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const studentNamesMap = useUserNamesMap(
    mockExams.map((e) => e.studentId),
    { orgId }
  );

  // 3 Adımlı CSV Dry-Run Toplu Deneme Yükleme Modalı
  const [isCsvModalOpen, setIsCsvModalOpen] = useState<boolean>(false);
  const [csvExamType, setCsvExamType] = useState<string>('tyt_genel');
  const [csvExamName, setCsvExamName] = useState<string>(
    'Kurumsal Türkiye Geneli TYT Deneme - 1'
  );
  const [csvText, setCsvText] = useState<string>('');
  const [dryRunReport, setDryRunReport] =
    useState<OrgMockExamDryRunReport | null>(null);
  const [isValidatingCsv, setIsValidatingCsv] = useState<boolean>(false);
  const [isCommittingCsv, setIsCommittingCsv] = useState<boolean>(false);

  // Akademik Takvim / Etkinlik Modalı
  const [isCalendarModalOpen, setIsCalendarModalOpen] =
    useState<boolean>(false);
  const [calTitle, setCalTitle] = useState<string>('');
  const [calCategory, setCalCategory] = useState<string>('mock_exam');
  const [calStartDate, setCalStartDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [calEndDate, setCalEndDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [calDesc, setCalDesc] = useState<string>('');
  const [isSavingCal, setIsSavingCal] = useState<boolean>(false);

  // Duyuru Modalı
  const [isAnnouncementModalOpen, setIsAnnouncementModalOpen] =
    useState<boolean>(false);
  const [annTitle, setAnnTitle] = useState<string>('');
  const [annContent, setAnnContent] = useState<string>('');
  const [annPriority, setAnnPriority] = useState<string>('normal');
  const [annPinned, setAnnPinned] = useState<boolean>(false);
  const [isSavingAnn, setIsSavingAnn] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [examsPage, calList, evtList, annPage] = await Promise.all([
        institutionService.listOrgMockExamsPaginated(orgId, {
          examType: examTypeFilter,
          examName: examSearch,
          limit: 100,
        }),
        institutionService.listOrgCalendarEvents(orgId),
        institutionService.listOrgAcademyEvents(orgId),
        institutionService.listOrgAnnouncementsPaginated(orgId, null, 50),
      ]);

      setMockExams(examsPage.items);
      setCalendarEvents(calList);
      setAcademyEvents(evtList);
      setAnnouncements(annPage.items);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Deneme, takvim ve duyuru verileri yüklenemedi.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [examSearch, examTypeFilter, orgId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleDownloadCsvTemplate = async () => {
    try {
      const templateContent =
        await institutionExamImportService.generateOrgMockExamCsvTemplate(
          csvExamType,
          csvExamName
        );
      setCsvText(templateContent);
      const blob = new Blob([templateContent], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute(
        'download',
        `kurumsal_deneme_sablon_${csvExamType}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.info(
        'Örnek CSV şablonu indirildi ve önizleme kutusuna yüklendi.'
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'CSV şablonu oluşturulamadı.'
      );
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setCsvText(content);
      setDryRunReport(null);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleRunDryRun = async () => {
    if (!csvText.trim() || isValidatingCsv) return;
    setIsValidatingCsv(true);
    try {
      const report =
        await institutionExamImportService.validateOrgMockExamCsvRows(
          orgId,
          csvText,
          csvExamType
        );
      setDryRunReport(report);
      if (report.validCount > 0) {
        toast.success(
          `Dry-Run tamamlandı: ${report.validCount} geçerli öğrenci satırı (Ortalama Net: ${report.averageNet}).`
        );
      } else {
        toast.warning(
          'Geçerli satır bulunamadı. Lütfen öğrenci e-posta/UID eşleşmelerini kontrol edin.'
        );
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'CSV doğrulaması sırasında hata oluştu.'
      );
    } finally {
      setIsValidatingCsv(false);
    }
  };

  const handleCommitCsvBatch = async () => {
    if (
      !firebaseUser?.uid ||
      !dryRunReport ||
      dryRunReport.validRows.length === 0 ||
      isCommittingCsv
    ) {
      return;
    }
    setIsCommittingCsv(true);
    try {
      const res = await institutionExamImportService.commitOrgMockExamBatch(
        orgId,
        dryRunReport.validRows,
        firebaseUser.uid
      );
      toast.success(
        `${res.committedCount} öğrenci deneme karnesi (${res.examName}) başarıyla kaydedildi.`
      );
      setIsCsvModalOpen(false);
      setDryRunReport(null);
      setCsvText('');
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Toplu deneme kaydı sırasında hata oluştu.'
      );
    } finally {
      setIsCommittingCsv(false);
    }
  };

  const handleSaveCalendarEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser?.uid || !calTitle.trim() || isSavingCal) return;
    setIsSavingCal(true);
    try {
      await institutionService.upsertOrgCalendarEvent(
        orgId,
        {
          title: calTitle.trim(),
          category: calCategory,
          startDate: calStartDate as ISODateString,
          endDate: (calEndDate || calStartDate) as ISODateString,
          description: calDesc.trim() || null,
          targetAudience: ['student', 'coach', 'parent'],
        },
        firebaseUser.uid
      );

      if (calCategory === 'seminar' || calCategory === 'parent_meeting') {
        await institutionService.upsertOrgAcademyEvent(
          orgId,
          {
            title: calTitle.trim(),
            description: calDesc.trim() || null,
            category: calCategory,
            targetAudience: ['student', 'parent'],
            isOnline: false,
            startsAtIso: `${calStartDate}T10:00:00.000Z`,
            endsAtIso: `${calEndDate || calStartDate}T12:00:00.000Z`,
          },
          firebaseUser.uid
        );
      }

      toast.success('Kurumsal takvim ve etkinlik kaydı eklendi.');
      setIsCalendarModalOpen(false);
      setCalTitle('');
      setCalDesc('');
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Takvim etkinliği kaydedilemedi.'
      );
    } finally {
      setIsSavingCal(false);
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !firebaseUser?.uid ||
      !annTitle.trim() ||
      !annContent.trim() ||
      isSavingAnn
    ) {
      return;
    }
    setIsSavingAnn(true);
    try {
      await institutionService.createOrgAnnouncement(
        orgId,
        {
          title: annTitle.trim(),
          content: annContent.trim(),
          priority: annPriority,
          isPinned: annPinned,
          targetAudience: ['student', 'coach', 'parent'],
        },
        firebaseUser.uid
      );
      toast.success('Kurum duyurusu yayınlandı.');
      setIsAnnouncementModalOpen(false);
      setAnnTitle('');
      setAnnContent('');
      setAnnPinned(false);
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Duyuru yayınlanamadı.'
      );
    } finally {
      setIsSavingAnn(false);
    }
  };

  const handleArchiveAnnouncement = async (announcementId: string) => {
    if (!firebaseUser?.uid) return;
    try {
      await institutionService.archiveOrgAnnouncement(
        orgId,
        announcementId,
        firebaseUser.uid
      );
      toast.success('Duyuru arşivlendi.');
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Duyuru arşivlenemedi.'
      );
    }
  };

  const examColumns: ColumnDef<ExamResultDoc>[] = [
    {
      key: 'examName',
      label: 'Deneme Sınavı & Tarih',
      render: (row) => (
        <div>
          <div className="font-semibold text-[var(--text-primary)]">
            {row.examName}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            Tarih: {row.examDate} • Öğrenci:{' '}
            {resolveUserLabel(row.studentId, studentNamesMap, 'Öğrenci')}
          </div>
        </div>
      ),
    },
    {
      key: 'examType',
      label: 'Sınav Türü',
      render: (row) => (
        <Badge tone="info">{String(row.examType).toUpperCase()}</Badge>
      ),
    },
    {
      key: 'totalNet',
      label: 'Toplam Net',
      render: (row) => (
        <span className="text-sm font-bold text-[var(--text-primary)]">
          {row.totalNet.toFixed(2)} Net
        </span>
      ),
    },
    {
      key: 'rank',
      label: 'Kurum Sıralaması / Yüzdelik',
      render: (row) => (
        <div className="text-xs text-[var(--text-muted)]">
          {row.rankPosition ? `#${row.rankPosition}` : '-'}
          {row.participantCount ? ` / ${row.participantCount}` : ''}
          {row.percentile !== null && row.percentile !== undefined
            ? ` (Yüzdelik: %${row.percentile})`
            : ''}
        </div>
      ),
    },
  ];

  if (isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonLoader variant="card" count={2} />
      </div>
    );
  }

  if (errorMsg) {
    return (
      <ErrorState
        error={errorMsg}
        title="Kurumsal Deneme ve Takvim Verileri Yüklenemedi"
        onRetry={() => void loadData()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {t('institution.exams.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            RFC-4180 CSV Dry-Run motoru ile toplu kurumsal deneme yükleme, sınav/etkinlik takvimi ve kurum içi duyuru merkezi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsCalendarModalOpen(true)}
            leftIcon={<CalendarDays className="h-4 w-4" />}
          >
            Takvim / Etkinlik Ekle
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsAnnouncementModalOpen(true)}
            leftIcon={<Megaphone className="h-4 w-4" />}
          >
            Yeni Duyuru
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsCsvModalOpen(true)}
            leftIcon={<FileSpreadsheet className="h-4 w-4" />}
          >
            {t('institution.exams.bulkCsvBtn')}
          </Button>
        </div>
      </div>

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'mock_exams',
            label: `Kurumsal Deneme Karneleri (${mockExams.length})`,
          },
          {
            key: 'calendar_events',
            label: `Akademik Takvim & Etkinlikler (${calendarEvents.length + academyEvents.length})`,
          },
          {
            key: 'announcements',
            label: `Kurum Duyuruları (${announcements.length})`,
          },
        ]}
      />

      {activeTab === 'mock_exams' && (
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                placeholder="Deneme adı ara..."
                value={examSearch}
                onChange={(e) => setExamSearch(e.target.value)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
              />
              <select
                aria-label="Sınav Türü Filtresi"
                value={examTypeFilter}
                onChange={(e) => setExamTypeFilter(e.target.value)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="all">Tüm Sınav Türleri</option>
                <option value="tyt_genel">TYT Genel</option>
                <option value="ayt_genel">AYT Genel</option>
                <option value="lgs">LGS</option>
                <option value="ydt">YDT</option>
              </select>
            </div>

            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsCsvModalOpen(true)}
              leftIcon={<Upload className="h-4 w-4" />}
            >
              CSV ile Toplu Sonuç Yükle
            </Button>
          </div>

          {mockExams.length === 0 ? (
            <EmptyState
              title="Kurumsal Deneme Kaydı Bulunamadı"
              description="3 adımlı CSV Dry-Run sihirbazını kullanarak yüzlerce öğrencinin TYT, AYT veya LGS deneme sonuçlarını tek seferde yükleyebilirsiniz."
              actionLabel="Toplu Deneme Yükle (CSV)"
              onAction={() => setIsCsvModalOpen(true)}
            />
          ) : (
            <DataTable
              columns={examColumns}
              data={mockExams}
              getRowKey={(row) => row.id}
            />
          )}
        </Card>
      )}

      {activeTab === 'calendar_events' && (
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Kurum Akademik Takvimi & Etkinlikler
            </h2>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsCalendarModalOpen(true)}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Takvim Etkinliği Ekle
            </Button>
          </div>

          {calendarEvents.length === 0 && academyEvents.length === 0 ? (
            <EmptyState
              title="Takvim Etkinliği Bulunmuyor"
              description="Kurumsal deneme tarihlerini, veli toplantılarını ve seminerleri akademik takvime ekleyebilirsiniz."
              actionLabel="İlk Etkinliği Ekle"
              onAction={() => setIsCalendarModalOpen(true)}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {calendarEvents.map((cal) => (
                <div
                  key={cal.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                >
                  <div className="flex items-start justify-between">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {cal.title}
                    </h3>
                    <Badge tone="info">{cal.category}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Tarih: {cal.startDate} — {cal.endDate}
                  </p>
                  {cal.description && (
                    <p className="mt-2 text-xs text-[var(--text-primary)]">
                      {cal.description}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {activeTab === 'announcements' && (
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Kurum İçi Duyurular
            </h2>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAnnouncementModalOpen(true)}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Duyuru Yayınla
            </Button>
          </div>

          {announcements.length === 0 ? (
            <EmptyState
              title="Yayınlanmış Kurum Duyurusu Yok"
              description="Öğrenci, veli ve eğitim koçlarına yönelik kurumsal duyuruları buradan yayınlayabilirsiniz."
              actionLabel="İlk Duyuruyu Yayınla"
              onAction={() => setIsAnnouncementModalOpen(true)}
            />
          ) : (
            <div className="space-y-3">
              {announcements.map((ann) => (
                <div
                  key={ann.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {ann.title}
                      </h3>
                      {ann.isPinned && (
                        <Badge tone="warning">Sabitlenmiş</Badge>
                      )}
                      <Badge
                        tone={
                          ann.status === 'published' ? 'success' : 'neutral'
                        }
                      >
                        {ann.status === 'published' ? 'Yayında' : 'Arşiv'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      {ann.content}
                    </p>
                  </div>

                  {ann.status === 'published' && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleArchiveAnnouncement(ann.id)}
                      leftIcon={<Archive className="h-3.5 w-3.5" />}
                    >
                      Arşivle
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* 3 Adımlı CSV Dry-Run Toplu Deneme Yükleme Modalı */}
      <Modal
        open={isCsvModalOpen}
        onClose={() => setIsCsvModalOpen(false)}
        title="Toplu Kurumsal Deneme Yükleme Sihirbazı (3 Adımlı CSV Dry-Run)"
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              1. Adım: Sınav Türü Seçin ve Dinamik CSV Şablonunu İndirin
            </div>
            <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <select
                value={csvExamType}
                onChange={(e) => {
                  setCsvExamType(e.target.value);
                  setDryRunReport(null);
                }}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <option value="tyt_genel">TYT Genel Deneme (1/4 Ceza)</option>
                <option value="ayt_genel">AYT Genel Deneme (1/4 Ceza)</option>
                <option value="lgs">LGS Kurumsal Deneme (1/3 Ceza)</option>
                <option value="ydt">YDT Yabancı Dil Denemesi</option>
              </select>

              <input
                type="text"
                value={csvExamName}
                onChange={(e) => setCsvExamName(e.target.value)}
                placeholder="Deneme Sınavı Adı"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleDownloadCsvTemplate()}
                leftIcon={<Download className="h-3.5 w-3.5" />}
              >
                Örnek CSV Şablonunu İndir & Doldur
              </Button>
              <label className="cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]">
                CSV Dosyası Seç (.csv)
                <input
                  type="file"
                  accept=".csv,.tsv,text/csv"
                  onChange={handleCsvFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <FormField
            label="2. Adım: CSV İçeriği (studentEmailOrUid, examName, examType, examDate, ...)"
            hint="Virgül veya sekme (TSV) ayracı desteklenir. Öğrencilerin bu kurumun aktif üyesi olduğu otomatik kontrol edilir."
          >
            <Textarea
              rows={5}
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value);
                setDryRunReport(null);
              }}
              placeholder="CSV içeriğini buraya yapıştırın veya yukarıdan şablon yükleyin..."
            />
          </FormField>

          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={isValidatingCsv}
              disabled={!csvText.trim() || isValidatingCsv}
              onClick={() => void handleRunDryRun()}
            >
              Dry-Run Doğrulamasını Çalıştır
            </Button>
          </div>

          {dryRunReport && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  3. Adım: Dry-Run Doğrulama Özeti
                </span>
                <div className="flex items-center gap-2">
                  <Badge tone="success">{dryRunReport.validCount} Geçerli</Badge>
                  {dryRunReport.errorCount > 0 && (
                    <Badge tone="danger">{dryRunReport.errorCount} Hatalı</Badge>
                  )}
                  <Badge tone="info">Ort. Net: {dryRunReport.averageNet}</Badge>
                </div>
              </div>

              <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto text-xs">
                {dryRunReport.rows.map((row) => (
                  <div
                    key={row.rowNumber}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5"
                  >
                    <div>
                      <span className="font-medium text-[var(--text-primary)]">
                        Satır #{row.rowNumber}:{' '}
                        {row.resolvedStudentName || row.studentIdentifier}
                      </span>
                      {row.errors.length > 0 && (
                        <div className="text-[11px] text-[var(--status-danger)]">
                          {row.errors.join(' • ')}
                        </div>
                      )}
                    </div>
                    <Badge tone={row.isValid ? 'success' : 'danger'}>
                      {row.isValid
                        ? `${row.totalNet.toFixed(2)} Net`
                        : 'Geçersiz'}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsCsvModalOpen(false)}
            >
              Kapat
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={isCommittingCsv}
              disabled={
                !dryRunReport ||
                dryRunReport.validCount === 0 ||
                isCommittingCsv
              }
              onClick={() => void handleCommitCsvBatch()}
              leftIcon={<CheckCircle2 className="h-4 w-4" />}
            >
              Geçerli Satırları Kaydet ({dryRunReport?.validCount ?? 0})
            </Button>
          </div>
        </div>
      </Modal>

      {/* Akademik Takvim Modalı */}
      <Modal
        open={isCalendarModalOpen}
        onClose={() => setIsCalendarModalOpen(false)}
        title="Kurumsal Akademik Takvim / Etkinlik Ekle"
      >
        <form onSubmit={handleSaveCalendarEvent} className="space-y-4">
          <FormField label="Etkinlik / Sınav Başlığı" required>
            <input
              type="text"
              required
              placeholder="Örn: Türkiye Geneli TYT Deneme Sınavı - 3"
              value={calTitle}
              onChange={(e) => setCalTitle(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            />
          </FormField>

          <FormField label="Kategori">
            <select
              value={calCategory}
              onChange={(e) => setCalCategory(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            >
              <option value="mock_exam">Kurumsal Deneme Sınavı</option>
              <option value="parent_meeting">Veli Toplantısı</option>
              <option value="seminar">Rehberlik / Motivasyon Semineri</option>
              <option value="holiday">Tatil / Ara Dönem</option>
            </select>
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Başlangıç Tarihi" required>
              <input
                type="date"
                required
                value={calStartDate}
                onChange={(e) => setCalStartDate(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
              />
            </FormField>
            <FormField label="Bitiş Tarihi" required>
              <input
                type="date"
                required
                value={calEndDate}
                onChange={(e) => setCalEndDate(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
              />
            </FormField>
          </div>

          <FormField label="Açıklama (Opsiyonel)">
            <Textarea
              rows={3}
              value={calDesc}
              onChange={(e) => setCalDesc(e.target.value)}
              placeholder="Sınav saatleri, katılacak sınıflar veya salon bilgisi..."
            />
          </FormField>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsCalendarModalOpen(false)}
            >
              İptal
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isSavingCal}
              disabled={!calTitle.trim() || isSavingCal}
            >
              Takvime Kaydet
            </Button>
          </div>
        </form>
      </Modal>

      {/* Duyuru Yayınlama Modalı */}
      <Modal
        open={isAnnouncementModalOpen}
        onClose={() => setIsAnnouncementModalOpen(false)}
        title="Yeni Kurum İçi Duyuru Yayınla"
      >
        <form onSubmit={handleCreateAnnouncement} className="space-y-4">
          <FormField label="Duyuru Başlığı" required>
            <input
              type="text"
              required
              placeholder="Örn: Hafta Sonu Deneme Sınavı Salon Listeleri"
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            />
          </FormField>

          <FormField label="Duyuru Metni" required>
            <Textarea
              rows={4}
              required
              value={annContent}
              onChange={(e) => setAnnContent(e.target.value)}
              placeholder="Duyuru detaylarını yazın..."
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Öncelik">
              <select
                value={annPriority}
                onChange={(e) => setAnnPriority(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="normal">Normal</option>
                <option value="high">Yüksek Öncelikli</option>
                <option value="urgent">Acil Duyuru</option>
              </select>
            </FormField>

            <FormField label="Sabitleme">
              <label className="mt-2 inline-flex items-center gap-2 text-xs text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={annPinned}
                  onChange={(e) => setAnnPinned(e.target.checked)}
                />
                Üst sırada sabitle (isPinned)
              </label>
            </FormField>
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsAnnouncementModalOpen(false)}
            >
              İptal
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isSavingAnn}
              disabled={
                !annTitle.trim() || !annContent.trim() || isSavingAnn
              }
            >
              Duyuruyu Yayınla
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const InstitutionExamsCalendarView: React.FC<
  InstitutionExamsCalendarViewProps
> = (props) => {
  return (
    <InstitutionContextGuard requiredModule={props.requiredModule}>
      <InstitutionExamsCalendarInner {...props} />
    </InstitutionContextGuard>
  );
};

export default InstitutionExamsCalendarView;
