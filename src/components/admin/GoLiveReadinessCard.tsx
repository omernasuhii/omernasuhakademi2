// FILE: src/components/admin/GoLiveReadinessCard.tsx
import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  KeyRound,
  Rocket,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Badge, type BadgeTone, Button, Card, toast } from '@/components/ui';
import {
  callGetSystemGoLiveReadiness,
  type GoLiveActionCode,
  type GoLiveOverallStatus,
  type GoLiveReadinessReport,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

function getOverallTone(status: GoLiveOverallStatus): BadgeTone {
  if (status === 'ready') return 'success';
  if (status === 'warnings') return 'warning';
  return 'danger';
}

function getActionTone(code: GoLiveActionCode): BadgeTone {
  if (
    code === 'MISSING_SYSTEM_SETTINGS' ||
    code === 'MISSING_ACTIVE_ROLES' ||
    code === 'EMPTY_CURRICULUM'
  ) {
    return 'danger';
  }
  return 'warning';
}

export function GoLiveReadinessCard() {
  const { t, formatDateTime, formatNumber } = useI18nStore();
  const [report, setReport] = useState<GoLiveReadinessReport | null>(null);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleRunAudit = async (): Promise<void> => {
    setIsRunning(true);
    setErrorMessage(null);
    try {
      const result = await callGetSystemGoLiveReadiness();
      setReport(result);
      toast.success(t('goLiveReadiness.auditCompletedToast'));
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('goLiveReadiness.auditFailedError');
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsRunning(false);
    }
  };

  const hasAnyPayment =
    report ? report.secrets.paytr.configured || report.secrets.iyzico.configured : false;
  const hasAnyWhatsApp =
    report
      ? report.secrets.twilioWhatsApp.configured || report.secrets.metaWhatsApp.configured
      : false;

  const secretItems = report
    ? ([
        {
          key: 'gemini',
          label: t('goLiveReadiness.serviceGemini'),
          status: report.secrets.gemini,
          optionalNotRequired: false,
          isNativeMail: false,
        },
        {
          key: 'paytr',
          label: t('goLiveReadiness.servicePaytr'),
          status: report.secrets.paytr,
          optionalNotRequired: !report.secrets.paytr.configured && hasAnyPayment,
          isNativeMail: false,
        },
        {
          key: 'iyzico',
          label: t('goLiveReadiness.serviceIyzico'),
          status: report.secrets.iyzico,
          optionalNotRequired: !report.secrets.iyzico.configured && hasAnyPayment,
          isNativeMail: false,
        },
        {
          key: 'twilioWhatsApp',
          label: t('goLiveReadiness.serviceTwilio'),
          status: report.secrets.twilioWhatsApp,
          optionalNotRequired:
            !report.secrets.twilioWhatsApp.configured && hasAnyWhatsApp,
          isNativeMail: false,
        },
        {
          key: 'metaWhatsApp',
          label: t('goLiveReadiness.serviceMeta'),
          status: report.secrets.metaWhatsApp,
          optionalNotRequired:
            !report.secrets.metaWhatsApp.configured && hasAnyWhatsApp,
          isNativeMail: false,
        },
        {
          key: 'firebaseNativeMail',
          label: t('goLiveReadiness.serviceFirebaseNativeMail'),
          status: {
            configured: report.secrets.firebaseNativeMail.configured,
            requiredCount: 1,
            configuredCount: report.secrets.firebaseNativeMail.configured ? 1 : 0,
          },
          optionalNotRequired: false,
          isNativeMail: true,
        },
      ] as const)
    : [];

  const coreMetrics = report
    ? ([
        {
          key: 'settings',
          label: t('goLiveReadiness.metricSystemSettings'),
          value: report.coreData.systemSettingsCount,
        },
        {
          key: 'roles',
          label: t('goLiveReadiness.metricActiveRoles'),
          value: report.coreData.activeRolesCount,
        },
        {
          key: 'levels',
          label: t('goLiveReadiness.metricCurriculumLevels'),
          value: report.coreData.curriculumLevelsCount,
        },
        {
          key: 'subjects',
          label: t('goLiveReadiness.metricCurriculumSubjects'),
          value: report.coreData.curriculumSubjectsCount,
        },
        {
          key: 'topics',
          label: t('goLiveReadiness.metricCurriculumTopics'),
          value: report.coreData.curriculumTopicsCount,
        },
        {
          key: 'catalog',
          label: t('goLiveReadiness.metricApprovedCatalog'),
          value: report.coreData.approvedCatalogCount,
        },
      ] as const)
    : [];

  return (
    <Card variant="glass" padding="md">
      <div className="space-y-[var(--space-4)]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <Rocket className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                  {t('goLiveReadiness.cardTitle')}
                </h2>
                {report && (
                  <Badge tone={getOverallTone(report.overallStatus)} size="sm" dot>
                    {t(`goLiveReadiness.status_${report.overallStatus}`)}
                  </Badge>
                )}
              </div>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('goLiveReadiness.cardSubtitle')}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<ShieldCheck className="h-4 w-4" />}
            isSubmitting={isRunning}
            onClick={() => void handleRunAudit()}
          >
            {t('goLiveReadiness.runAuditCta')}
          </Button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-[length:var(--text-xs)] text-[var(--text-primary)] flex items-center gap-2"
          >
            <ShieldAlert
              className="h-4 w-4 shrink-0 text-[var(--status-danger)]"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        )}

        {report && (
          <div className="space-y-[var(--space-4)] pt-2 border-t border-[var(--border-subtle)]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={report.isEmulator ? 'warning' : 'success'} size="sm">
                  {report.isEmulator
                    ? t('goLiveReadiness.envEmulator')
                    : t('goLiveReadiness.envProductionCloud')}
                </Badge>
                <span className="font-mono">{report.region}</span>
              </div>
              <span className="tabular-nums">
                {t('goLiveReadiness.checkedAtLabel')}:{' '}
                {formatDateTime(new Date(report.checkedAtIso))}
              </span>
            </div>

            {/* Sunucu .env / Secret Durumu Envanteri */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('goLiveReadiness.secretsSectionTitle')}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {secretItems.map((item) => {
                  const badgeTone: BadgeTone = item.status.configured
                    ? 'success'
                    : item.optionalNotRequired
                      ? 'neutral'
                      : 'warning';
                  const badgeLabel = item.isNativeMail
                    ? t('goLiveReadiness.firebaseNativeMailActive')
                    : item.status.configured
                      ? t('goLiveReadiness.secretConfigured')
                      : item.optionalNotRequired
                        ? t('goLiveReadiness.secretNotRequired')
                        : `${t('goLiveReadiness.secretMissing')} (${item.status.configuredCount}/${item.status.requiredCount})`;

                  return (
                    <div
                      key={item.key}
                      className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-primary)]">
                        {item.label}
                      </span>
                      <Badge tone={badgeTone} size="sm">
                        {badgeLabel}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Çekirdek Veri Sayıları */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('goLiveReadiness.coreDataSectionTitle')}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {coreMetrics.map((metric) => (
                  <div
                    key={metric.key}
                    className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2"
                  >
                    <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
                      {metric.label}
                    </p>
                    <p className="text-[length:var(--text-base)] font-bold text-[var(--text-primary)] tabular-nums">
                      {formatNumber(metric.value)}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Aksiyon Kodları */}
            {report.actionCodes.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('goLiveReadiness.actionCodesTitle')}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {report.actionCodes.map((code) => (
                    <Badge key={code} tone={getActionTone(code)} size="sm">
                      {t(`goLiveReadiness.action_${code}`)}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/40 bg-[var(--status-success-soft)] px-3.5 py-2.5 text-[length:var(--text-xs)] text-[var(--text-primary)] flex items-center gap-2">
                <CheckCircle2
                  className="h-4 w-4 shrink-0 text-[var(--status-success)]"
                  aria-hidden="true"
                />
                <span>{t('goLiveReadiness.allChecksPassedMessage')}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
