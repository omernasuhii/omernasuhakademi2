// FILE: src/pages/store/StoreFinanceCriticalSettingsView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle2,
  PackagePlus,
  UploadCloud,
} from 'lucide-react';
import { useStoreContext } from '@/components/commerce/StoreContextGuard';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  SkeletonLoader,
  Switch,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { storeAdminService } from '@/lib/services/store-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  PayoutAccrualDoc,
  StoreProductDoc,
  SubscriptionDoc,
} from '@/lib/types/domains/commerce';
import type { RiskAlertDoc } from '@/lib/types/domains/system';
import {
  calculateRoyaltyTotals,
  formatOrderCurrency,
  isCriticalStock,
} from '@/lib/utils/commerce-calc';
import { formatPlanCodeLabel } from '@/lib/utils/display-labels';

export const StorePayoutsView: React.FC = () => {
  const { orgId, organization } = useStoreContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accruals, setAccruals] = useState<PayoutAccrualDoc[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionDoc[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [accList, subList] = await Promise.all([
        storeAdminService.listStorePayoutAccruals(orgId).catch(() => []),
        storeAdminService.listStoreSubscriptions(orgId).catch(() => []),
      ]);
      setAccruals(accList);
      setSubscriptions(subList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('storeAdmin.payouts.loadError')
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
        title={t('storeAdmin.payouts.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const summary = calculateRoyaltyTotals(accruals);
  const activeSub = subscriptions.find((s) => s.status === 'active') ?? subscriptions[0];

  const columns: ColumnDef<PayoutAccrualDoc>[] = [
    {
      key: 'source',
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
      key: 'gross',
      label: t('publisher.royalties.colGross'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums text-[var(--text-primary)]">
          {formatOrderCurrency(row.grossAmount)}
        </span>
      ),
    },
    {
      key: 'commission',
      label: t('storeAdmin.payouts.colCommission'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums text-[var(--text-muted)]">
          -{formatOrderCurrency(row.platformCommission)}
        </span>
      ),
    },
    {
      key: 'net',
      label: t('publisher.royalties.colNet'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
          {formatOrderCurrency(row.netPayableAmount)}
        </span>
      ),
    },
    {
      key: 'status',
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
            <span>{t('storeAdmin.payouts.kpiPendingNet')}</span>
            <Banknote className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {formatOrderCurrency(summary.pendingNet)}
          </div>
        </Card>
        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('storeAdmin.payouts.kpiPaidNet')}</span>
            <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {formatOrderCurrency(summary.paidNet)}
          </div>
        </Card>
        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('storeAdmin.payouts.kpiPlanInfo')}</span>
            <Building2 className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
            {formatPlanCodeLabel(
              activeSub?.planCode ||
                organization.license?.planId ||
                'store_standard'
            )}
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
            {t('storeAdmin.payouts.tableTitle')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('storeAdmin.payouts.tableDesc')}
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
            title={t('storeAdmin.payouts.emptyTitle')}
            description={t('storeAdmin.payouts.emptyDesc')}
          />
        )}
      </Card>
    </div>
  );
};

export const StoreCriticalStockView: React.FC = () => {
  const { orgId } = useStoreContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [products, setProducts] = useState<StoreProductDoc[]>([]);
  const [alerts, setAlerts] = useState<RiskAlertDoc[]>([]);
  const [restockProduct, setRestockProduct] = useState<StoreProductDoc | null>(
    null
  );
  const [restockQty, setRestockQty] = useState('25');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [prodList, alertList] = await Promise.all([
        storeAdminService.listStoreProducts(orgId),
        storeAdminService.listCriticalStockAlerts(orgId).catch(() => []),
      ]);
      setProducts(
        prodList.filter((p) =>
          isCriticalStock(p.stockQuantity, p.criticalStockThreshold)
        )
      );
      setAlerts(alertList.filter((a) => a.status !== 'resolved'));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('storeAdmin.critical.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRestock = async () => {
    if (!restockProduct) return;
    setSaving(true);
    try {
      await storeAdminService.adjustProductStock(
        restockProduct.id,
        orgId,
        Number(restockQty) || 0
      );
      toast.success(t('storeAdmin.critical.restockedToast'));
      setRestockProduct(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  const handleResolveAlert = async (alertId: string) => {
    try {
      await storeAdminService.resolveRiskAlert(alertId, orgId);
      toast.success(t('storeAdmin.critical.alertResolvedToast'));
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    }
  };

  if (loading) return <SkeletonLoader variant="table" count={3} />;
  if (error) {
    return (
      <ErrorState
        error={error}
        title={t('storeAdmin.critical.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const columns: ColumnDef<StoreProductDoc>[] = [
    {
      key: 'title',
      label: t('storeAdmin.inventory.colProduct'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.title}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.sku ? `SKU: ${row.sku}` : t(`storeAdmin.category.${row.category}`)}
          </div>
        </div>
      ),
    },
    {
      key: 'stock',
      label: t('storeAdmin.inventory.colStock'),
      align: 'right',
      render: (row) => (
        <Badge
          tone={row.stockQuantity === 0 ? 'danger' : 'warning'}
          size="sm"
        >
          <span className="font-mono tabular-nums">
            {row.stockQuantity} / {row.criticalStockThreshold}
          </span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('storeAdmin.orders.colActions'),
      align: 'right',
      render: (row) => (
        <Button
          size="sm"
          variant="primary"
          leftIcon={<PackagePlus className="h-3.5 w-3.5" />}
          onClick={() => {
            setRestockProduct(row);
            setRestockQty(String(Math.max(20, row.criticalStockThreshold * 3)));
          }}
        >
          {t('storeAdmin.critical.restockCta')}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {alerts.length > 0 && (
        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <AlertTriangle className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />
            <span>
              {t('storeAdmin.critical.activeAlertsTitle', {
                count: alerts.length,
              })}
            </span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {alerts.map((al) => (
              <div
                key={al.id}
                className="flex items-center justify-between gap-3 py-2 text-xs"
              >
                <div>
                  <div className="font-medium text-[var(--text-primary)]">
                    {al.title}
                  </div>
                  <div className="text-[var(--text-muted)]">
                    {al.summary}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void handleResolveAlert(al.id)}
                >
                  {t('storeAdmin.critical.resolveAlertCta')}
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t('storeAdmin.critical.title')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('storeAdmin.critical.subtitle')}
          </p>
        </div>

        {products.length > 0 ? (
          <DataTable
            columns={columns}
            data={products}
            getRowKey={(row) => row.id}
          />
        ) : (
          <EmptyState
            title={t('storeAdmin.critical.emptyTitle')}
            description={t('storeAdmin.critical.emptyDesc')}
          />
        )}
      </Card>

      <Modal
        open={Boolean(restockProduct)}
        onClose={() => !saving && setRestockProduct(null)}
        title={restockProduct?.title ?? t('storeAdmin.critical.restockCta')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={saving}
              onClick={() => setRestockProduct(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={saving}
              onClick={() => void handleRestock()}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <Input
          label={t('storeAdmin.critical.newStockLabel')}
          type="number"
          min="0"
          step="1"
          value={restockQty}
          onChange={(e) => setRestockQty(e.target.value)}
        />
      </Modal>
    </div>
  );
};

export const StoreProfileSettingsView: React.FC = () => {
  const { orgId, organization, refreshOrganization } = useStoreContext();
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
  const [shipsNationwide, setShipsNationwide] = useState(
    Boolean(organization.shipsNationwide)
  );
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const uploaded = await storeAdminService.uploadStoreMedia(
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
      await storeAdminService.updateStoreProfileSafe({
        orgId,
        name,
        city,
        district,
        isDiscoverable,
        shipsNationwide,
        branding: { logoUrl, primaryColor },
        contact: { phone, email, address, taxOffice, taxNumber },
      });
      toast.success(t('storeAdmin.settings.savedToast'));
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
            {t('storeAdmin.settings.title')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('storeAdmin.settings.subtitle')}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t('storeAdmin.settings.nameLabel')}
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

        <div className="space-y-3 pt-1">
          <Switch
            label={t('storeAdmin.settings.discoverableLabel')}
            description={t('storeAdmin.settings.discoverableDesc')}
            checked={isDiscoverable}
            onChange={setIsDiscoverable}
          />
          <Switch
            label={t('storeAdmin.settings.shipsNationwideLabel')}
            description={t('storeAdmin.settings.shipsNationwideDesc')}
            checked={shipsNationwide}
            onChange={setShipsNationwide}
          />
        </div>

        <div className="flex justify-end pt-2">
          <Button type="submit" variant="primary" loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      </Card>
    </form>
  );
};
