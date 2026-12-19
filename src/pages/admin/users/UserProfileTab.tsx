// FILE: src/pages/admin/users/UserProfileTab.tsx
import { useMemo } from 'react';
import { Badge, Button, CitySelect, Input, Select, Switch } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { UserStatus } from '@/lib/types/constants';
import type { OrganizationDoc, UserDoc } from '@/lib/types/domains/identity';
import { getUserStatusOptions } from './users-ui-helpers';

export interface UserProfileTabProps {
  user: UserDoc;
  organizations: readonly OrganizationDoc[];
  orgMap: ReadonlyMap<string, OrganizationDoc>;
  firstName: string;
  onFirstNameChange: (val: string) => void;
  lastName: string;
  onLastNameChange: (val: string) => void;
  phone: string;
  onPhoneChange: (val: string) => void;
  city: string;
  onCityChange: (val: string) => void;
  district: string;
  onDistrictChange: (val: string) => void;
  status: UserStatus;
  onStatusChange: (val: UserStatus) => void;
  isDemo: boolean;
  onIsDemoChange: (val: boolean) => void;
  demoExpiresDate: string;
  onDemoExpiresDateChange: (val: string) => void;
  defaultOrgId: string;
  onDefaultOrgIdChange: (val: string) => void;
  isSaving: boolean;
  onSave: () => void;
}

export function UserProfileTab({
  user,
  organizations,
  orgMap,
  firstName,
  onFirstNameChange,
  lastName,
  onLastNameChange,
  phone,
  onPhoneChange,
  city,
  onCityChange,
  district,
  onDistrictChange,
  status,
  onStatusChange,
  isDemo,
  onIsDemoChange,
  demoExpiresDate,
  onDemoExpiresDateChange,
  defaultOrgId,
  onDefaultOrgIdChange,
  isSaving,
  onSave,
}: UserProfileTabProps) {
  const { t } = useI18nStore();
  const statusOptions = useMemo(() => getUserStatusOptions(t, false), [t]);
  const orgSelectOptions = useMemo(
    () => [
      { value: '', label: t('adminUsers.noDefaultOrgOption') },
      ...organizations.map((o) => ({ value: o.id, label: o.name })),
    ],
    [organizations, t]
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input
          label={t('adminUsers.fieldFirstNameLabel')}
          value={firstName}
          onChange={(e) => onFirstNameChange(e.target.value)}
        />
        <Input
          label={t('adminUsers.fieldLastNameLabel')}
          value={lastName}
          onChange={(e) => onLastNameChange(e.target.value)}
        />
        <Input
          label={t('adminUsers.fieldPhoneLabel')}
          value={phone}
          onChange={(e) => onPhoneChange(e.target.value)}
        />
        <Select
          label={t('common.status')}
          options={statusOptions}
          value={status}
          onChange={(e) => onStatusChange(e.target.value as UserStatus)}
        />
        <CitySelect
          label={t('adminUsers.fieldCityLabel')}
          value={city}
          onChange={(e) => onCityChange(e.target.value)}
        />
        <Input
          label={t('adminUsers.fieldDistrictLabel')}
          value={district}
          onChange={(e) => onDistrictChange(e.target.value)}
        />
      </div>

      <Select
        label={t('adminUsers.fieldDefaultOrgLabel')}
        options={orgSelectOptions}
        value={defaultOrgId}
        onChange={(e) => onDefaultOrgIdChange(e.target.value)}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <Switch
          label={t('adminUsers.fieldIsDemoLabel')}
          checked={isDemo}
          onChange={onIsDemoChange}
        />
        {isDemo && (
          <Input
            type="date"
            label={t('adminUsers.fieldDemoExpiresLabel')}
            value={demoExpiresDate}
            onChange={(e) => onDemoExpiresDateChange(e.target.value)}
          />
        )}
      </div>

      <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] space-y-1.5">
        <div className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
          {t('adminUsers.activeBindingsSummary')}
        </div>
        <div className="flex flex-wrap gap-2 text-[length:var(--text-xs)]">
          <Badge tone={user.activeCourseOrgId ? 'info' : 'neutral'} size="sm">
            {t('adminUsers.activeCourseOrgLabel')}:{' '}
            {user.activeCourseOrgId
              ? orgMap.get(user.activeCourseOrgId)?.name ??
                user.activeCourseOrgId
              : '—'}
          </Badge>
          <Badge tone={user.activeCoachId ? 'success' : 'neutral'} size="sm">
            {t('adminUsers.activeCoachLabel')}: {user.activeCoachId ?? '—'}
          </Badge>
        </div>
      </div>

      <div className="flex justify-end">
        <Button variant="primary" isSubmitting={isSaving} onClick={onSave}>
          {t('common.save')}
        </Button>
      </div>
    </div>
  );
}
