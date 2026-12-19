// FILE: src/components/parent/KvkkConsentGate.tsx
import { useState } from 'react';
import { CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { Badge, Button, Card, toast } from '@/components/ui';
import { callAcceptFamilyKvkkConsent } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { parentContextStore } from '@/lib/stores/parentContextStore';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';

export const KVKK_PARENT_CONSENT_VERSION = 'kvkk_parent_v1';

export interface KvkkConsentGateProps {
  familyLink: FamilyLinkDoc;
  onAccepted?: () => void | Promise<void>;
}

export function KvkkConsentGate({
  familyLink,
  onAccepted,
}: KvkkConsentGateProps) {
  const { t } = useI18nStore();
  const [checked, setChecked] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const studentName =
    familyLink.studentSnapshot?.fullName ||
    `${familyLink.studentSnapshot?.firstName ?? ''} ${familyLink.studentSnapshot?.lastName ?? ''}`.trim() ||
    familyLink.studentUserId;

  const handleAccept = async (): Promise<void> => {
    if (!checked) {
      toast.warning(t('parentKvkk.checkboxRequiredWarning'));
      return;
    }

    setIsSubmitting(true);
    try {
      await callAcceptFamilyKvkkConsent({
        linkId: familyLink.id,
        consentVersion: KVKK_PARENT_CONSENT_VERSION,
      });
      await parentContextStore.refresh();
      toast.success(t('parentKvkk.acceptedSuccessToast'));
      if (onAccepted) {
        await onAccepted();
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="mx-auto max-w-2xl p-6 space-y-5 border border-[var(--border-subtle)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="h-11 w-11 shrink-0 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
              {t('parentKvkk.gateTitle')}
            </h2>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {t('parentKvkk.gateSubtitle', { studentName })}
            </p>
          </div>
        </div>
        <Badge tone="warning" dot>
          {t('parentKvkk.versionBadge', {
            version: KVKK_PARENT_CONSENT_VERSION,
          })}
        </Badge>
      </div>

      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-3">
        <div className="flex items-center gap-2 text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('parentKvkk.scopeHeading')}</span>
        </div>
        <ul className="space-y-2 text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          <li className="flex items-start gap-2">
            <CheckCircle2
              className="h-4 w-4 text-[var(--status-success)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{t('parentKvkk.bulletReadOnlyScope')}</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2
              className="h-4 w-4 text-[var(--status-success)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{t('parentKvkk.bulletNoThirdParty')}</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2
              className="h-4 w-4 text-[var(--status-success)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{t('parentKvkk.bulletRevocableAnytime')}</span>
          </li>
        </ul>
      </div>

      <label
        htmlFor="kvkk-parent-consent-checkbox"
        className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 cursor-pointer hover:border-[var(--accent-primary)] transition-colors"
      >
        <input
          id="kvkk-parent-consent-checkbox"
          type="checkbox"
          checked={checked}
          onChange={(e) => setChecked(e.target.checked)}
          disabled={isSubmitting}
          className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)] cursor-pointer"
        />
        <span className="text-[length:var(--text-sm)] text-[var(--text-primary)] leading-relaxed">
          {t('parentKvkk.checkboxLabel', { studentName })}
        </span>
      </label>

      <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-[var(--border-subtle)]">
        <Button
          type="button"
          onClick={() => void handleAccept()}
          disabled={!checked || isSubmitting}
          isSubmitting={isSubmitting}
          leftIcon={<ShieldCheck className="h-4 w-4" />}
        >
          {t('parentKvkk.approveAndStartCta')}
        </Button>
      </div>
    </Card>
  );
}
