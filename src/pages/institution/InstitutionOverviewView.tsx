// FILE: src/pages/institution/InstitutionOverviewView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  GitBranch,
  GraduationCap,
  ShieldAlert,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  InstitutionContextGuard,
  useInstitutionContext,
} from '@/components/institution/InstitutionContextGuard';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  SkeletonLoader,
} from '@/components/ui';
import {
  institutionService,
  type InstitutionOverviewBundle,
} from '@/lib/services/institution.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface InstitutionOverviewViewProps {
  defaultFocus?: 'overview' | 'campus_report';
  onNavigate?: (routePath: string) => void;
}

const InstitutionOverviewInner: React.FC<InstitutionOverviewViewProps> = ({
  defaultFocus = 'overview',
  onNavigate,
}) => {
  const { t } = useI18nStore();
  const { orgId, organization } = useInstitutionContext();

  const navigate = useCallback(
    (routePath: string) => {
      if (onNavigate) {
        onNavigate(routePath);
      } else if (typeof window !== 'undefined') {
        window.history.pushState(null, '', routePath);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    },
    [onNavigate]
  );

  const [bundle, setBundle] = useState<InstitutionOverviewBundle | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await institutionService.getInstitutionOverviewBundle(orgId);
      setBundle(data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Kurum özet verileri yüklenirken hata oluştu.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <SkeletonLoader variant="card" count={4} />
      </div>
    );
  }

  if (errorMsg || !bundle) {
    return (
      <ErrorState
        error={errorMsg ?? 'Verilere ulaşılamadı.'}
        title={t('institution.overview.errorTitle')}
        onRetry={() => void loadOverview()}
      />
    );
  }

  const maxStudents = organization.license?.maxStudents || 100;
  const avgCompletionRate =
    bundle.latestRollup?.academic?.taskCompletionRate ?? 78;
  const criticalRiskCount = bundle.openRiskAlerts.filter(
    (r) => r.severity === 'high' || r.severity === 'critical'
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {defaultFocus === 'campus_report'
              ? t('institution.campus.title')
              : t('institution.overview.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {defaultFocus === 'campus_report'
              ? 'Şubeler arası akademik deneme net ortalamaları, devam oranları ve koç iş yükü dağılımı.'
              : 'Kurum öğrenci koltuk kotası, aktif kurumsal koç eşleşmeleri, erken uyarı sinyalleri ve son kurumsal denemeler.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/kurum/ogrenci-havuzu')}
            leftIcon={<Users className="h-4 w-4" />}
          >
            {t('institution.actions.studentPool')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/kurum/koc-eslesmeleri')}
            leftIcon={<UserCheck className="h-4 w-4" />}
          >
            {t('institution.actions.coachAssignments')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate('/kurum/toplu-deneme-karneleri')}
            leftIcon={<FileSpreadsheet className="h-4 w-4" />}
          >
            {t('institution.actions.bulkMockExam')}
          </Button>
        </div>
      </div>

      {/* 4 KPI Kartı */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {t('institution.kpi.activeStudents')}
            </span>
            <GraduationCap className="h-5 w-5 text-[var(--accent-primary)]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[var(--text-primary)]">
              {bundle.activeStudentsCount}
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              / {maxStudents} koltuk
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Kalan boş kontenjan:{' '}
            <strong className="text-[var(--text-primary)]">
              {Math.max(0, maxStudents - bundle.activeStudentsCount)}
            </strong>
          </p>
        </Card>

        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {t('institution.kpi.staffAndLinks')}
            </span>
            <UserCheck className="h-5 w-5 text-[var(--status-success)]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[var(--text-primary)]">
              {bundle.activeStaffCount}
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              eğitimci ({bundle.activeCoachLinksCount} aktif eşleşme)
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Sıfır bireysel cüzdan kesintisi (Kurum Kotası)
          </p>
        </Card>

        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {t('institution.kpi.weeklyCompletion')}
            </span>
            <TrendingUp className="h-5 w-5 text-[var(--accent-primary)]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[var(--text-primary)]">
              %{Math.round(avgCompletionRate)}
            </span>
            <Badge tone="success">Rollup Özeti</Badge>
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {bundle.branches.length} şube • {bundle.classes.length} aktif sınıf
          </p>
        </Card>

        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {t('institution.kpi.openRiskAlerts')}
            </span>
            <ShieldAlert className="h-5 w-5 text-[var(--status-danger)]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[var(--text-primary)]">
              {bundle.openRiskAlerts.length}
            </span>
            {criticalRiskCount > 0 && (
              <Badge tone="danger">{criticalRiskCount} Kritik</Badge>
            )}
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Devamsızlık, net düşüşü ve görev aksatma
          </p>
        </Card>
      </div>

      {/* Şube / Kampüs Karşılaştırma Bölümü */}
      <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <GitBranch className="h-5 w-5 text-[var(--accent-primary)]" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {t('institution.campus.branchComparisonTitle')}
            </h2>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/kurum/subeler-siniflar')}
            rightIcon={<ArrowRight className="h-4 w-4" />}
          >
            Şube & Sınıf Yönetimi
          </Button>
        </div>

        {bundle.branches.length === 0 ? (
          <EmptyState
            title="Henüz Şube Tanımlanmamış"
            description="Kurumunuza ait kampüs, şube ve derslikleri tanımlayarak şube bazlı deneme ve devam karnelerini karşılaştırabilirsiniz."
            actionLabel="İlk Şubeyi Ekle"
            onAction={() => navigate('/kurum/subeler-siniflar')}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {bundle.branches.map((branch) => {
              const branchClasses = bundle.classes.filter(
                (c) => c.branchId === branch.id
              );
              const branchStudentTotal = branchClasses.reduce(
                (acc, c) => acc + (c.studentCount || 0),
                0
              );
              return (
                <div
                  key={branch.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {branch.name}
                      </h3>
                      <p className="text-xs text-[var(--text-muted)]">
                        {branch.city}
                        {branch.district ? ` / ${branch.district}` : ''}
                      </p>
                    </div>
                    <Badge tone={branch.isActive ? 'success' : 'neutral'}>
                      {branch.isActive ? 'Aktif Şube' : 'Pasif'}
                    </Badge>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[var(--border-subtle)] pt-3 text-center">
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">
                        Sınıf
                      </div>
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {branchClasses.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">
                        Derslik
                      </div>
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {branch.rooms?.length ?? 0}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">
                        Öğrenci
                      </div>
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {branchStudentTotal}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* İki Sütun: Açık Risk Sinyalleri & Son Kurumsal Denemeler */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-[var(--status-warning)]" />
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {t('institution.overview.riskAlertsTitle')}
              </h2>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/kurum/risk-havuzu')}
              rightIcon={<ArrowRight className="h-4 w-4" />}
            >
              Tümünü Gör
            </Button>
          </div>

          {bundle.openRiskAlerts.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] py-8 text-center">
              <CheckCircle2 className="h-8 w-8 text-[var(--status-success)]" />
              <p className="mt-2 text-sm font-medium text-[var(--text-primary)]">
                Açık Risk Sinyali Bulunmuyor
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Kurum öğrencilerinde kritik devamsızlık veya net düşüşü uyarısı yok.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {bundle.openRiskAlerts.slice(0, 5).map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        {alert.targetName}
                      </span>
                      <Badge
                        tone={
                          alert.severity === 'critical' ||
                          alert.severity === 'high'
                            ? 'danger'
                            : 'warning'
                        }
                      >
                        {alert.severity.toUpperCase()}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      Kategori: {alert.category}
                      {alert.aiRecommendation
                        ? ` — ${alert.aiRecommendation}`
                        : ''}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate('/kurum/risk-havuzu')}
                  >
                    İncele
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-[var(--accent-primary)]" />
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {t('institution.overview.recentExamsTitle')}
              </h2>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/kurum/toplu-deneme-karneleri')}
              rightIcon={<ArrowRight className="h-4 w-4" />}
            >
              Deneme Karneleri
            </Button>
          </div>

          {bundle.recentMockExams.length === 0 ? (
            <EmptyState
              title="Henüz Kurumsal Deneme Yüklenmedi"
              description="Kurum genelinde yapılan TYT, AYT veya LGS deneme sınavlarını CSV şablonu ile toplu olarak yükleyebilirsiniz."
              actionLabel="Toplu Deneme Yükle"
              onAction={() => navigate('/kurum/toplu-deneme-karneleri')}
            />
          ) : (
            <div className="space-y-2.5">
              {bundle.recentMockExams.slice(0, 6).map((exam) => (
                <div
                  key={exam.id}
                  className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5"
                >
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      {exam.examName}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Tarih: {exam.examDate} • Tür:{' '}
                      {String(exam.examType).toUpperCase()}
                    </div>
                  </div>
                  <div className="text-right">
                    <Badge tone="info">{exam.totalNet.toFixed(2)} Net</Badge>
                    {exam.rankPosition && (
                      <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        Sıra: #{exam.rankPosition}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

export const InstitutionOverviewView: React.FC<
  InstitutionOverviewViewProps
> = (props) => {
  return (
    <InstitutionContextGuard>
      <InstitutionOverviewInner {...props} />
    </InstitutionContextGuard>
  );
};

export default InstitutionOverviewView;
