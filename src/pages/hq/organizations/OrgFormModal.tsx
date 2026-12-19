// FILE: src/pages/hq/organizations/OrgFormModal.tsx
import { useEffect, useMemo, useState } from 'react';
import { Button, Modal, type SelectOption, Tabs, toast } from '@/components/ui';
import {
  AppError,
  organizationsHqService,
  slugifyOrgName,
  usersAdminService,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  ORG_STATUSES,
  ORG_TYPES,
  type OrgStatus,
  type OrgType,
  SUBSCRIPTION_PLAN_CODES,
} from '@/lib/types/constants';
import type {
  OrganizationDoc,
  OrgBranding,
  OrgContact,
  OrgEnabledModules,
  OrgFinancialConfig,
} from '@/lib/types/domains/identity';
import { OrgBasicTab, OrgModulesContactTab } from './OrgFormTabs';
import {
  type OrgQuotaFieldsState,
  OrgSubscriptionTab,
} from './OrgSubscriptionTab';
import {
  defaultEnabledModulesForType,
  defaultQuotaWindowDates,
  getPlanQuotaDefaults,
} from './org-ui-helpers';

type OrgModalTab = 'basic' | 'modules' | 'subscription';

export interface OrgFormModalProps {
  open: boolean;
  onClose: () => void;
  organization: OrganizationDoc | null;
  onSaved: () => Promise<void>;
}

export function OrgFormModal({
  open,
  onClose,
  organization,
  onSaved,
}: OrgFormModalProps) {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<OrgModalTab>('basic');
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [slugStatus, setSlugStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken'
  >('idle');
  const [orgType, setOrgType] = useState<OrgType>(ORG_TYPES.INSTITUTION);
  const [status, setStatus] = useState<OrgStatus>(ORG_STATUSES.ACTIVE);
  const [ownerUserId, setOwnerUserId] = useState('');
  const [ownerOptions, setOwnerOptions] = useState<SelectOption[]>([]);
  const [city, setCity] = useState('Aksaray');
  const [district, setDistrict] = useState('');
  const [geoLat, setGeoLat] = useState('');
  const [geoLng, setGeoLng] = useState('');
  const [isDiscoverable, setIsDiscoverable] = useState(true);
  const [shipsNationwide, setShipsNationwide] = useState(false);
  const [antiPoachingEnabled, setAntiPoachingEnabled] = useState(true);
  const [enabledModules, setEnabledModules] = useState<OrgEnabledModules>(() =>
    defaultEnabledModulesForType(ORG_TYPES.INSTITUTION)
  );
  const [branding, setBranding] = useState<OrgBranding>({});
  const [contact, setContact] = useState<OrgContact>({});
  const [financialConfig, setFinancialConfig] = useState<OrgFinancialConfig>({
    billingModel: 'monthly_quota',
    monthlyFee: 0,
    commissionRate: 0,
  });
  const [quota, setQuota] = useState<OrgQuotaFieldsState>(() => {
    const dates = defaultQuotaWindowDates();
    const defaults = getPlanQuotaDefaults(SUBSCRIPTION_PLAN_CODES.INSTITUTION_100);
    return {
      enabled: true,
      planCode: SUBSCRIPTION_PLAN_CODES.INSTITUTION_100,
      status: 'active',
      activeStudentQuota: String(defaults.activeStudentQuota),
      productQuota: String(defaults.productQuota),
      seatQuota: String(defaults.seatQuota),
      aiQuestionQuota: String(defaults.aiQuestionQuota),
      autoRenew: true,
      startsAt: dates.startsAt,
      endsAt: dates.endsAt,
    };
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open || organization) return;
    usersAdminService
      .listUsersPaginated({ limit: 50 })
      .then((res) => {
        setOwnerOptions([
          { value: '', label: t('hqOrganizations.selectOwnerPlaceholder') },
          ...res.items.map((u) => ({
            value: u.uid,
            label: `${u.firstName} ${u.lastName} (${u.email})`,
          })),
        ]);
      })
      .catch(() => {
        setOwnerOptions([]);
      });
  }, [open, organization, t]);

  useEffect(() => {
    if (!open) return;
    setActiveTab('basic');
    setSlugStatus('idle');
    if (organization) {
      setName(organization.name);
      setSlug(organization.slug);
      setSlugEdited(true);
      setOrgType(organization.orgType);
      setStatus(organization.status);
      setOwnerUserId(organization.ownerUserId);
      setCity(organization.city);
      setDistrict(organization.district ?? '');
      setGeoLat(
        organization.geoLat !== null ? String(organization.geoLat) : ''
      );
      setGeoLng(
        organization.geoLng !== null ? String(organization.geoLng) : ''
      );
      setIsDiscoverable(organization.isDiscoverable);
      setShipsNationwide(organization.shipsNationwide);
      setAntiPoachingEnabled(organization.antiPoachingEnabled);
      setEnabledModules({ ...organization.enabledModules });
      setBranding({ ...organization.branding });
      setContact({ ...organization.contact });
      setFinancialConfig({ ...organization.financialConfig });
    } else {
      const dates = defaultQuotaWindowDates();
      const defaults = getPlanQuotaDefaults(
        SUBSCRIPTION_PLAN_CODES.INSTITUTION_100
      );
      setName('');
      setSlug('');
      setSlugEdited(false);
      setOrgType(ORG_TYPES.INSTITUTION);
      setStatus(ORG_STATUSES.ACTIVE);
      setOwnerUserId('');
      setCity('Aksaray');
      setDistrict('');
      setGeoLat('');
      setGeoLng('');
      setIsDiscoverable(true);
      setShipsNationwide(false);
      setAntiPoachingEnabled(true);
      setEnabledModules(defaultEnabledModulesForType(ORG_TYPES.INSTITUTION));
      setBranding({});
      setContact({});
      setFinancialConfig({
        billingModel: 'monthly_quota',
        monthlyFee: 0,
        commissionRate: 0,
      });
      setQuota({
        enabled: true,
        planCode: SUBSCRIPTION_PLAN_CODES.INSTITUTION_100,
        status: 'active',
        activeStudentQuota: String(defaults.activeStudentQuota),
        productQuota: String(defaults.productQuota),
        seatQuota: String(defaults.seatQuota),
        aiQuestionQuota: String(defaults.aiQuestionQuota),
        autoRenew: true,
        startsAt: dates.startsAt,
        endsAt: dates.endsAt,
      });
    }
  }, [open, organization]);

  useEffect(() => {
    if (!open || !slug.trim() || slug.trim().length < 3) {
      setSlugStatus('idle');
      return;
    }
    setSlugStatus('checking');
    const timer = window.setTimeout(() => {
      organizationsHqService
        .checkOrgSlugUnique(slug, organization?.id)
        .then((res) => setSlugStatus(res.available ? 'available' : 'taken'))
        .catch(() => setSlugStatus('idle'));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [open, slug, organization?.id]);

  const tabItems = useMemo(
    () => [
      { key: 'basic' as const, label: t('hqOrganizations.modalTabBasic') },
      { key: 'modules' as const, label: t('hqOrganizations.modalTabModules') },
      {
        key: 'subscription' as const,
        label: t('hqOrganizations.modalTabSubscription'),
      },
    ],
    [t]
  );

  const handleSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const parsedLat = geoLat.trim() ? Number(geoLat) : null;
      const parsedLng = geoLng.trim() ? Number(geoLng) : null;

      if (organization) {
        await organizationsHqService.updateOrganization(organization.id, {
          name,
          slug,
          orgType,
          status,
          city,
          district: district || null,
          geoLat: Number.isFinite(parsedLat) ? parsedLat : null,
          geoLng: Number.isFinite(parsedLng) ? parsedLng : null,
          isDiscoverable,
          shipsNationwide,
          antiPoachingEnabled,
          branding,
          contact,
          enabledModules,
          financialConfig,
        });
        toast.success(t('hqOrganizations.orgUpdatedToast'));
      } else {
        await organizationsHqService.createOrganization({
          name,
          slug,
          orgType,
          status,
          ownerUserId,
          city,
          district: district || null,
          geoLat: Number.isFinite(parsedLat) ? parsedLat : null,
          geoLng: Number.isFinite(parsedLng) ? parsedLng : null,
          isDiscoverable,
          shipsNationwide,
          antiPoachingEnabled,
          branding,
          contact,
          enabledModules,
          financialConfig,
          initialSubscription: quota.enabled
            ? {
                planCode: quota.planCode,
                status: quota.status,
                activeStudentQuota: Number(quota.activeStudentQuota) || 0,
                productQuota: Number(quota.productQuota) || 0,
                seatQuota: Number(quota.seatQuota) || 0,
                aiQuestionQuota: Number(quota.aiQuestionQuota) || 0,
                autoRenew: quota.autoRenew,
                startsAt: quota.startsAt,
                endsAt: quota.endsAt,
              }
            : null,
        });
        toast.success(t('hqOrganizations.orgCreatedToast'));
      }
      onClose();
      await onSaved();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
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
      title={
        organization
          ? t('hqOrganizations.editOrgTitle')
          : t('hqOrganizations.createOrgTitle')
      }
      description={t('hqOrganizations.orgModalDesc')}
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
        <Tabs<OrgModalTab>
          items={tabItems}
          activeKey={activeTab}
          onChange={setActiveTab}
        />

        {activeTab === 'basic' && (
          <OrgBasicTab
            isEditing={Boolean(organization)}
            name={name}
            onNameChange={(val) => {
              setName(val);
              if (!slugEdited && !organization) {
                setSlug(slugifyOrgName(val));
              }
            }}
            slug={slug}
            onSlugChange={(val) => {
              setSlugEdited(true);
              setSlug(slugifyOrgName(val));
            }}
            slugStatus={slugStatus}
            orgType={orgType}
            onOrgTypeChange={(nextType) => {
              setOrgType(nextType);
              if (!organization) {
                setEnabledModules(defaultEnabledModulesForType(nextType));
              }
            }}
            status={status}
            onStatusChange={setStatus}
            ownerUserId={ownerUserId}
            onOwnerUserIdChange={setOwnerUserId}
            ownerUserOptions={ownerOptions}
            city={city}
            onCityChange={setCity}
            district={district}
            onDistrictChange={setDistrict}
            geoLat={geoLat}
            onGeoLatChange={setGeoLat}
            geoLng={geoLng}
            onGeoLngChange={setGeoLng}
            isDiscoverable={isDiscoverable}
            onIsDiscoverableChange={setIsDiscoverable}
            shipsNationwide={shipsNationwide}
            onShipsNationwideChange={setShipsNationwide}
            antiPoachingEnabled={antiPoachingEnabled}
            onAntiPoachingEnabledChange={setAntiPoachingEnabled}
          />
        )}

        {activeTab === 'modules' && (
          <OrgModulesContactTab
            enabledModules={enabledModules}
            onToggleModule={(key, nextVal) =>
              setEnabledModules((prev) => ({ ...prev, [key]: nextVal }))
            }
            branding={branding}
            onBrandingChange={setBranding}
            contact={contact}
            onContactChange={setContact}
          />
        )}

        {activeTab === 'subscription' && (
          <OrgSubscriptionTab
            isEditing={Boolean(organization)}
            quota={quota}
            onQuotaChange={setQuota}
            financialConfig={financialConfig}
            onFinancialChange={setFinancialConfig}
          />
        )}
      </div>
    </Modal>
  );
}
