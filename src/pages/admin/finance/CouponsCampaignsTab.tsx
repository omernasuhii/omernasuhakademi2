// FILE: src/pages/admin/finance/CouponsCampaignsTab.tsx
import { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Edit2, Plus, RefreshCw, Tag } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Select,
  toast,
  type ColumnDef,
} from '@/components/ui';
import {
  commerceFinanceAdminService,
  type UpsertCouponInput,
} from '@/lib/services/commerce-finance-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CouponDoc } from '@/lib/types/domains/commerce';
import { CouponFormModal, type CouponFormState } from './CouponFormModal';

const INITIAL_FORM: CouponFormState = {
  code: '',
  name: '',
  discountType: 'percentage',
  discountValue: '15',
  applicableTo: 'all',
  maxUsage: '',
  orgId: '',
  endsAtIso: '',
  isActive: true,
};

export function CouponsCampaignsTab() {
  const { t, formatCurrency, formatDate } = useI18nStore();

  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>(
    'all'
  );
  const [items, setItems] = useState<CouponDoc[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<CouponFormState>(INITIAL_FORM);

  const loadCoupons = useCallback(
    async (
      append = false,
      nextCursor: QueryDocumentSnapshot<DocumentData> | null = null
    ) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await commerceFinanceAdminService.listCouponsAdminPaginated({
          isActive: activeFilter,
          limit: 30,
          cursor: nextCursor,
        });
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        if (append) {
          toast.error(err instanceof Error ? err.message : t('common.error'));
        } else {
          setError(err);
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [activeFilter, t]
  );

  useEffect(() => {
    void loadCoupons(false, null);
  }, [loadCoupons]);

  const openCreateModal = () => {
    setForm(INITIAL_FORM);
    setModalOpen(true);
  };

  const openEditModal = (coupon: CouponDoc) => {
    let endsDateStr = '';
    if (
      coupon.endsAt &&
      typeof (coupon.endsAt as { toDate?: unknown }).toDate === 'function'
    ) {
      endsDateStr = (coupon.endsAt as { toDate: () => Date })
        .toDate()
        .toISOString()
        .slice(0, 10);
    }
    setForm({
      id: coupon.id,
      code: coupon.code,
      name: coupon.name,
      discountType: coupon.discountType === 'fixed' ? 'fixed' : 'percentage',
      discountValue: String(coupon.discountValue),
      applicableTo: coupon.applicableTo || 'all',
      maxUsage: coupon.maxUsage !== null ? String(coupon.maxUsage) : '',
      orgId: coupon.orgId ?? '',
      endsAtIso: endsDateStr,
      isActive: coupon.isActive,
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    const cleanCode = form.code.trim().toUpperCase();
    const numericVal = Number(form.discountValue);
    if (cleanCode.length < 3 || !form.name.trim()) {
      toast.error(t('adminCommerceFinance.couponValidationError'));
      return;
    }
    if (!Number.isFinite(numericVal) || numericVal <= 0) {
      toast.error(t('adminCommerceFinance.couponValueError'));
      return;
    }
    if (form.discountType === 'percentage' && numericVal > 90) {
      toast.error(t('adminCommerceFinance.couponPercentCapError'));
      return;
    }

    const maxUsageNum = form.maxUsage.trim() ? Number(form.maxUsage) : null;
    const payload: UpsertCouponInput = {
      id: form.id,
      orgId: form.orgId.trim() || null,
      code: cleanCode,
      name: form.name.trim(),
      discountType: form.discountType,
      discountValue: numericVal,
      applicableTo: form.applicableTo,
      maxUsage:
        maxUsageNum !== null && Number.isFinite(maxUsageNum) && maxUsageNum > 0
          ? Math.round(maxUsageNum)
          : null,
      endsAtIso: form.endsAtIso ? `${form.endsAtIso}T23:59:59.000Z` : null,
      isActive: form.isActive,
    };

    setSaving(true);
    try {
      await commerceFinanceAdminService.upsertCouponAdmin(payload);
      toast.success(t('adminCommerceFinance.couponSavedToast'));
      setModalOpen(false);
      await loadCoupons(false, null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (coupon: CouponDoc) => {
    setTogglingId(coupon.id);
    try {
      await commerceFinanceAdminService.toggleCouponActiveAdmin(
        coupon,
        !coupon.isActive
      );
      toast.success(t('adminCommerceFinance.couponStatusUpdatedToast'));
      await loadCoupons(false, null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setTogglingId(null);
    }
  };

  const columns: readonly ColumnDef<CouponDoc>[] = [
    {
      key: 'code',
      label: t('adminCommerceFinance.colCouponCode'),
      render: (row) => (
        <div className="space-y-0.5">
          <div className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-[var(--accent-primary)]">
            <Tag className="h-3.5 w-3.5" />
            <span>{row.code}</span>
          </div>
          <div className="text-xs text-[var(--text-secondary)]">{row.name}</div>
        </div>
      ),
    },
    {
      key: 'discountValue',
      label: t('adminCommerceFinance.colDiscount'),
      align: 'right',
      render: (row) => (
        <span className="font-mono font-semibold text-[var(--text-primary)]">
          {row.discountType === 'percentage'
            ? `%${row.discountValue}`
            : formatCurrency(row.discountValue)}
        </span>
      ),
    },
    {
      key: 'applicableTo',
      label: t('adminCommerceFinance.colScope'),
      render: (row) => (
        <div className="space-y-0.5 text-xs">
          <Badge tone="neutral" size="sm">
            {row.applicableTo}
          </Badge>
          {row.orgId && (
            <div className="font-mono text-[11px] text-[var(--text-muted)]">
              {row.orgId}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'currentUsage',
      label: t('adminCommerceFinance.colUsage'),
      align: 'center',
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
          {row.currentUsage} / {row.maxUsage ?? '∞'}
        </span>
      ),
    },
    {
      key: 'isActive',
      label: t('adminCommerceFinance.colStatus'),
      render: (row) => (
        <div className="space-y-0.5">
          <Badge tone={row.isActive ? 'success' : 'neutral'} size="sm" dot>
            {row.isActive ? t('common.active') : t('common.passive')}
          </Badge>
          {row.endsAt && (
            <div className="text-[11px] text-[var(--text-muted)]">
              {formatDate(row.endsAt)}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            isSubmitting={togglingId === row.id}
            onClick={() => void handleToggleActive(row)}
          >
            {row.isActive
              ? t('adminCommerceFinance.deactivateCta')
              : t('adminCommerceFinance.activateCta')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<Edit2 className="h-3.5 w-3.5" />}
            onClick={() => openEditModal(row)}
          >
            {t('common.edit')}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Select
            aria-label={t('common.filter')}
            options={[
              { value: 'all', label: t('common.all') },
              { value: 'active', label: t('common.active') },
              { value: 'inactive', label: t('common.passive') },
            ]}
            value={activeFilter}
            onChange={(e) =>
              setActiveFilter(e.target.value as 'all' | 'active' | 'inactive')
            }
            containerClassName="min-w-[160px]"
          />

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              loading={loading}
              onClick={() => void loadCoupons(false, null)}
            >
              {t('common.refresh')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={openCreateModal}
            >
              {t('adminCommerceFinance.newCouponCta')}
            </Button>
          </div>
        </div>
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={items.length === 0}
        skeletonVariant="table"
        emptyTitle={t('adminCommerceFinance.emptyCouponsTitle')}
        emptyDescription={t('adminCommerceFinance.emptyCouponsDesc')}
        emptyActionLabel={t('adminCommerceFinance.newCouponCta')}
        onEmptyAction={openCreateModal}
        onRetry={() => void loadCoupons(false, null)}
      >
        <DataTable
          columns={columns}
          data={items}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => void loadCoupons(true, cursor)}
        />
      </DataStateBoundary>

      <CouponFormModal
        open={modalOpen}
        saving={saving}
        form={form}
        onChange={setForm}
        onClose={() => setModalOpen(false)}
        onSave={() => void handleSave()}
      />
    </div>
  );
}
