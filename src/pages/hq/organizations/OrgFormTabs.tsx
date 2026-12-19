// FILE: src/pages/hq/organizations/OrgFormTabs.tsx
import { CheckCircle2, XCircle } from 'lucide-react';
import {
  Badge,
  CitySelect,
  Input,
  Select,
  type SelectOption,
  Switch,
} from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { OrgStatus, OrgType } from '@/lib/types/constants';
import type {
  OrgBranding,
  OrgContact,
  OrgEnabledModules,
} from '@/lib/types/domains/identity';
import {
  getOrgStatusOptions,
  getOrgTypeOptions,
  ORG_MODULE_FLAGS,
} from './org-ui-helpers';

export interface OrgBasicTabProps {
  isEditing: boolean;
  name: string;
  onNameChange: (val: string) => void;
  slug: string;
  onSlugChange: (val: string) => void;
  slugStatus: 'idle' | 'checking' | 'available' | 'taken';
  orgType: OrgType;
  onOrgTypeChange: (val: OrgType) => void;
  status: OrgStatus;
  onStatusChange: (val: OrgStatus) => void;
  ownerUserId: string;
  onOwnerUserIdChange: (val: string) => void;
  ownerUserOptions: readonly SelectOption[];
  city: string;
  onCityChange: (val: string) => void;
  district: string;
  onDistrictChange: (val: string) => void;
  geoLat: string;
  onGeoLatChange: (val: string) => void;
  geoLng: string;
  onGeoLngChange: (val: string) => void;
  isDiscoverable: boolean;
  onIsDiscoverableChange: (val: boolean) => void;
  shipsNationwide: boolean;
  onShipsNationwideChange: (val: boolean) => void;
  antiPoachingEnabled: boolean;
  onAntiPoachingEnabledChange: (val: boolean) => void;
}

export function OrgBasicTab(props: OrgBasicTabProps) {
  const { t } = useI18nStore();
  const typeOptions = getOrgTypeOptions(t, false);
  const statusOptions = getOrgStatusOptions(t, false);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input
          label={t('hqOrganizations.fieldNameLabel')}
          required
          value={props.name}
          onChange={(e) => props.onNameChange(e.target.value)}
        />
        <div className="space-y-1">
          <Input
            label={t('hqOrganizations.fieldSlugLabel')}
            required
            value={props.slug}
            onChange={(e) => props.onSlugChange(e.target.value)}
          />
          {props.slugStatus !== 'idle' && (
            <div className="flex items-center gap-1 text-[length:var(--text-xs)]">
              {props.slugStatus === 'checking' && (
                <span className="text-[var(--text-muted)]">
                  {t('hqOrganizations.slugChecking')}
                </span>
              )}
              {props.slugStatus === 'available' && (
                <Badge tone="success" size="sm">
                  <CheckCircle2 className="h-3 w-3 mr-1" aria-hidden="true" />
                  {t('hqOrganizations.slugAvailable')}
                </Badge>
              )}
              {props.slugStatus === 'taken' && (
                <Badge tone="danger" size="sm">
                  <XCircle className="h-3 w-3 mr-1" aria-hidden="true" />
                  {t('hqOrganizations.slugTaken')}
                </Badge>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Select
          label={t('hqOrganizations.fieldOrgTypeLabel')}
          options={typeOptions}
          value={props.orgType}
          onChange={(e) => props.onOrgTypeChange(e.target.value as OrgType)}
        />
        <Select
          label={t('common.status')}
          options={statusOptions}
          value={props.status}
          onChange={(e) => props.onStatusChange(e.target.value as OrgStatus)}
        />
      </div>

      {!props.isEditing && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label={t('hqOrganizations.fieldOwnerPickerLabel')}
            options={props.ownerUserOptions}
            value={
              props.ownerUserOptions.some((o) => o.value === props.ownerUserId)
                ? props.ownerUserId
                : ''
            }
            onChange={(e) => {
              if (e.target.value) props.onOwnerUserIdChange(e.target.value);
            }}
          />
          <Input
            label={t('hqOrganizations.fieldOwnerUidLabel')}
            required
            placeholder="uid..."
            value={props.ownerUserId}
            onChange={(e) => props.onOwnerUserIdChange(e.target.value)}
          />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <CitySelect
          label={t('hqOrganizations.fieldCityLabel')}
          value={props.city}
          onChange={(e) => props.onCityChange(e.target.value)}
          required
        />
        <Input
          label={t('hqOrganizations.fieldDistrictLabel')}
          value={props.district}
          onChange={(e) => props.onDistrictChange(e.target.value)}
        />
        <Input
          type="number"
          step="any"
          label={t('hqOrganizations.fieldGeoLatLabel')}
          value={props.geoLat}
          onChange={(e) => props.onGeoLatChange(e.target.value)}
        />
        <Input
          type="number"
          step="any"
          label={t('hqOrganizations.fieldGeoLngLabel')}
          value={props.geoLng}
          onChange={(e) => props.onGeoLngChange(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <Switch
          label={t('hqOrganizations.fieldIsDiscoverableLabel')}
          checked={props.isDiscoverable}
          onChange={props.onIsDiscoverableChange}
        />
        <Switch
          label={t('hqOrganizations.fieldShipsNationwideLabel')}
          checked={props.shipsNationwide}
          onChange={props.onShipsNationwideChange}
        />
        <Switch
          label={t('hqOrganizations.fieldAntiPoachingLabel')}
          checked={props.antiPoachingEnabled}
          onChange={props.onAntiPoachingEnabledChange}
        />
      </div>
    </div>
  );
}

export interface OrgModulesContactTabProps {
  enabledModules: OrgEnabledModules;
  onToggleModule: (key: string, nextVal: boolean) => void;
  branding: OrgBranding;
  onBrandingChange: (next: OrgBranding) => void;
  contact: OrgContact;
  onContactChange: (next: OrgContact) => void;
}

export function OrgModulesContactTab({
  enabledModules,
  onToggleModule,
  branding,
  onBrandingChange,
  contact,
  onContactChange,
}: OrgModulesContactTabProps) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
          {t('hqOrganizations.enabledModulesTitle')}
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {ORG_MODULE_FLAGS.map((mod) => (
            <div
              key={mod.key}
              className="p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            >
              <Switch
                label={t(mod.labelKey)}
                checked={Boolean(enabledModules[mod.key])}
                onChange={(val) => onToggleModule(mod.key, val)}
              />
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-[var(--border-subtle)] pt-3">
        <Input
          label={t('hqOrganizations.fieldLogoUrlLabel')}
          placeholder="https://..."
          value={branding.logoUrl ?? ''}
          onChange={(e) =>
            onBrandingChange({ ...branding, logoUrl: e.target.value || null })
          }
        />
        <Input
          label={t('hqOrganizations.fieldContactPhoneLabel')}
          value={contact.phone ?? ''}
          onChange={(e) =>
            onContactChange({ ...contact, phone: e.target.value })
          }
        />
        <Input
          label={t('hqOrganizations.fieldContactEmailLabel')}
          value={contact.email ?? ''}
          onChange={(e) =>
            onContactChange({ ...contact, email: e.target.value })
          }
        />
        <Input
          label={t('hqOrganizations.fieldContactAddressLabel')}
          value={contact.address ?? ''}
          onChange={(e) =>
            onContactChange({ ...contact, address: e.target.value })
          }
        />
        <Input
          label={t('hqOrganizations.fieldTaxOfficeLabel')}
          value={contact.taxOffice ?? ''}
          onChange={(e) =>
            onContactChange({ ...contact, taxOffice: e.target.value })
          }
        />
        <Input
          label={t('hqOrganizations.fieldTaxNumberLabel')}
          value={contact.taxNumber ?? ''}
          onChange={(e) =>
            onContactChange({ ...contact, taxNumber: e.target.value })
          }
        />
      </div>
    </div>
  );
}
