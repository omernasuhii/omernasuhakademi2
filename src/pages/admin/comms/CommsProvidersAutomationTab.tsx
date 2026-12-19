// FILE: src/pages/admin/comms/CommsProvidersAutomationTab.tsx
import { useState } from 'react';
import {
  Clock,
  KeyRound,
  Play,
  Save,
  Send,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  Input,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import {
  callRunCommsAutomationNow,
  callSendTestChannelNotification,
  type CommsAutomationJobKey,
  type CommsChannelKey,
  type CommsEventKey,
  type CommsPolicyConfig,
  type RunCommsAutomationNowResult,
  type SendTestChannelNotificationResult,
  type WhatsAppProviderOption,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface CommsProvidersAutomationTabProps {
  policy: CommsPolicyConfig;
  isSaving: boolean;
  onChangePolicy: (next: CommsPolicyConfig) => void;
  onSavePolicy: () => Promise<void>;
  onAfterAction: () => Promise<void>;
}

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, idx) => ({
  value: String(idx),
  label: `${String(idx).padStart(2, '0')}:00 TSİ`,
}));

const REQUIRED_SECRET_KEYS = [
  'Twilio Hesap SID (Sunucu .env / Secrets)',
  'Twilio Kimlik Doğrulama (Sunucu .env / Secrets)',
  'Twilio WhatsApp Gönderen (Sunucu .env / Secrets)',
  'Meta WhatsApp Erişim (Sunucu .env / Secrets)',
  'Meta Telefon Numarası ID (Sunucu .env / Secrets)',
];

export function CommsProvidersAutomationTab({
  policy,
  isSaving,
  onChangePolicy,
  onSavePolicy,
  onAfterAction,
}: CommsProvidersAutomationTabProps) {
  const { t, formatNumber } = useI18nStore();

  // Canlı kanal testi state
  const [testChannel, setTestChannel] = useState<CommsChannelKey>('whatsapp');
  const [testEvent, setTestEvent] = useState<CommsEventKey>('system_announcement');
  const [testTargetUid, setTestTargetUid] = useState<string>('');
  const [testContact, setTestContact] = useState<string>('');
  const [testMessage, setTestMessage] = useState<string>('');
  const [isSendingTest, setIsSendingTest] = useState<boolean>(false);
  const [lastTestResult, setLastTestResult] =
    useState<SendTestChannelNotificationResult | null>(null);

  // Manuel otomasyon tarayıcısı state
  const [pendingJob, setPendingJob] = useState<CommsAutomationJobKey | null>(null);
  const [isRunningJob, setIsRunningJob] = useState<boolean>(false);
  const [lastJobResult, setLastJobResult] =
    useState<RunCommsAutomationNowResult | null>(null);

  const handleRunTest = async (): Promise<void> => {
    setIsSendingTest(true);
    try {
      const result = await callSendTestChannelNotification({
        channel: testChannel,
        eventType: testEvent,
        recipientUid: testTargetUid.trim() || undefined,
        overrideContact: testContact.trim() || null,
        customMessage: testMessage.trim() || null,
      });
      setLastTestResult(result);
      if (result.status === 'failed' || result.status === 'skipped_invalid_phone') {
        toast.warning(result.errorMessage || t('commsAdmin.testFailedToast'));
      } else {
        toast.success(t('commsAdmin.testSuccessToast'));
      }
      await onAfterAction();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleConfirmRunJob = async (): Promise<void> => {
    if (!pendingJob) return;
    setIsRunningJob(true);
    try {
      const res = await callRunCommsAutomationNow({ job: pendingJob });
      setLastJobResult(res);
      toast.success(
        t('commsAdmin.automationRunSuccessToast', {
          scanned: res.scanned,
          dispatched: res.dispatched,
        })
      );
      setPendingJob(null);
      await onAfterAction();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsRunningJob(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Sağlayıcı, Sessiz Saatler & Otomasyon Politikası */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <Card className="lg:col-span-7 p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('commsAdmin.providerConfigTitle')}
              </h3>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('commsAdmin.providerConfigSubtitle')}
              </p>
            </div>
            <Button
              type="button"
              leftIcon={<Save className="h-4 w-4" />}
              isSubmitting={isSaving}
              onClick={() => void onSavePolicy()}
            >
              {t('commsAdmin.savePolicyCta')}
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Select
              label={t('commsAdmin.whatsappProviderLabel')}
              value={policy.whatsappProvider}
              onChange={(e) =>
                onChangePolicy({
                  ...policy,
                  whatsappProvider: e.target.value as WhatsAppProviderOption,
                })
              }
              options={[
                { value: 'twilio', label: 'Twilio WhatsApp Business' },
                { value: 'meta_cloud', label: 'Meta Cloud API (Graph)' },
              ]}
            />
            <Select
              label={t('commsAdmin.quietHoursStartLabel')}
              value={String(policy.quietHoursStartHour)}
              onChange={(e) =>
                onChangePolicy({
                  ...policy,
                  quietHoursStartHour: Number(e.target.value) || 0,
                })
              }
              options={HOUR_OPTIONS}
            />
            <Select
              label={t('commsAdmin.quietHoursEndLabel')}
              value={String(policy.quietHoursEndHour)}
              onChange={(e) =>
                onChangePolicy({
                  ...policy,
                  quietHoursEndHour: Number(e.target.value) || 0,
                })
              }
              options={HOUR_OPTIONS}
            />
          </div>

          {/* Kanal Aç/Kapa */}
          <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              {t('commsAdmin.activeChannelsHeading')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                <Switch
                  checked={policy.channels.inApp}
                  onChange={(v) =>
                    onChangePolicy({
                      ...policy,
                      channels: { ...policy.channels, inApp: v },
                    })
                  }
                  label={t('commsAdmin.channelInApp')}
                />
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                <Switch
                  checked={policy.channels.whatsapp}
                  onChange={(v) =>
                    onChangePolicy({
                      ...policy,
                      channels: { ...policy.channels, whatsapp: v },
                    })
                  }
                  label={t('commsAdmin.channelWhatsapp')}
                />
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                <Switch
                  checked={policy.channels.email}
                  onChange={(v) =>
                    onChangePolicy({
                      ...policy,
                      channels: { ...policy.channels, email: v },
                    })
                  }
                  label={t('commsAdmin.channelEmail')}
                />
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                <Switch
                  checked={policy.channels.push}
                  onChange={(v) =>
                    onChangePolicy({
                      ...policy,
                      channels: { ...policy.channels, push: v },
                    })
                  }
                  label={t('commsAdmin.channelPush')}
                />
              </div>
            </div>
          </div>

          {/* 4 Otomasyon Kuralı */}
          <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              {t('commsAdmin.automationRulesHeading')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
                <Switch
                  checked={policy.automations.walletExpiryEnabled}
                  onChange={(v) =>
                    onChangePolicy({
                      ...policy,
                      automations: { ...policy.automations, walletExpiryEnabled: v },
                    })
                  }
                  label={t('commsAdmin.autoWalletExpiryLabel')}
                  description={t('commsAdmin.autoWalletExpiryDesc')}
                />
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
                <Switch
                  checked={policy.automations.appointmentReminderEnabled}
                  onChange={(v) =>
                    onChangePolicy({
                      ...policy,
                      automations: {
                        ...policy.automations,
                        appointmentReminderEnabled: v,
                      },
                    })
                  }
                  label={t('commsAdmin.autoAppointmentLabel')}
                  description={t('commsAdmin.autoAppointmentDesc')}
                />
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
                <Switch
                  checked={policy.automations.periodicReportNotifyEnabled}
                  onChange={(v) =>
                    onChangePolicy({
                      ...policy,
                      automations: {
                        ...policy.automations,
                        periodicReportNotifyEnabled: v,
                      },
                    })
                  }
                  label={t('commsAdmin.autoReportLabel')}
                  description={t('commsAdmin.autoReportDesc')}
                />
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3">
                <Switch
                  checked={policy.automations.turnstileNotifyEnabled}
                  onChange={(v) =>
                    onChangePolicy({
                      ...policy,
                      automations: { ...policy.automations, turnstileNotifyEnabled: v },
                    })
                  }
                  label={t('commsAdmin.autoTurnstileLabel')}
                  description={t('commsAdmin.autoTurnstileDesc')}
                />
              </div>
            </div>
          </div>
        </Card>

        {/* Sağ: Sunucu .env / Secrets + Manuel Otomasyon Tetikleyici */}
        <div className="lg:col-span-5 space-y-6">
          <Card className="p-5 space-y-3.5">
            <div className="flex items-center gap-2.5">
              <KeyRound className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
              <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('commsAdmin.secretManagerNoticeTitle')}
              </h3>
            </div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] leading-relaxed">
              {t('commsAdmin.secretManagerNoticeBody')}
            </p>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-1.5">
              {REQUIRED_SECRET_KEYS.map((secretKey) => (
                <div
                  key={secretKey}
                  className="flex items-center justify-between text-[length:var(--text-xs)]"
                >
                  <code className="font-mono text-[var(--text-primary)]">{secretKey}</code>
                  <span className="text-[var(--text-muted)]">.env / Secrets</span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2 text-[length:var(--text-xs)] text-[var(--status-success)]">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>{t('commsAdmin.secretGuardActiveNote')}</span>
            </div>
          </Card>

          <Card className="p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <Zap className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
              <div>
                <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {t('commsAdmin.manualAutomationTitle')}
                </h3>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('commsAdmin.manualAutomationSubtitle')}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <Button
                type="button"
                variant="outline"
                leftIcon={<Play className="h-4 w-4" />}
                onClick={() => setPendingJob('wallet_expiry')}
              >
                {t('commsAdmin.runWalletScanCta')}
              </Button>
              <Button
                type="button"
                variant="outline"
                leftIcon={<Clock className="h-4 w-4" />}
                onClick={() => setPendingJob('upcoming_appointments')}
              >
                {t('commsAdmin.runAppointmentScanCta')}
              </Button>
            </div>

            {lastJobResult && (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 text-[length:var(--text-xs)] space-y-1">
                <div className="font-semibold text-[var(--text-primary)]">
                  {t('commsAdmin.lastScanResultHeading')} ({lastJobResult.job})
                </div>
                <div className="flex flex-wrap gap-4 tabular-nums text-[var(--text-secondary)]">
                  <span>
                    {t('commsAdmin.scannedLabel')}: <strong>{formatNumber(lastJobResult.scanned)}</strong>
                  </span>
                  <span>
                    {t('commsAdmin.dispatchedLabel')}: <strong>{formatNumber(lastJobResult.dispatched)}</strong>
                  </span>
                  <span>
                    {t('commsAdmin.skippedLabel')}: <strong>{formatNumber(lastJobResult.skipped)}</strong>
                  </span>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* 2. Canlı Kanal Testi Paneli */}
      <Card className="p-6 space-y-4">
        <div>
          <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
            {t('commsAdmin.liveTestTitle')}
          </h3>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('commsAdmin.liveTestSubtitle')}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Select
            label={t('commsAdmin.testChannelLabel')}
            value={testChannel}
            onChange={(e) => setTestChannel(e.target.value as CommsChannelKey)}
            options={[
              { value: 'whatsapp', label: 'WhatsApp' },
              { value: 'email', label: t('commsAdmin.channelEmail') },
              { value: 'push', label: 'FCM Push' },
              { value: 'in_app', label: t('commsAdmin.channelInApp') },
            ]}
          />
          <Select
            label={t('commsAdmin.testEventLabel')}
            value={testEvent}
            onChange={(e) => setTestEvent(e.target.value as CommsEventKey)}
            options={[
              { value: 'system_announcement', label: t('commsAdmin.eventSystemAnnouncement') },
              { value: 'wallet_expiring_soon', label: t('commsAdmin.eventWalletExpiring') },
              { value: 'appointment_reminder_1h', label: t('commsAdmin.eventAppointmentReminder') },
              { value: 'weekly_report_shared', label: t('commsAdmin.eventWeeklyReport') },
              { value: 'turnstile_entry_exit', label: t('commsAdmin.eventTurnstile') },
              { value: 'payment_succeeded', label: t('commsAdmin.eventPaymentSucceeded') },
            ]}
          />
          <Input
            label={t('commsAdmin.testContactLabel')}
            placeholder={testChannel === 'email' ? 'ornek@akademi.com' : '+905XXXXXXXXX'}
            value={testContact}
            onChange={(e) => setTestContact(e.target.value)}
          />
          <Input
            label={t('commsAdmin.testTargetUidLabel')}
            placeholder={t('commsAdmin.testTargetUidPlaceholder')}
            value={testTargetUid}
            onChange={(e) => setTestTargetUid(e.target.value)}
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-4">
          <div className="flex-1">
            <Input
              label={t('commsAdmin.testCustomMessageLabel')}
              placeholder={t('commsAdmin.testCustomMessagePlaceholder')}
              value={testMessage}
              onChange={(e) => setTestMessage(e.target.value)}
            />
          </div>
          <Button
            type="button"
            leftIcon={<Send className="h-4 w-4" />}
            isSubmitting={isSendingTest}
            onClick={() => void handleRunTest()}
          >
            {t('commsAdmin.sendTestCta')}
          </Button>
        </div>

        {lastTestResult && (
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={lastTestResult.deliveryMode === 'live' ? 'success' : 'info'}>
                {lastTestResult.deliveryMode === 'live'
                  ? t('commsAdmin.modeLive')
                  : t('commsAdmin.modeEmulatorMock')}
              </Badge>
              <Badge
                tone={
                  lastTestResult.status === 'sent' ||
                  lastTestResult.status === 'mock_sent' ||
                  lastTestResult.status === 'queued_firebase_mail'
                    ? 'success'
                    : 'warning'
                }
              >
                {lastTestResult.status}
              </Badge>
              {lastTestResult.providerMessageId && (
                <code className="font-mono text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  ID: {lastTestResult.providerMessageId}
                </code>
              )}
            </div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] whitespace-pre-wrap">
              {lastTestResult.renderedText}
            </p>
            {lastTestResult.errorMessage && (
              <p className="text-[length:var(--text-xs)] text-[var(--status-danger)]">
                {lastTestResult.errorMessage}
              </p>
            )}
          </div>
        )}
      </Card>

      <ConfirmModal
        open={pendingJob !== null}
        onClose={() => setPendingJob(null)}
        onConfirm={() => void handleConfirmRunJob()}
        tone="primary"
        isSubmitting={isRunningJob}
        title={t('commsAdmin.confirmAutomationTitle')}
        description={t('commsAdmin.confirmAutomationDesc')}
        confirmLabel={t('commsAdmin.confirmAutomationCta')}
      />
    </div>
  );
}
