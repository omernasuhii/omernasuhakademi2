// FILE: src/pages/publisher/PublisherRoyaltiesSettingsView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { Banknote, Building2, CheckCircle2, UploadCloud } from 'lucide-react';
import { usePublisherContext } from '@/components/commerce/PublisherContextGuard';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  SkeletonLoader,
  Switch,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { publisherService } from '@/lib/services/publisher.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { PayoutAccrualDoc } from '@/lib/types/domains/commerce';
import type { PublisherQuestionDoc } from '@/lib/types/domains/institution-publisher';
import {
  calculateRoyaltyTotals,
  formatOrderCurrency,
} from '@/lib/utils/commerce-calc';

export const PublisherRoyaltiesView: React.FC = () => {
  const { orgId, organization } = usePublisherContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accruals, setAccruals] = useState<PayoutAccrualDoc[]>([]);
  const [questions, setQuestions] = useState<PublisherQuestionDoc[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [accrualList, qList] = await Promise.all([
        publisherService.listPayoutAccruals(orgId).catch(() => []),
        publisherService.listQuestions(orgId, { limit: 100 }),
      ]);
      setAccruals(accrualList);
      setQuestions(qList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('publisher.royalties.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (loading) return <SkeletonLoader variant="card" count={3} />;
  if (error) {
    return (
      <ErrorState
        error={error}
        title={t('publisher.royalties.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const summary = calculateRoyaltyTotals(accruals);
  const approvedRoyaltyPool = questions
    .filter((q) => q.reviewStatus === 'approved')
    .reduce((sum, q) => sum + (q.royaltyAmount || 0), 0);

  const columns: ColumnDef<PayoutAccrualDoc>[] = [
    {
      key: 'sourceType',
      label: t('publisher.royalties.colSource'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.sourceType}
          </div>
          <div className="text-xs font-mono text-[var(--text-muted)]">
            {row.sourceId}
          </div>
        </div>
      ),
    },
    {
      key: 'grossAmount',
      label: t('publisher.royalties.colGross'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums text-[var(--text-primary)]">
          {formatOrderCurrency(row.grossAmount)}
        </span>
      ),
    },
    {
      key: 'netPayableAmount',
      label: t('publisher.royalties.colNet'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
          {formatOrderCurrency(row.netPayableAmount)}
        </span>
      ),
    },
    {
      key: 'payoutStatus',
      label: t('publisher.royalties.colStatus'),
      render: (row) => (
        <Badge
          tone={
            row.payoutStatus === 'paid' || row.payoutStatus === 'settled'
              ? 'success'
              : 'warning'
          }
          size="sm"
        >
          {row.payoutStatus}
        </Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('publisher.royalties.kpiApprovedQuestionValue')}</span>
            <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {formatOrderCurrency(approvedRoyaltyPool)}
          </div>
        </Card>
        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('publisher.royalties.kpiPendingAccrual')}</span>
            <Banknote className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {formatOrderCurrency(summary.pendingNet)}
          </div>
        </Card>
        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('publisher.royalties.kpiPaidTotal')}</span>
            <Building2 className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {formatOrderCurrency(summary.paidNet)}
          </div>
          <div className="mt-1 text-xs font-mono text-[var(--text-muted)] truncate">
            {organization.financialConfig?.payoutIban ||
              t('publisher.royalties.noIbanLabel')}
          </div>
        </Card>
      </div>

      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t('publisher.royalties.tableTitle')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('publisher.royalties.tableDesc')}
          </p>
        </div>

        {accruals.length > 0 ? (
          <DataTable
            columns={columns}
            data={accruals}
            getRowKey={(row) => row.id}
          />
        ) : (
          <EmptyState
            title={t('publisher.royalties.emptyTitle')}
            description={t('publisher.royalties.emptyDesc')}
          />
        )}
      </Card>
    </div>
  );
};

export const PublisherProfileSettingsView: React.FC = () => {
  const { orgId, organization, refreshOrganization } = usePublisherContext();
  const { t } = useI18nStore();

  const [name, setName] = useState(organization.name);
  const [city, setCity] = useState(organization.city);
  const [district, setDistrict] = useState(organization.district ?? '');
  const [primaryColor, setPrimaryColor] = useState(
    organization.branding?.primaryColor ?? ''
  );
  const [logoUrl, setLogoUrl] = useState(organization.branding?.logoUrl ?? '');
  const [phone, setPhone] = useState(organization.contact?.phone ?? '');
  const [email, setEmail] = useState(organization.contact?.email ?? '');
  const [address, setAddress] = useState(organization.contact?.address ?? '');
  const [taxOffice, setTaxOffice] = useState(
    organization.contact?.taxOffice ?? ''
  );
  const [taxNumber, setTaxNumber] = useState(
    organization.contact?.taxNumber ?? ''
  );
  const [isDiscoverable, setIsDiscoverable] = useState(
    Boolean(organization.isDiscoverable)
  );
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const uploaded = await publisherService.uploadCatalogOrQuestionImage(
        orgId,
        file,
        'branding'
      );
      setLogoUrl(uploaded.publicUrl);
      toast.success(t('publisher.settings.logoUploadedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await publisherService.updatePublisherProfileSafe({
        orgId,
        name,
        city,
        district,
        isDiscoverable,
        branding: { logoUrl, primaryColor },
        contact: { phone, email, address, taxOffice, taxNumber },
      });
      toast.success(t('publisher.settings.savedToast'));
      await refreshOrganization();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
        <div>
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t('publisher.settings.title')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('publisher.settings.subtitle')}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t('publisher.settings.nameLabel')}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label={t('publisher.settings.primaryColorLabel')}
            value={primaryColor}
            placeholder="#2563EB"
            onChange={(e) => setPrimaryColor(e.target.value)}
          />
          <CitySelect
            label={t('publisher.settings.cityLabel')}
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
          />
          <Input
            label={t('publisher.settings.districtLabel')}
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
          />
          <Input
            label={t('publisher.settings.phoneLabel')}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <Input
            label={t('publisher.settings.emailLabel')}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Input
            label={t('publisher.settings.taxOfficeLabel')}
            value={taxOffice}
            onChange={(e) => setTaxOffice(e.target.value)}
          />
          <Input
            label={t('publisher.settings.taxNumberLabel')}
            value={taxNumber}
            onChange={(e) => setTaxNumber(e.target.value)}
          />
        </div>

        <Input
          label={t('publisher.settings.addressLabel')}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />

        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-[var(--text-primary)]">
              {t('publisher.settings.logoLabel')}
            </div>
            <div className="text-xs text-[var(--text-muted)] truncate">
              {logoUrl || t('publisher.settings.logoHint')}
            </div>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]">
            <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {uploadingLogo
                ? t('common.loading')
                : t('publisher.settings.uploadLogoCta')}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={uploadingLogo}
              onChange={(e) => void handleLogoUpload(e)}
            />
          </label>
        </div>

        <Switch
          label={t('publisher.settings.discoverableLabel')}
          description={t('publisher.settings.discoverableDesc')}
          checked={isDiscoverable}
          onChange={setIsDiscoverable}
        />

        <div className="flex justify-end pt-2">
          <Button type="submit" variant="primary" loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      </Card>
    </form>
  );
};
