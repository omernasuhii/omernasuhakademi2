// FILE: src/components/admin/NotificationTesterModal.tsx
import { useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Mail,
  MessageCircle,
  Send,
  Smartphone,
  XCircle,
} from 'lucide-react';
import {
  Badge,
  Button,
  Input,
  Modal,
  Select,
  Textarea,
  UserSelectField,
  toast,
} from '@/components/ui';
import {
  callSendTestChannelNotification,
  systemSettingsService,
  type CommsChannelKey,
  type CommsEventKey,
} from '@/lib/services';

export interface NotificationTesterModalProps {
  open: boolean;
  onClose: () => void;
  defaultRecipientUid?: string;
  onDelivered?: () => void;
}

interface PresetTemplate {
  key: CommsEventKey;
  label: string;
  title: string;
  message: string;
}

const PRESET_TEMPLATES: readonly PresetTemplate[] = [
  {
    key: 'system_announcement',
    label: 'Sistem Duyurusu',
    title: 'FocusON Akademi Test Bildirimi',
    message:
      'Bu mesaj çok kanallı bildirim teslimat doğrulaması için yönetici panelinden gönderilmiştir.',
  },
  {
    key: 'appointment_reminder_1h',
    label: 'Randevu 1 Saat Hatırlatma',
    title: 'Koçluk Görüşmeniz 1 Saat İçinde Başlıyor',
    message:
      'Planlı haftalık koçluk görüşmeniz 1 saat içinde başlayacaktır. Görüşme bağlantınızı panelden açabilirsiniz.',
  },
  {
    key: 'weekly_report_shared',
    label: 'Haftalık Rapor Paylaşımı',
    title: 'Haftalık Akademik İlerleme Raporunuz Hazır',
    message:
      'Bu haftaki program tamamlama oranı ve deneme net analiziniz raporlar bölümüne eklendi.',
  },
  {
    key: 'payment_succeeded',
    label: 'Ödeme Onayı',
    title: 'Ödemeniz Başarıyla Alındı',
    message:
      'Paket aktivasyonunuz tamamlandı. Hesabınızdaki yeni haklar anında aktif edildi.',
  },
  {
    key: 'wallet_expiring_soon',
    label: 'Cüzdan / Abonelik Yenileme',
    title: 'Aktif Koçluk Dönemi Yenileme Hatırlatması',
    message:
      'Mevcut 28 günlük döneminizin bitmesine 3 gün kaldı. Kesintisiz erişim için bakiyenizi kontrol edin.',
  },
];

interface DeliveryReceipt {
  ok: boolean;
  channel: CommsChannelKey;
  status: string;
  mode: string;
  detail: string;
  timestamp: string;
}

const CHANNEL_CARDS: ReadonlyArray<{
  key: CommsChannelKey;
  label: string;
  icon: typeof Bell;
}> = [
  { key: 'in_app', label: 'Uygulama İçi', icon: Bell },
  { key: 'email', label: 'E-Posta', icon: Mail },
  { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { key: 'push', label: 'Web Push', icon: Smartphone },
];

export function NotificationTesterModal({
  open,
  onClose,
  defaultRecipientUid = '',
  onDelivered,
}: NotificationTesterModalProps) {
  const [channel, setChannel] = useState<CommsChannelKey>('in_app');
  const [eventType, setEventType] =
    useState<CommsEventKey>('system_announcement');
  const [recipientUid, setRecipientUid] = useState(defaultRecipientUid);
  const [overrideContact, setOverrideContact] = useState('');
  const [title, setTitle] = useState(PRESET_TEMPLATES[0].title);
  const [message, setMessage] = useState(PRESET_TEMPLATES[0].message);
  const [sending, setSending] = useState(false);
  const [receipt, setReceipt] = useState<DeliveryReceipt | null>(null);

  useEffect(() => {
    if (defaultRecipientUid && !recipientUid) {
      setRecipientUid(defaultRecipientUid);
    }
  }, [defaultRecipientUid, recipientUid]);

  const applyPreset = (nextEvent: CommsEventKey) => {
    setEventType(nextEvent);
    const found = PRESET_TEMPLATES.find((p) => p.key === nextEvent);
    if (found) {
      setTitle(found.title);
      setMessage(found.message);
    }
  };

  const handleSend = async () => {
    const cleanUid = recipientUid.trim();
    const cleanTitle = title.trim();
    const cleanMessage = message.trim();

    if (!cleanUid && !overrideContact.trim()) {
      toast.error('Hedef kullanıcı seçin veya manuel iletişim adresi girin.');
      return;
    }
    if (!cleanMessage) {
      toast.error('Bildirim mesajı boş bırakılamaz.');
      return;
    }

    setSending(true);
    setReceipt(null);
    try {
      if (channel === 'in_app') {
        if (!cleanUid) {
          toast.error('Uygulama içi bildirim için hedef kullanıcı zorunludur.');
          setSending(false);
          return;
        }
        const created = await systemSettingsService.sendTestNotification(
          cleanUid,
          cleanTitle || 'FocusON Test Bildirimi',
          cleanMessage
        );
        setReceipt({
          ok: true,
          channel,
          status: 'delivered',
          mode: 'firestore_live',
          detail: `Bildirim ID: ${created.id} · notifications koleksiyonuna yazıldı.`,
          timestamp: new Date().toLocaleTimeString('tr-TR'),
        });
        toast.success('Uygulama içi test bildirimi iletildi.');
      } else {
        const res = await callSendTestChannelNotification({
          channel,
          eventType,
          recipientUid: cleanUid || undefined,
          overrideContact: overrideContact.trim() || null,
          customMessage: cleanTitle ? `${cleanTitle}\n${cleanMessage}` : cleanMessage,
        });
        const isOk = !res.errorMessage && res.status !== 'failed';
        setReceipt({
          ok: isOk,
          channel,
          status: res.status,
          mode: res.deliveryMode,
          detail:
            res.errorMessage ||
            res.renderedText ||
            'İletişim kuyruğuna başarıyla işlendi.',
          timestamp: new Date().toLocaleTimeString('tr-TR'),
        });
        if (isOk) {
          toast.success(`${channel.toUpperCase()} test bildirimi işlendi.`);
        } else {
          toast.error(res.errorMessage || 'Kanal teslimatı başarısız oldu.');
        }
      }
      onDelivered?.();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Test bildirimi gönderilemedi.';
      setReceipt({
        ok: false,
        channel,
        status: 'failed',
        mode: 'error',
        detail: msg,
        timestamp: new Date().toLocaleTimeString('tr-TR'),
      });
      toast.error(msg);
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!sending) onClose();
      }}
      title="Çok Kanallı Bildirim Test Aracı"
      description="Uygulama içi, E-posta, WhatsApp ve Web Push kanallarını hazır şablonlarla anlık test edin."
      size="lg"
      footer={
        <>
          <Button variant="outline" disabled={sending} onClick={onClose}>
            Kapat
          </Button>
          <Button
            variant="primary"
            isSubmitting={sending}
            leftIcon={<Send className="h-4 w-4" />}
            onClick={() => void handleSend()}
          >
            Test Bildirimi Gönder
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Kanal Seçici */}
        <div className="space-y-1.5">
          <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
            Teslimat Kanalı
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {CHANNEL_CARDS.map((item) => {
              const Icon = item.icon;
              const active = channel === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setChannel(item.key)}
                  className={`flex items-center justify-center gap-2 rounded-[var(--radius-md)] border px-3 py-2.5 text-[length:var(--text-xs)] font-medium transition-colors ${
                    active
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <UserSelectField
            label="Hedef Kullanıcı"
            required={channel === 'in_app'}
            value={recipientUid}
            onChange={setRecipientUid}
          />
          <Select
            label="Hazır Olay Şablonu"
            value={eventType}
            onChange={(e) => applyPreset(e.target.value as CommsEventKey)}
            options={PRESET_TEMPLATES.map((tpl) => ({
              value: tpl.key,
              label: tpl.label,
            }))}
          />
        </div>

        {(channel === 'email' || channel === 'whatsapp') && (
          <Input
            label={
              channel === 'email'
                ? 'Alternatif E-posta Adresi (Opsiyonel)'
                : 'Alternatif Telefon Numarası (Opsiyonel, +90...)'
            }
            placeholder={
              channel === 'email' ? 'test@ornek.com' : '+905551112233'
            }
            value={overrideContact}
            onChange={(e) => setOverrideContact(e.target.value)}
          />
        )}

        <Input
          label="Bildirim Başlığı"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <Textarea
          label="Bildirim Mesajı"
          required
          rows={4}
          maxLength={600}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />

        {receipt && (
          <div
            className={`rounded-[var(--radius-md)] border p-3 space-y-1.5 ${
              receipt.ok
                ? 'border-[var(--status-success)] bg-[var(--status-success-soft)]'
                : 'border-[var(--status-danger)] bg-[var(--status-danger-soft)]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                {receipt.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
                ) : (
                  <XCircle className="h-4 w-4 text-[var(--status-danger)]" />
                )}
                Teslimat Sonucu ({receipt.channel.toUpperCase()})
              </div>
              <div className="flex items-center gap-1.5">
                <Badge tone={receipt.ok ? 'success' : 'danger'}>
                  {receipt.status}
                </Badge>
                <Badge tone="neutral">{receipt.mode}</Badge>
                <span className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
                  {receipt.timestamp}
                </span>
              </div>
            </div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] whitespace-pre-wrap">
              {receipt.detail}
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}
