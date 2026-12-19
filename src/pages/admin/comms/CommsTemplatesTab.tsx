// FILE: src/pages/admin/comms/CommsTemplatesTab.tsx
import { useState } from 'react';
import { Bell, MessageCircle, Plus, RotateCcw, Save } from 'lucide-react';
import { Button, Card, Input, Textarea } from '@/components/ui';
import {
  COMMS_EVENT_VARIABLES,
  DEFAULT_COMMS_TEMPLATES,
  renderTemplatePreviewClient,
  type CommsEventKey,
  type CommsPolicyConfig,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface CommsTemplatesTabProps {
  policy: CommsPolicyConfig;
  isSaving: boolean;
  onChangePolicy: (next: CommsPolicyConfig) => void;
  onSavePolicy: () => Promise<void>;
}

const EVENT_KEYS: ReadonlyArray<CommsEventKey> = [
  'wallet_expiring_soon',
  'appointment_reminder_1h',
  'weekly_report_shared',
  'turnstile_entry_exit',
  'payment_succeeded',
  'system_announcement',
];

const SAMPLE_PREVIEW_VARIABLES: Record<string, string> = {
  recipientName: 'Ayşe Yılmaz',
  studentName: 'Emre Yılmaz',
  daysLeft: '2',
  periodEndDate: '2026-12-15',
  appointmentDate: '2026-12-12',
  startTime: '17:00',
  counterpartName: 'Koç Mehmet Demir',
  periodLabel: '01–07 Aralık Haftası',
  orgName: 'Kadıköy Merkez Şubesi',
  occurredTime: '08:42',
  directionLabel: 'giriş',
  amountText: '2.450 TL',
  referenceId: 'ORD-2026-1042',
  message: 'Hafta sonu genel TYT deneme takvimi güncellendi.',
};

export function CommsTemplatesTab({
  policy,
  isSaving,
  onChangePolicy,
  onSavePolicy,
}: CommsTemplatesTabProps) {
  const { t } = useI18nStore();
  const [selectedEvent, setSelectedEvent] = useState<CommsEventKey>(
    'wallet_expiring_soon'
  );

  const eventLabelMap: Record<CommsEventKey, string> = {
    wallet_expiring_soon: t('commsAdmin.eventWalletExpiring'),
    appointment_reminder_1h: t('commsAdmin.eventAppointmentReminder'),
    weekly_report_shared: t('commsAdmin.eventWeeklyReport'),
    turnstile_entry_exit: t('commsAdmin.eventTurnstile'),
    payment_succeeded: t('commsAdmin.eventPaymentSucceeded'),
    system_announcement: t('commsAdmin.eventSystemAnnouncement'),
  };

  const activeTemplate =
    policy.templates[selectedEvent] ?? DEFAULT_COMMS_TEMPLATES[selectedEvent];
  const variableChips = COMMS_EVENT_VARIABLES[selectedEvent] ?? [];

  const updateActiveTemplate = (patch: { title?: string; body?: string }): void => {
    onChangePolicy({
      ...policy,
      templates: {
        ...policy.templates,
        [selectedEvent]: {
          ...activeTemplate,
          ...patch,
        },
      },
    });
  };

  const handleInsertVariable = (varName: string): void => {
    const token = `{{${varName}}}`;
    const nextBody = activeTemplate.body
      ? `${activeTemplate.body} ${token}`
      : token;
    updateActiveTemplate({ body: nextBody });
  };

  const handleResetToDefault = (): void => {
    updateActiveTemplate({ ...DEFAULT_COMMS_TEMPLATES[selectedEvent] });
  };

  const previewTitle = renderTemplatePreviewClient(
    activeTemplate.title,
    SAMPLE_PREVIEW_VARIABLES
  );
  const previewBody = renderTemplatePreviewClient(
    activeTemplate.body,
    SAMPLE_PREVIEW_VARIABLES
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Sol: Olay Seçici */}
      <div className="lg:col-span-4 space-y-2">
        {EVENT_KEYS.map((key) => {
          const isSelected = key === selectedEvent;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedEvent(key)}
              className={`w-full text-left rounded-[var(--radius-md)] border px-4 py-3 transition-colors cursor-pointer ${
                isSelected
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {eventLabelMap[key]}
              </p>
              <code className="font-mono text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {key}
              </code>
            </button>
          );
        })}
      </div>

      {/* Orta + Sağ: Düzenleyici & Canlı Önizleme */}
      <div className="lg:col-span-8 space-y-6">
        <Card className="p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {eventLabelMap[selectedEvent]}
              </h3>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('commsAdmin.templatesEditorHint')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={handleResetToDefault}
              >
                {t('commsAdmin.resetTemplateCta')}
              </Button>
              <Button
                type="button"
                size="sm"
                leftIcon={<Save className="h-4 w-4" />}
                isSubmitting={isSaving}
                onClick={() => void onSavePolicy()}
              >
                {t('commsAdmin.savePolicyCta')}
              </Button>
            </div>
          </div>

          {/* Tıklanabilir Değişken Çipleri */}
          <div className="space-y-2">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('commsAdmin.variableChipsLabel')}
            </span>
            <div className="flex flex-wrap gap-2">
              {variableChips.map((varName) => (
                <button
                  key={varName}
                  type="button"
                  onClick={() => handleInsertVariable(varName)}
                  className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-1 font-mono text-[length:var(--text-xs)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer"
                >
                  <Plus className="h-3 w-3 text-[var(--accent-primary)]" />
                  {`{{${varName}}}`}
                </button>
              ))}
            </div>
          </div>

          <Input
            label={t('commsAdmin.templateTitleLabel')}
            value={activeTemplate.title}
            maxLength={140}
            onChange={(e) => updateActiveTemplate({ title: e.target.value })}
          />

          <Textarea
            label={t('commsAdmin.templateBodyLabel')}
            rows={4}
            maxLength={900}
            value={activeTemplate.body}
            onChange={(e) => updateActiveTemplate({ body: e.target.value })}
          />
        </Card>

        {/* Canlı Önizleme Kartları (WhatsApp + Uygulama İçi) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-4 space-y-2.5 border-[var(--status-success)]/30">
            <div className="flex items-center gap-2 text-[length:var(--text-xs)] font-semibold text-[var(--status-success)]">
              <MessageCircle className="h-4 w-4" />
              <span>{t('commsAdmin.previewWhatsappTitle')}</span>
            </div>
            <div className="rounded-[var(--radius-md)] bg-[var(--bg-canvas)] p-3.5 space-y-1.5 border border-[var(--border-subtle)]">
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {previewTitle}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">
                {previewBody}
              </p>
            </div>
          </Card>

          <Card className="p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)]">
              <Bell className="h-4 w-4" />
              <span>{t('commsAdmin.previewInAppTitle')}</span>
            </div>
            <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-1.5 border border-[var(--border-subtle)]">
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {previewTitle}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] leading-relaxed">
                {previewBody}
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
