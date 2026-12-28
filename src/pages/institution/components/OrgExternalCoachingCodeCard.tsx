// FILE: src/pages/institution/components/OrgExternalCoachingCodeCard.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, RefreshCw, Save } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  FormField,
  Select,
  Switch,
} from '@/components/ui';
import { callGenerateOrUpdateOrgExternalCoachingCode } from '@/lib/services/functions-client.service';
import { institutionService } from '@/lib/services/institution.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import type {
  MembershipDoc,
  OrganizationDoc,
} from '@/lib/types/domains/identity';

export interface OrgExternalCoachingCodeCardProps {
  orgId: string;
  organization: OrganizationDoc;
  onUpdated: () => Promise<void>;
}

export const OrgExternalCoachingCodeCard: React.FC<
  OrgExternalCoachingCodeCardProps
> = ({ orgId, organization, onUpdated }) => {
  const { t } = useI18nStore();

  const [allowExternalSales, setAllowExternalSales] = useState<boolean>(
    Boolean(organization.allowExternalCoachingSales)
  );
  const [defaultCoachId, setDefaultCoachId] = useState<string>(
    organization.externalCoachingDefaultCoachId ?? ''
  );
  const [blockExternalCodes, setBlockExternalCodes] = useState<boolean>(
    Boolean(organization.uiPolicy?.blockExternalCoachingCodes)
  );
  const [currentCode, setCurrentCode] = useState<string>(
    organization.externalCoachingCode ?? ''
  );
  const [staffCoaches, setStaffCoaches] = useState<MembershipDoc[]>([]);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isRegenerating, setIsRegenerating] = useState<boolean>(false);

  useEffect(() => {
    setAllowExternalSales(Boolean(organization.allowExternalCoachingSales));
    setDefaultCoachId(organization.externalCoachingDefaultCoachId ?? '');
    setBlockExternalCodes(
      Boolean(organization.uiPolicy?.blockExternalCoachingCodes)
    );
    setCurrentCode(organization.externalCoachingCode ?? '');
  }, [organization]);

  const loadStaffCoaches = useCallback(async () => {
    try {
      const page = await institutionService.listOrgMembersPaginated(orgId, {
        roleFilter: 'staff',
        limit: 100,
      });
      setStaffCoaches(
        page.items.filter((m) => {
          const role = String(m.roleId);
          return (
            m.status === 'active' &&
            !m.isDeleted &&
            (role === 'coach' ||
              role === 'counselor' ||
              m.secondaryRoleIds?.some(
                (sec) => String(sec) === 'coach' || String(sec) === 'counselor'
              ))
          );
        })
      );
    } catch {
      setStaffCoaches([]);
    }
  }, [orgId]);

  useEffect(() => {
    void loadStaffCoaches();
  }, [loadStaffCoaches]);

  const handleSave = async (regenerateCode: boolean): Promise<void> => {
    if (isSaving || isRegenerating) return;
    if (regenerateCode) {
      setIsRegenerating(true);
    } else {
      setIsSaving(true);
    }

    try {
      const res = await callGenerateOrUpdateOrgExternalCoachingCode({
        orgId,
        allowExternalCoachingSales: allowExternalSales,
        externalCoachingDefaultCoachId: defaultCoachId || null,
        blockExternalCoachingCodes: blockExternalCodes,
        regenerateCode,
      });
      const nextCode = res.externalCoachingCode ?? '';
      setCurrentCode(nextCode);
      toast.success(
        regenerateCode
          ? t('externalCoachingCode.regeneratedToast', {
              code: nextCode,
            })
          : t('externalCoachingCode.savedToast')
      );
      await onUpdated();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('externalCoachingCode.saveError')
      );
    } finally {
      setIsSaving(false);
      setIsRegenerating(false);
    }
  };

  const handleCopyCode = async (): Promise<void> => {
    if (!currentCode) return;
    try {
      await navigator.clipboard.writeText(currentCode);
      toast.success(t('externalCoachingCode.copiedToast'));
    } catch {
      toast.warning(currentCode);
    }
  };

  return (
    <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <KeyRound
            className="h-5 w-5 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {t('externalCoachingCode.cardTitle')}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {t('externalCoachingCode.cardSubtitle')}
            </p>
          </div>
        </div>
        <Badge tone={allowExternalSales ? 'success' : 'neutral'} size="sm">
          {allowExternalSales
            ? t('externalCoachingCode.statusEnabled')
            : t('externalCoachingCode.statusDisabled')}
        </Badge>
      </div>

      {/* Aktif KKOC Kodu Gösterimi */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-xs font-medium text-[var(--text-muted)]">
            {t('externalCoachingCode.activeCodeLabel')}
          </div>
          <div className="mt-1 font-mono text-lg font-bold tracking-wider text-[var(--text-primary)]">
            {currentCode || t('externalCoachingCode.noCodeYet')}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!currentCode}
            leftIcon={<Copy className="h-3.5 w-3.5" />}
            onClick={() => void handleCopyCode()}
          >
            {t('externalCoachingCode.copyCta')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={isRegenerating}
            disabled={isSaving || isRegenerating}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => void handleSave(true)}
          >
            {currentCode
              ? t('externalCoachingCode.regenerateCta')
              : t('externalCoachingCode.generateCta')}
          </Button>
        </div>
      </div>

      {/* Switch'ler ve Varsayılan Koç Seçimi */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
          <Switch
            checked={allowExternalSales}
            onChange={setAllowExternalSales}
            label={t('externalCoachingCode.allowExternalSwitchLabel')}
            description={t('externalCoachingCode.allowExternalSwitchDesc')}
          />
          <div className="border-t border-[var(--border-subtle)] pt-3">
            <Switch
              checked={blockExternalCodes}
              onChange={setBlockExternalCodes}
              label={t('externalCoachingCode.blockExternalSwitchLabel')}
              description={t('externalCoachingCode.blockExternalSwitchDesc')}
            />
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-3">
          <FormField
            label={t('externalCoachingCode.defaultCoachLabel')}
            hint={t('externalCoachingCode.defaultCoachHint')}
          >
            <Select
              value={defaultCoachId}
              onChange={(e) => setDefaultCoachId(e.target.value)}
              options={[
                {
                  value: '',
                  label: t('externalCoachingCode.defaultCoachNoneOption'),
                },
                ...staffCoaches.map((coach) => ({
                  value: coach.userId,
                  label:
                    coach.userSnapshot?.fullName ||
                    coach.userSnapshot?.email ||
                    t('externalCoachingCode.fallbackCoachLabel'),
                })),
              ]}
            />
          </FormField>

          <div className="flex justify-end">
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={isSaving}
              disabled={isSaving || isRegenerating}
              leftIcon={<Save className="h-3.5 w-3.5" />}
              onClick={() => void handleSave(false)}
            >
              {t('externalCoachingCode.saveSettingsCta')}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
};
