// FILE: src/components/student/StudentConnectionCodeCard.tsx
import { type FormEvent, useState } from 'react';
import { Button, Card, ConfirmModal, FormField, Input, toast } from '@/components/ui';
import {
  callDisconnectIndependentCoach,
  callResolveAndConnectByCode,
} from '@/lib/services/functions-client.service';
import { authStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface StudentConnectionCodeCardProps {
  hasActiveIndependentCoach: boolean;
  onUpdated: () => Promise<void>;
}

export function StudentConnectionCodeCard({
  hasActiveIndependentCoach,
  onUpdated,
}: StudentConnectionCodeCardProps) {
  const { t } = useI18nStore();
  const [code, setCode] = useState<string>('');
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [disconnectOpen, setDisconnectOpen] = useState<boolean>(false);
  const [isDisconnecting, setIsDisconnecting] = useState<boolean>(false);

  const handleConnect = async (e: FormEvent) => {
    e.preventDefault();
    const clean = code.trim();
    if (!clean || isConnecting) return;
    setIsConnecting(true);
    try {
      const res = await callResolveAndConnectByCode({ code: clean });
      await authStore.reloadProfile();
      await onUpdated();
      setCode('');
      toast.success(
        t('studentProfile.connectedByCodeToast', {
          target: res.targetName || clean.toUpperCase(),
        })
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    if (isDisconnecting) return;
    setIsDisconnecting(true);
    try {
      await callDisconnectIndependentCoach();
      await authStore.reloadProfile();
      await onUpdated();
      setDisconnectOpen(false);
      toast.success(t('studentProfile.disconnectCoachSuccessToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsDisconnecting(false);
    }
  };

  return (
    <Card className="space-y-3 p-4 border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
      <div>
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          {t('studentProfile.connectionCodeTitle')}
        </h3>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          {t('studentProfile.connectionCodeDesc')}
        </p>
      </div>

      <form onSubmit={(e) => void handleConnect(e)} className="space-y-2.5">
        <FormField label={t('studentProfile.connectionCodeInputLabel')}>
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder={t('studentProfile.connectionCodeInputPlaceholder')}
            className="font-mono uppercase tracking-wider"
            maxLength={32}
          />
        </FormField>
        <Button
          type="submit"
          size="sm"
          className="w-full"
          isSubmitting={isConnecting}
          disabled={!code.trim()}
        >
          {t('studentProfile.connectByCodeCta')}
        </Button>
      </form>

      {hasActiveIndependentCoach && (
        <div className="pt-2 border-t border-[var(--border-subtle)]">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full text-[var(--status-danger)]"
            onClick={() => setDisconnectOpen(true)}
          >
            {t('studentProfile.disconnectCoachCta')}
          </Button>
        </div>
      )}

      <ConfirmModal
        open={disconnectOpen}
        onClose={() => setDisconnectOpen(false)}
        onConfirm={() => void handleDisconnect()}
        title={t('studentProfile.disconnectCoachConfirmTitle')}
        description={t('studentProfile.disconnectCoachConfirmDesc')}
        tone="danger"
        isSubmitting={isDisconnecting}
      />
    </Card>
  );
}
