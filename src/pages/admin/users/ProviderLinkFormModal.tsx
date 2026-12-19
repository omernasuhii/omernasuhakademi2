// FILE: src/pages/admin/users/ProviderLinkFormModal.tsx
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button, Input, Modal, Select, type SelectOption, toast } from '@/components/ui';
import { AppError, usersAdminService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  BILLING_MODELS,
  type BillingModel,
  CONTEXT_TYPES,
  type ContextType,
  LINK_ACCESS_STATUSES,
  type LinkAccessStatus,
  PROVIDER_ROLES,
  type ProviderRole,
} from '@/lib/types/constants';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import {
  getBillingModelOptions,
  getContextTypeOptions,
  getLinkAccessStatusOptions,
  getProviderRoleOptions,
} from './users-ui-helpers';

export interface ProviderLinkFormModalProps {
  open: boolean;
  onClose: () => void;
  defaultStudentId?: string;
  defaultProviderId?: string;
  organizations: readonly OrganizationDoc[];
  onSaved: () => Promise<void>;
}

export function ProviderLinkFormModal({
  open,
  onClose,
  defaultStudentId = '',
  defaultProviderId = '',
  organizations,
  onSaved,
}: ProviderLinkFormModalProps) {
  const { t } = useI18nStore();
  const [studentId, setStudentId] = useState(defaultStudentId);
  const [providerId, setProviderId] = useState(defaultProviderId);
  const [providerRole, setProviderRole] = useState<ProviderRole>(
    PROVIDER_ROLES.COACH
  );
  const [contextType, setContextType] = useState<ContextType>(
    CONTEXT_TYPES.ORGANIZATION
  );
  const [orgId, setOrgId] = useState('');
  const [billingModel, setBillingModel] = useState<BillingModel>(
    BILLING_MODELS.ORG_SEAT_LICENSE
  );
  const [accessStatus, setAccessStatus] = useState<LinkAccessStatus>(
    LINK_ACCESS_STATUSES.ACTIVE
  );
  const [periodEndDate, setPeriodEndDate] = useState('');
  const [guardError, setGuardError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStudentId(defaultStudentId);
    setProviderId(defaultProviderId);
    setProviderRole(PROVIDER_ROLES.COACH);
    setContextType(CONTEXT_TYPES.ORGANIZATION);
    setOrgId(organizations[0]?.id ?? '');
    setBillingModel(BILLING_MODELS.ORG_SEAT_LICENSE);
    setAccessStatus(LINK_ACCESS_STATUSES.ACTIVE);
    setPeriodEndDate('');
    setGuardError(null);
  }, [open, defaultStudentId, defaultProviderId, organizations]);

  const orgOptions = useMemo<SelectOption[]>(
    () =>
      organizations.map((org) => ({
        value: org.id,
        label: `${org.name} (${org.city})`,
      })),
    [organizations]
  );

  const roleOptions = useMemo(() => getProviderRoleOptions(t), [t]);
  const contextOptions = useMemo(() => getContextTypeOptions(t), [t]);
  const billingOptions = useMemo(() => getBillingModelOptions(t), [t]);
  const statusOptions = useMemo(() => getLinkAccessStatusOptions(t), [t]);

  const handleSave = async () => {
    if (isSubmitting) return;
    setGuardError(null);
    setIsSubmitting(true);
    try {
      await usersAdminService.upsertStudentProviderLinkAdmin({
        studentId: studentId.trim(),
        providerId: providerId.trim(),
        providerRole,
        contextType,
        orgId: contextType === 'organization' ? orgId : null,
        subjectIds: [],
        billingModel,
        accessStatus,
        currentPeriodEnd: periodEndDate ? new Date(periodEndDate) : null,
      });
      toast.success(t('adminUsers.providerLinkSavedToast'));
      onClose();
      await onSaved();
    } catch (err) {
      const msg =
        err instanceof AppError ? err.message : t('errors.unknown_error');
      setGuardError(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={t('adminUsers.createProviderLinkTitle')}
      description={t('adminUsers.createProviderLinkDesc')}
      size="lg"
      footer={
        <>
          <Button variant="outline" disabled={isSubmitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={isSubmitting}
            onClick={() => void handleSave()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {guardError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 rounded-[var(--radius-md)] border border-[var(--status-danger)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] text-[length:var(--text-xs)] font-medium"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{guardError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label={t('adminUsers.fieldStudentUidLabel')}
            placeholder="uid..."
            required
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
          />
          <Input
            label={t('adminUsers.fieldProviderUidLabel')}
            placeholder="uid..."
            required
            value={providerId}
            onChange={(e) => setProviderId(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Select
            label={t('adminUsers.fieldProviderRoleLabel')}
            options={roleOptions}
            value={providerRole}
            onChange={(e) => setProviderRole(e.target.value as ProviderRole)}
          />
          <Select
            label={t('adminUsers.fieldContextTypeLabel')}
            options={contextOptions}
            value={contextType}
            onChange={(e) => setContextType(e.target.value as ContextType)}
          />
          {contextType === 'organization' && (
            <Select
              label={t('adminUsers.fieldOrganizationLabel')}
              options={orgOptions}
              value={orgId}
              onChange={(e) => setOrgId(e.target.value)}
            />
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Select
            label={t('adminUsers.fieldBillingModelLabel')}
            options={billingOptions}
            value={billingModel}
            onChange={(e) => setBillingModel(e.target.value as BillingModel)}
          />
          <Select
            label={t('adminUsers.fieldAccessStatusLabel')}
            options={statusOptions}
            value={accessStatus}
            onChange={(e) =>
              setAccessStatus(e.target.value as LinkAccessStatus)
            }
          />
          <Input
            type="date"
            label={t('adminUsers.fieldPeriodEndLabel')}
            value={periodEndDate}
            onChange={(e) => setPeriodEndDate(e.target.value)}
          />
        </div>
      </div>
    </Modal>
  );
}
