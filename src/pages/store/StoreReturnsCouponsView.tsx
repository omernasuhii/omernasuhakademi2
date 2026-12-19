// FILE: src/pages/store/StoreReturnsCouponsView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Plus, Tag, XCircle } from 'lucide-react';
import { useStoreContext } from '@/components/commerce/StoreContextGuard';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  Select,
  SkeletonLoader,
  Switch,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { storeAdminService } from '@/lib/services/store-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CouponDoc,
  OrderReturnDoc,
  StoreProductDoc,
} from '@/lib/types/domains/commerce';
import {
  calculateDiscountPercent,
  formatOrderCurrency,
} from '@/lib/utils/commerce-calc';

export const StoreReturnsView: React.FC = () => {
  const { orgId } = useStoreContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [returnsList, setReturnsList] = useState<OrderReturnDoc[]>([]);
  const [processingId, setProcessingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await storeAdminService.listOrderReturns(orgId);
      setReturnsList(list);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('storeAdmin.returns.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAction = async (
    ret: OrderReturnDoc,
    nextStatus: 'approved' | 'rejected' | 'refunded'
  ) => {
    setProcessingId(ret.id);
    try {
      await storeAdminService.processOrderReturn(
        ret.id,
        orgId,
        nextStatus,
        ret.refundAmount
      );
      toast.success(t('storeAdmin.returns.updatedToast'));
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setProcessingId(null);
    }
  };

  if (loading) return <SkeletonLoader variant="table" count={4} />;
  if (error) {
    return (
      <ErrorState
        error={error}
        title={t('storeAdmin.returns.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const columns: ColumnDef<OrderReturnDoc>[] = [
    {
      key: 'orderId',
      label: t('storeAdmin.returns.colOrder'),
      render: (row) => (
        <div>
          <div className="font-mono text-xs font-semibold text-[var(--text-primary)]">
            {row.orderId}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.returnType === 'exchange'
              ? t('storeAdmin.returns.typeExchange')
              : t('storeAdmin.returns.typeReturn')}
          </div>
        </div>
      ),
    },
    {
      key: 'reason',
      label: t('storeAdmin.returns.colReason'),
      render: (row) => (
        <span className="text-xs text-[var(--text-secondary)] line-clamp-2 max-w-xs">
          {row.reason}
        </span>
      ),
    },
    {
      key: 'refundAmount',
      label: t('storeAdmin.returns.colAmount'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
          {formatOrderCurrency(row.refundAmount)}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('storeAdmin.returns.colStatus'),
      render: (row) => (
        <Badge
          tone={
            row.status === 'refunded' || row.status === 'approved'
              ? 'success'
              : row.status === 'rejected'
                ? 'danger'
                : 'warning'
          }
          size="sm"
        >
          {t(`storeAdmin.returnStatus.${row.status}`)}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('storeAdmin.orders.colActions'),
      align: 'right',
      render: (row) =>
        row.status === 'requested' ? (
          <div className="inline-flex items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              loading={processingId === row.id}
              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
              onClick={() => void handleAction(row, 'approved')}
            >
              {t('storeAdmin.returns.approveCta')}
            </Button>
            <Button
              size="sm"
              variant="danger"
              loading={processingId === row.id}
              leftIcon={<XCircle className="h-3.5 w-3.5" />}
              onClick={() => void handleAction(row, 'rejected')}
            >
              {t('storeAdmin.returns.rejectCta')}
            </Button>
          </div>
        ) : row.status === 'approved' ? (
          <Button
            size="sm"
            variant="outline"
            loading={processingId === row.id}
            onClick={() => void handleAction(row, 'refunded')}
          >
            {t('storeAdmin.returns.markRefundedCta')}
          </Button>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
  ];

  return (
    <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <div className="mb-4">
        <h3 className="text-base font-semibold text-[var(--text-primary)]">
          {t('storeAdmin.returns.title')}
        </h3>
        <p className="text-xs text-[var(--text-muted)]">
          {t('storeAdmin.returns.subtitle')}
        </p>
      </div>
      {returnsList.length > 0 ? (
        <DataTable
          columns={columns}
          data={returnsList}
          getRowKey={(row) => row.id}
        />
      ) : (
        <EmptyState
          title={t('storeAdmin.returns.emptyTitle')}
          description={t('storeAdmin.returns.emptyDesc')}
        />
      )}
    </Card>
  );
};

export const StoreCouponsView: React.FC = () => {
  const { orgId } = useStoreContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [coupons, setCoupons] = useState<CouponDoc[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>(
    'percentage'
  );
  const [discountValue, setDiscountValue] = useState('15');
  const [maxUsage, setMaxUsage] = useState('100');
  const [endsAtIso, setEndsAtIso] = useState('');
  const [isActive, setIsActive] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await storeAdminService.listStoreCoupons(orgId);
      setCoupons(list);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('storeAdmin.coupons.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await storeAdminService.upsertStoreCoupon({
        orgId,
        code,
        name,
        discountType,
        discountValue: Number(discountValue) || 0,
        maxUsage: maxUsage ? Number(maxUsage) : null,
        endsAtIso: endsAtIso || null,
        isActive,
      });
      toast.success(t('storeAdmin.coupons.savedToast'));
      setModalOpen(false);
      setCode('');
      setName('');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (c: CouponDoc) => {
    try {
      await storeAdminService.toggleStoreCouponActive(c, !c.isActive);
      toast.success(t('storeAdmin.coupons.updatedToast'));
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
        title={t('storeAdmin.coupons.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const columns: ColumnDef<CouponDoc>[] = [
    {
      key: 'code',
      label: t('storeAdmin.coupons.colCode'),
      render: (row) => (
        <div>
          <div className="font-mono font-bold text-[var(--accent-primary)]">
            {row.code}
          </div>
          <div className="text-xs text-[var(--text-muted)]">{row.name}</div>
        </div>
      ),
    },
    {
      key: 'discount',
      label: t('storeAdmin.coupons.colDiscount'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
          {row.discountType === 'percentage' || row.discountType === 'percent'
            ? `%${row.discountValue}`
            : formatOrderCurrency(row.discountValue)}
        </span>
      ),
    },
    {
      key: 'usage',
      label: t('storeAdmin.coupons.colUsage'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums text-xs text-[var(--text-primary)]">
          {row.currentUsage} / {row.maxUsage ?? '∞'}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('storeAdmin.inventory.colStatus'),
      render: (row) => (
        <Badge tone={row.isActive ? 'success' : 'neutral'} size="sm">
          {row.isActive
            ? t('storeAdmin.inventory.statusActive')
            : t('storeAdmin.inventory.statusPassive')}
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
          variant="outline"
          onClick={() => void handleToggle(row)}
        >
          {row.isActive
            ? t('storeAdmin.coupons.deactivateCta')
            : t('storeAdmin.coupons.activateCta')}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              {t('storeAdmin.coupons.title')}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {t('storeAdmin.coupons.subtitle')}
            </p>
          </div>
          <Button
            variant="primary"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setModalOpen(true)}
          >
            {t('storeAdmin.coupons.newCouponCta')}
          </Button>
        </div>

        <div className="mt-5">
          {coupons.length > 0 ? (
            <DataTable
              columns={columns}
              data={coupons}
              getRowKey={(row) => row.id}
            />
          ) : (
            <EmptyState
              title={t('storeAdmin.coupons.emptyTitle')}
              description={t('storeAdmin.coupons.emptyDesc')}
              actionLabel={t('storeAdmin.coupons.newCouponCta')}
              onAction={() => setModalOpen(true)}
            />
          )}
        </div>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={t('storeAdmin.coupons.newCouponCta')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={saving}
              onClick={() => void handleSave()}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('storeAdmin.coupons.codeLabel')}
            required
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="YKS2026"
          />
          <Input
            label={t('storeAdmin.coupons.nameLabel')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label={t('storeAdmin.coupons.typeLabel')}
              value={discountType}
              onChange={(e) =>
                setDiscountType(e.target.value as 'percentage' | 'fixed')
              }
              options={[
                {
                  value: 'percentage',
                  label: t('storeAdmin.coupons.typePercentage'),
                },
                { value: 'fixed', label: t('storeAdmin.coupons.typeFixed') },
              ]}
            />
            <Input
              label={t('storeAdmin.coupons.valueLabel')}
              type="number"
              min="1"
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={t('storeAdmin.coupons.maxUsageLabel')}
              type="number"
              min="1"
              value={maxUsage}
              onChange={(e) => setMaxUsage(e.target.value)}
            />
            <Input
              label={t('storeAdmin.coupons.endsAtLabel')}
              type="date"
              value={endsAtIso}
              onChange={(e) => setEndsAtIso(e.target.value)}
            />
          </div>
          <Switch
            label={t('storeAdmin.inventory.isActiveLabel')}
            checked={isActive}
            onChange={setIsActive}
          />
        </div>
      </Modal>
    </div>
  );
};

export const StoreCampaignsView: React.FC = () => {
  const { orgId } = useStoreContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [products, setProducts] = useState<StoreProductDoc[]>([]);
  const [editing, setEditing] = useState<StoreProductDoc | null>(null);
  const [priceInput, setPriceInput] = useState('');
  const [compareInput, setCompareInput] = useState('');
  const [featuredInput, setFeaturedInput] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await storeAdminService.listStoreProducts(orgId);
      setProducts(list);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('storeAdmin.campaigns.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCampaignEditor = (p: StoreProductDoc) => {
    setEditing(p);
    setPriceInput(String(p.price));
    setCompareInput(p.compareAtPrice ? String(p.compareAtPrice) : '');
    setFeaturedInput(p.isCampaignFeatured);
  };

  const handleSaveCampaign = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await storeAdminService.updateProductCampaign(editing.id, orgId, {
        isCampaignFeatured: featuredInput,
        price: Number(priceInput) || 0,
        compareAtPrice: compareInput ? Number(compareInput) : null,
      });
      toast.success(t('storeAdmin.campaigns.updatedToast'));
      setEditing(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <SkeletonLoader variant="table" count={3} />;
  if (error) {
    return (
      <ErrorState
        error={error}
        title={t('storeAdmin.campaigns.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const columns: ColumnDef<StoreProductDoc>[] = [
    {
      key: 'title',
      label: t('storeAdmin.inventory.colProduct'),
      render: (row) => (
        <span className="font-medium text-[var(--text-primary)]">
          {row.title}
        </span>
      ),
    },
    {
      key: 'pricing',
      label: t('storeAdmin.campaigns.colCampaignPrice'),
      align: 'right',
      render: (row) => {
        const pct = calculateDiscountPercent(row.price, row.compareAtPrice);
        return (
          <div className="font-mono tabular-nums text-right">
            <span className="font-semibold text-[var(--text-primary)]">
              {formatOrderCurrency(row.price)}
            </span>
            {pct > 0 && (
              <span className="ml-2 text-xs text-[var(--status-success)]">
                -%{pct}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'featured',
      label: t('storeAdmin.campaigns.colFeatured'),
      render: (row) => (
        <Badge tone={row.isCampaignFeatured ? 'accent' : 'neutral'} size="sm">
          {row.isCampaignFeatured
            ? t('storeAdmin.campaigns.featuredYes')
            : t('storeAdmin.campaigns.featuredNo')}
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
          variant="outline"
          leftIcon={<Tag className="h-3.5 w-3.5" />}
          onClick={() => openCampaignEditor(row)}
        >
          {t('storeAdmin.campaigns.configureCta')}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t('storeAdmin.campaigns.title')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('storeAdmin.campaigns.subtitle')}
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
            title={t('storeAdmin.inventory.emptyTitle')}
            description={t('storeAdmin.inventory.emptyDesc')}
          />
        )}
      </Card>

      <Modal
        open={Boolean(editing)}
        onClose={() => !saving && setEditing(null)}
        title={editing?.title ?? t('storeAdmin.campaigns.title')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={saving}
              onClick={() => setEditing(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={saving}
              onClick={() => void handleSaveCampaign()}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('storeAdmin.inventory.priceLabel')}
            type="number"
            min="0"
            step="0.01"
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
          />
          <Input
            label={t('storeAdmin.inventory.comparePriceLabel')}
            type="number"
            min="0"
            step="0.01"
            value={compareInput}
            onChange={(e) => setCompareInput(e.target.value)}
          />
          <Switch
            label={t('storeAdmin.inventory.campaignFeaturedLabel')}
            checked={featuredInput}
            onChange={setFeaturedInput}
          />
        </div>
      </Modal>
    </div>
  );
};
