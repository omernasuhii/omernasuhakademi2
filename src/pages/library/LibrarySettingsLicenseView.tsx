// FILE: src/pages/library/LibrarySettingsLicenseView.tsx
import React, { useEffect, useRef, useState } from 'react';
import { Lock, ShieldCheck, Upload } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  Input,
  Switch,
} from '@/components/ui';
import { useLibraryContext } from '@/components/library/LibraryContextGuard';
import { libraryAdminService } from '@/lib/services/library-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import {
  formatOrgModuleLabel,
  formatStatusLabel,
} from '@/lib/utils/display-labels';

export const LibrarySettingsLicenseView: React.FC = () => {
  const { t } = useI18nStore();
  const { orgId, organization, activeDesksCount, refreshOrganization } =
    useLibraryContext();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState<string>(organization.name);
  const [city, setCity] = useState<string>(organization.city);
  const [district, setDistrict] = useState<string>(organization.district ?? '');
  const [phone, setPhone] = useState<string>(organization.contact?.phone ?? '');
  const [email, setEmail] = useState<string>(organization.contact?.email ?? '');
  const [address, setAddress] = useState<string>(
    organization.contact?.address ?? ''
  );
  const [logoUrl, setLogoUrl] = useState<string | null>(
    organization.branding?.logoUrl ?? null
  );
  const [isDiscoverable, setIsDiscoverable] = useState<boolean>(
    Boolean(organization.isDiscoverable)
  );
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  useEffect(() => {
    setName(organization.name);
    setCity(organization.city);
    setDistrict(organization.district ?? '');
    setPhone(organization.contact?.phone ?? '');
    setEmail(organization.contact?.email ?? '');
    setAddress(organization.contact?.address ?? '');
    setLogoUrl(organization.branding?.logoUrl ?? null);
    setIsDiscoverable(Boolean(organization.isDiscoverable));
  }, [organization]);

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ): Promise<void> => {
    const file = event.target.files?.[0];
    if (!file || submitting) return;
    setSubmitting(true);
    setUploadProgress(0);
    try {
      const uploaded = await libraryAdminService.uploadLibraryShowcaseImage(
        orgId,
        file,
        (pct) => setUploadProgress(pct)
      );
      setLogoUrl(uploaded.publicUrl);
      toast.success(t('libraryAdmin.settings.photoUploadedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleSave = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await libraryAdminService.updateLibrarySafeProfile(orgId, organization, {
        name,
        city,
        district: district || null,
        isDiscoverable,
        branding: {
          logoUrl,
          primaryColor: organization.branding?.primaryColor,
          accentColor: organization.branding?.accentColor,
        },
        contact: {
          phone: phone || undefined,
          email: email || undefined,
          address: address || undefined,
        },
      });
      toast.success(t('libraryAdmin.settings.savedToast'));
      await refreshOrganization();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const enabledModulesEntries = Object.entries(
    organization.enabledModules ?? {}
  );
  const seatQuota =
    organization.license?.maxSeats ??
    organization.license?.maxStudents ??
    100;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <form onSubmit={(e) => void handleSave(e)} className="lg:col-span-2">
        <Card className="space-y-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              {t('libraryAdmin.settings.showcaseTitle')}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {t('libraryAdmin.settings.showcaseDesc')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Upload className="h-5 w-5 text-[var(--text-muted)]" />
              )}
            </div>
            <div className="space-y-1">
              <div className="text-xs font-medium text-[var(--text-primary)]">
                {t('libraryAdmin.settings.photoLabel')}
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                {t('libraryAdmin.settings.photoHint')}
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={submitting}
                onClick={() => fileInputRef.current?.click()}
                leftIcon={<Upload className="h-3.5 w-3.5" />}
              >
                {uploadProgress !== null
                  ? `%${uploadProgress}`
                  : t('libraryAdmin.settings.uploadPhotoCta')}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label={t('libraryAdmin.settings.nameLabel')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <CitySelect
              label={t('libraryAdmin.settings.cityLabel')}
              value={city}
              onChange={(e) => setCity(e.target.value)}
            />
            <Input
              label={t('libraryAdmin.settings.districtLabel')}
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
            />
            <Input
              label={t('libraryAdmin.settings.phoneLabel')}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <Input
              label={t('libraryAdmin.settings.emailLabel')}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <Input
            label={t('libraryAdmin.settings.addressLabel')}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />

          <Switch
            checked={isDiscoverable}
            onChange={(checked) => setIsDiscoverable(checked)}
            label={t('libraryAdmin.settings.discoverableLabel')}
            description={t('libraryAdmin.settings.discoverableDesc')}
          />

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              isSubmitting={submitting}
            >
              {t('common.save')}
            </Button>
          </div>
        </Card>
      </form>

      <div className="space-y-4">
        <Card className="space-y-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
              <Lock className="h-4 w-4 text-[var(--accent-primary)]" />
              {t('libraryAdmin.settings.licenseTitle')}
            </h3>
            <Badge tone="neutral">{t('libraryAdmin.settings.readOnlyBadge')}</Badge>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            {t('libraryAdmin.settings.licenseNotice')}
          </p>

          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between border-b border-[var(--border-subtle)] pb-2">
              <dt className="text-[var(--text-muted)]">
                {t('libraryAdmin.guard.planLabel')}
              </dt>
              <dd className="font-semibold text-[var(--text-primary)]">
                {(organization.license?.planId || 'LIBRARY_PRO').toUpperCase()}
              </dd>
            </div>
            <div className="flex justify-between border-b border-[var(--border-subtle)] pb-2">
              <dt className="text-[var(--text-muted)]">
                {t('libraryAdmin.settings.seatQuotaLabel')}
              </dt>
              <dd className="font-semibold text-[var(--text-primary)]">
                {activeDesksCount} / {seatQuota}
              </dd>
            </div>
            <div className="flex justify-between border-b border-[var(--border-subtle)] pb-2">
              <dt className="text-[var(--text-muted)]">
                {t('common.status')}
              </dt>
              <dd>
                <Badge tone="success">
                  {formatStatusLabel(organization.status)}
                </Badge>
              </dd>
            </div>
          </dl>

          <div className="space-y-2">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-primary)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--status-success)]" />
              {t('libraryAdmin.settings.enabledModulesTitle')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {enabledModulesEntries.map(([modKey, enabled]) => (
                <Badge key={modKey} tone={enabled ? 'success' : 'neutral'}>
                  {formatOrgModuleLabel(modKey)}: {enabled ? 'Açık' : 'Kapalı'}
                </Badge>
              ))}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
