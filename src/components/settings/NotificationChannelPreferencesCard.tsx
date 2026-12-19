// FILE: src/components/settings/NotificationChannelPreferencesCard.tsx
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Mail,
  MessageCircle,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { Badge, Button, Card, Switch, toast } from '@/components/ui';
import {
  commsAdminService,
  isValidTurkishMobileClient,
  readChannelPrefsFromCompletedTours,
} from '@/lib/services/comms-admin.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface NotificationChannelPreferencesCardProps {
  uid?: string;
}

/**
 * Paylaşımlı Çok Kanallı İletişim Onayı (Opt-In) Kartı:
 * Öğrenci, Koç ve Veli ayar ekranlarında kullanılır.
 * - Uygulama içi bildirim daima açıktır
 * - Push / E-posta / WhatsApp açık rıza (KVKK) anahtarlarıyla yönetilir
 * - WhatsApp açıldığında profildeki telefon numarasının +905XXXXXXXXX uyumu denetlenir
 */
export function NotificationChannelPreferencesCard({
  uid,
}: NotificationChannelPreferencesCardProps) {
  const { t } = useI18nStore();
  const { profile, firebaseUser } = useAuthStore();

  const targetUid = uid || firebaseUser?.uid || profile?.uid || '';
  const initialPrefs = readChannelPrefsFromCompletedTours(profile?.completedTours);

  const [pushOptIn, setPushOptIn] = useState<boolean>(initialPrefs.push);
  const [emailOptIn, setEmailOptIn] = useState<boolean>(initialPrefs.email);
  const [whatsappOptIn, setWhatsappOptIn] = useState<boolean>(initialPrefs.whatsapp);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    const synced = readChannelPrefsFromCompletedTours(profile?.completedTours);
    setPushOptIn(synced.push);
    setEmailOptIn(synced.email);
    setWhatsappOptIn(synced.whatsapp);
  }, [profile?.completedTours]);

  const hasValidPhone = isValidTurkishMobileClient(profile?.phone);

  const handleSave = async (): Promise<void> => {
    if (!targetUid) return;
    if (whatsappOptIn && !hasValidPhone) {
      toast.error(t('channelPrefs.phoneRequiredForWhatsappToast'));
      return;
    }

    setIsSaving(true);
    try {
      await commsAdminService.updateMyChannelPreferences(
        targetUid,
        profile?.completedTours,
        {
          push: pushOptIn,
          email: emailOptIn,
          whatsapp: whatsappOptIn,
        }
      );

      toast.success(t('channelPrefs.savedSuccessToast'));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card className="p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
            {t('channelPrefs.title')}
          </h2>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('channelPrefs.subtitle')}
          </p>
        </div>
        <Badge tone="info">{t('channelPrefs.kvkkProtectedBadge')}</Badge>
      </div>

      <div className="space-y-3">
        {/* 1. Uygulama İçi — Daima Açık */}
        <div className="flex items-center justify-between gap-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
          <div className="flex items-start gap-3 min-w-0">
            <Bell className="h-4 w-4 text-[var(--accent-primary)] mt-0.5 shrink-0" />
            <div className="space-y-0.5 min-w-0">
              <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                {t('channelPrefs.inAppLabel')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('channelPrefs.inAppDesc')}
              </p>
            </div>
          </div>
          <Badge tone="success">{t('channelPrefs.alwaysOnBadge')}</Badge>
        </div>

        {/* 2. Web / Mobil Push */}
        <div className="flex items-center justify-between gap-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
          <div className="flex items-start gap-3 min-w-0">
            <Smartphone className="h-4 w-4 text-[var(--text-secondary)] mt-0.5 shrink-0" />
            <div className="space-y-0.5 min-w-0">
              <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                {t('channelPrefs.pushLabel')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('channelPrefs.pushDesc')}
              </p>
            </div>
          </div>
          <Switch
            checked={pushOptIn}
            onChange={setPushOptIn}
            aria-label={t('channelPrefs.pushLabel')}
          />
        </div>

        {/* 3. İşlemsel E-posta */}
        <div className="flex items-center justify-between gap-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
          <div className="flex items-start gap-3 min-w-0">
            <Mail className="h-4 w-4 text-[var(--text-secondary)] mt-0.5 shrink-0" />
            <div className="space-y-0.5 min-w-0">
              <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                {t('channelPrefs.emailLabel')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('channelPrefs.emailDesc')}
              </p>
            </div>
          </div>
          <Switch
            checked={emailOptIn}
            onChange={setEmailOptIn}
            aria-label={t('channelPrefs.emailLabel')}
          />
        </div>

        {/* 4. WhatsApp Açık Rıza */}
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <MessageCircle className="h-4 w-4 text-[var(--status-success)] mt-0.5 shrink-0" />
              <div className="space-y-0.5 min-w-0">
                <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                  {t('channelPrefs.whatsappLabel')}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('channelPrefs.whatsappDesc')}
                </p>
              </div>
            </div>
            <Switch
              checked={whatsappOptIn}
              onChange={setWhatsappOptIn}
              aria-label={t('channelPrefs.whatsappLabel')}
            />
          </div>

          {whatsappOptIn && !hasValidPhone && (
            <div className="flex items-start gap-2.5 rounded-[var(--radius-sm)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] p-3 text-[length:var(--text-xs)] text-[var(--text-primary)]">
              <AlertTriangle className="h-4 w-4 text-[var(--status-warning)] shrink-0 mt-0.5" />
              <span>{t('channelPrefs.whatsappPhoneWarning')}</span>
            </div>
          )}
        </div>
      </div>

      {/* KVKK & Sessiz Saatler Bilgilendirmesi */}
      <div className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-[length:var(--text-xs)] text-[var(--text-muted)]">
        <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)] shrink-0 mt-0.5" />
        <p className="leading-relaxed">{t('channelPrefs.kvkkQuietHoursNote')}</p>
      </div>

      <div className="flex justify-end">
        <Button
          type="button"
          onClick={() => void handleSave()}
          isSubmitting={isSaving}
          disabled={!targetUid}
        >
          {t('channelPrefs.saveCta')}
        </Button>
      </div>
    </Card>
  );
}
