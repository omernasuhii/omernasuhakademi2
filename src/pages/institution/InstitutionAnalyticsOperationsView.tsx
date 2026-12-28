// FILE: src/pages/institution/InstitutionAnalyticsOperationsView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ClipboardCheck,
  SmilePlus,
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
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import { institutionService } from '@/lib/services/institution.service';
import { resolveUserLabel } from '@/lib/services/user-directory.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { toast } from '@/lib/stores/toast.store';
import type { PeriodicReportDoc } from '@/lib/types/domains/academic';
import type { AiKnowledgeIndexDoc } from '@/lib/types/domains/ai-crm-media';
import type { AppointmentDoc } from '@/lib/types/domains/engagement';
import type { OrgEnabledModules } from '@/lib/types/domains/identity';
import type { OrganizationFeedbackDoc } from '@/lib/types/domains/institution-publisher';
import type { RiskAlertDoc } from '@/lib/types/domains/system';
import { formatCollectionLabel } from '@/lib/utils/display-labels';

export type InstitutionAnalyticsMode =
  | 'guidance_sessions'
  | 'risk_pool'
  | 'ai_predictions'
  | 'satisfaction';

export interface InstitutionAnalyticsOperationsViewProps {
  mode: InstitutionAnalyticsMode;
  requiredModule?: keyof OrgEnabledModules;
}

const InstitutionAnalyticsOperationsInner: React.FC<
  InstitutionAnalyticsOperationsViewProps
> = ({ mode }) => {
  const { firebaseUser } = useAuthStore();
  const { orgId } = useInstitutionContext();

  const [appointments, setAppointments] = useState<AppointmentDoc[]>([]);
  const [reports, setReports] = useState<PeriodicReportDoc[]>([]);
  const [riskAlerts, setRiskAlerts] = useState<RiskAlertDoc[]>([]);
  const [aiIndexDocs, setAiIndexDocs] = useState<AiKnowledgeIndexDoc[]>([]);
  const [feedbacks, setFeedbacks] = useState<OrganizationFeedbackDoc[]>([]);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const participantNamesMap = useUserNamesMap(
    appointments.flatMap((a) => [a.studentId, a.providerId]),
    { orgId }
  );

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      if (mode === 'guidance_sessions') {
        const bundle =
          await institutionService.listOrgGuidanceSessionsBundle(orgId);
        setAppointments(bundle.appointments);
        setReports(bundle.periodicReports);
      } else if (mode === 'risk_pool') {
        const alerts = await institutionService.listOrgRiskAlerts(orgId, 'all');
        setRiskAlerts(alerts);
      } else if (mode === 'ai_predictions') {
        const [aiBundle, alerts] = await Promise.all([
          institutionService.getOrgLicenseAndAiPredictionsBundle(orgId),
          institutionService.listOrgRiskAlerts(orgId, 'all'),
        ]);
        setAiIndexDocs(aiBundle.aiIndexDocs);
        setRiskAlerts(alerts);
      } else if (mode === 'satisfaction') {
        const fbList = await institutionService.listOrgFeedbacks(orgId);
        setFeedbacks(fbList);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Kurumsal analiz verileri yüklenemedi.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [mode, orgId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleResolveAlert = async (alertId: string) => {
    if (!firebaseUser?.uid) return;
    try {
      await institutionService.resolveOrgRiskAlert(
        orgId,
        alertId,
        'Kurum rehberlik ve koçluk koordinatörlüğü tarafından müdahale planlandı.',
        firebaseUser.uid
      );
      toast.success('Risk uyarısı çözümlendi olarak işaretlendi.');
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Risk uyarısı güncellenemedi.'
      );
    }
  };

  const handleResolveFeedback = async (feedbackId: string) => {
    if (!firebaseUser?.uid) return;
    try {
      await institutionService.updateOrgFeedbackStatus(
        orgId,
        feedbackId,
        'resolved',
        firebaseUser.uid
      );
      toast.success('Veli/öğrenci geri bildirimi incelendi.');
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Geri bildirim güncellenemedi.'
      );
    }
  };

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
        title="Veriler Yüklenemedi"
        onRetry={() => void loadData()}
      />
    );
  }

  if (mode === 'guidance_sessions') {
    const completedSessions = appointments.filter(
      (a) => a.status === 'completed'
    ).length;
    const parentSharedReports = reports.filter(
      (r) => r.sentToParentAt !== null
    ).length;

    return (
      <div className="space-y-6">
        <div className="flex items-center gap-2.5">
          <ClipboardCheck className="h-6 w-6 text-[var(--accent-primary)]" />
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              Rehberlik & Birebir Seans Takibi
            </h1>
            <p className="text-sm text-[var(--text-muted)]">
              Kurum koçlarının gerçekleştirdiği birebir rehberlik seansları ve velilere iletilen periyodik PDF değerlendirme raporları.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="text-xs text-[var(--text-muted)]">
              Toplam Kurumsal Seans
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--text-primary)]">
              {appointments.length}
            </div>
          </Card>
          <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="text-xs text-[var(--text-muted)]">
              Tamamlanan Seanslar
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--status-success)]">
              {completedSessions}
            </div>
          </Card>
          <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="text-xs text-[var(--text-muted)]">
              Veliye İletilen PDF Rapor
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--accent-primary)]">
              {parentSharedReports} / {reports.length}
            </div>
          </Card>
        </div>

        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h2 className="mb-4 text-base font-semibold text-[var(--text-primary)]">
            Son Rehberlik Seansları & Rapor Kayıtları
          </h2>
          {appointments.length === 0 && reports.length === 0 ? (
            <EmptyState
              title="Henüz Kurumsal Seans veya Rapor Kaydı Yok"
              description="Kurum koçları öğrencilerle seans yaptığında ve haftalık/aylık PDF rapor paylaştığında burada listelenir."
            />
          ) : (
            <div className="space-y-2.5">
              {appointments.slice(0, 15).map((app) => (
                <div
                  key={app.id}
                  className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      Tarih: {app.appointmentDate} ({app.startTime} -{' '}
                      {app.endTime})
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Öğrenci:{' '}
                      {resolveUserLabel(
                        app.studentId,
                        participantNamesMap,
                        'Öğrenci'
                      )}{' '}
                      • Koç:{' '}
                      {resolveUserLabel(
                        app.providerId,
                        participantNamesMap,
                        'Koç'
                      )}
                    </div>
                  </div>
                  <Badge
                    tone={app.status === 'completed' ? 'success' : 'info'}
                  >
                    {app.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    );
  }

  if (mode === 'risk_pool') {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-2.5">
          <AlertTriangle className="h-6 w-6 text-[var(--status-warning)]" />
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              Erken Uyarı & Kurumsal Risk Havuzu
            </h1>
            <p className="text-sm text-[var(--text-muted)]">
              Devamsızlık, deneme net düşüşü ve haftalık program aksatma sinyallerinden üretilen öğrenci erken uyarı merkezi.
            </p>
          </div>
        </div>

        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          {riskAlerts.length === 0 ? (
            <EmptyState
              title="Risk Havuzunda Kayıt Bulunmuyor"
              description="Kurum öğrencilerinde tespit edilmiş açık veya geçmiş erken uyarı kaydı bulunmamaktadır."
            />
          ) : (
            <div className="space-y-3">
              {riskAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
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
                      <Badge
                        tone={
                          alert.status === 'resolved' ? 'success' : 'info'
                        }
                      >
                        {alert.status === 'resolved'
                          ? 'Çözümlendi'
                          : 'Açık Uyarı'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      Kategori: {alert.category}
                      {alert.aiRecommendation
                        ? ` • AI Önerisi: ${alert.aiRecommendation}`
                        : ''}
                    </p>
                    {alert.resolutionNote && (
                      <p className="mt-1 text-xs text-[var(--status-success)]">
                        Müdahale Notu: {alert.resolutionNote}
                      </p>
                    )}
                  </div>

                  {alert.status !== 'resolved' && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => void handleResolveAlert(alert.id)}
                      leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                    >
                      Müdahale Edildi İşaretle
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    );
  }

  if (mode === 'ai_predictions') {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-2.5">
          <BrainCircuit className="h-6 w-6 text-[var(--accent-primary)]" />
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              AI Başarı Tahminleri & RAG Akademik Projeksiyonu
            </h1>
            <p className="text-sm text-[var(--text-muted)]">
              Kurum sınırları içinde ön filtreli akademik özetler ve yapay zekâ destekli hedef kazanma projeksiyonları.
            </p>
          </div>
        </div>

        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          {aiIndexDocs.length === 0 && riskAlerts.length === 0 ? (
            <EmptyState
              title="Henüz Kurumsal RAG / AI Projeksiyon Özeti Yok"
              description="Kurum öğrencilerinin deneme analizleri ve periyodik raporları RAG indeksine işlendikçe kurumsal başarı tahminleri burada listelenir."
            />
          ) : (
            <div className="space-y-3">
              {aiIndexDocs.map((docItem) => (
                <div
                  key={docItem.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {formatCollectionLabel(docItem.sourceCollection)}
                    </span>
                    <Badge tone="info">
                      {formatCollectionLabel(docItem.sourceCollection)}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                    {docItem.structuredSummary}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    );
  }

  const ratedFeedbacks = feedbacks.filter(
    (f) => typeof f.rating === 'number' && f.rating > 0
  );
  const avgRating =
    ratedFeedbacks.length > 0
      ? (
          ratedFeedbacks.reduce((acc, f) => acc + (f.rating ?? 0), 0) /
          ratedFeedbacks.length
        ).toFixed(1)
      : '5.0';

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2.5">
        <SmilePlus className="h-6 w-6 text-[var(--status-success)]" />
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            Veli & Öğrenci Memnuniyeti (NPS & Geri Bildirimler)
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Kurum öğrenci ve velilerinden gelen memnuniyet değerlendirmeleri, ortalama puan ({avgRating} / 5.0) ve çözüm durumu.
          </p>
        </div>
      </div>

      <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        {feedbacks.length === 0 ? (
          <EmptyState
            title="Henüz Kurumsal Geri Bildirim Kaydı Yok"
            description="Veli ve öğrencilerin kurum veya koçlar hakkındaki memnuniyet geri bildirimleri burada görüntülenir."
          />
        ) : (
          <div className="space-y-3">
            {feedbacks.map((fb) => (
              <div
                key={fb.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <Badge tone="info">{fb.submitterRole}</Badge>
                    {fb.rating && (
                      <Badge tone="success">★ {fb.rating} / 5</Badge>
                    )}
                    <Badge
                      tone={fb.status === 'resolved' ? 'success' : 'warning'}
                    >
                      {fb.status}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-sm text-[var(--text-primary)]">
                    {fb.comment || 'Yorum metni girilmemiş.'}
                  </p>
                </div>

                {fb.status !== 'resolved' && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleResolveFeedback(fb.id)}
                  >
                    İncelendi İşaretle
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};

export const InstitutionAnalyticsOperationsView: React.FC<
  InstitutionAnalyticsOperationsViewProps
> = (props) => {
  return (
    <InstitutionContextGuard requiredModule={props.requiredModule}>
      <InstitutionAnalyticsOperationsInner {...props} />
    </InstitutionContextGuard>
  );
};

export default InstitutionAnalyticsOperationsView;
