// FILE: src/pages/admin/finance/costs/OtherExpensesSubTab.tsx
import { useMemo, useState } from 'react';
import {
  Coins,
  Pencil,
  Plus,
  ReceiptText,
  Save,
  Trash2,
} from 'lucide-react';
import {
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  Input,
  Modal,
  Select,
  Switch,
  Textarea,
  toast,
} from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  SUPPORTED_CURRENCIES,
  type CurrencyExchangeRates,
  type ExpenseBillingCycle,
  type OtherExpenseCategory,
  type OtherExpenseItem,
  type OtherExpenseSummary,
  type SupportedCurrency,
} from '@/lib/utils/hq-cost-pnl';

export interface OtherExpensesSubTabProps {
  otherSummary: OtherExpenseSummary;
  otherExpenses: OtherExpenseItem[];
  exchangeRates: CurrencyExchangeRates;
  defaultReportCurrency: SupportedCurrency;
  reportCurrency: SupportedCurrency;
  saving: boolean;
  onChangeExchangeRates: (next: CurrencyExchangeRates) => void;
  onChangeDefaultReportCurrency: (next: SupportedCurrency) => void;
  onSaveRates: () => Promise<void>;
  onPersistExpenses: (
    nextExpenses: OtherExpenseItem[],
    successToastKey: string
  ) => Promise<void>;
}

const CATEGORIES: readonly OtherExpenseCategory[] = [
  'hosting',
  'database',
  'payment_gateway',
  'software',
  'marketing',
  'personnel',
  'other',
] as const;

const CYCLES: readonly ExpenseBillingCycle[] = [
  'monthly',
  'yearly',
  'one_time',
] as const;

const CURRENCY_OPTIONS = SUPPORTED_CURRENCIES.map((c) => ({
  value: c,
  label: c,
}));

interface ExpenseFormState {
  id: string | null;
  name: string;
  category: OtherExpenseCategory;
  amount: string;
  currency: SupportedCurrency;
  billingCycle: ExpenseBillingCycle;
  effectiveDate: string;
  notes: string;
  isActive: boolean;
}

const INITIAL_FORM: ExpenseFormState = {
  id: null,
  name: '',
  category: 'hosting',
  amount: '',
  currency: 'USD',
  billingCycle: 'monthly',
  effectiveDate: new Date().toISOString().slice(0, 10),
  notes: '',
  isActive: true,
};

export function OtherExpensesSubTab({
  otherSummary,
  otherExpenses,
  exchangeRates,
  defaultReportCurrency,
  reportCurrency,
  saving,
  onChangeExchangeRates,
  onChangeDefaultReportCurrency,
  onSaveRates,
  onPersistExpenses,
}: OtherExpensesSubTabProps) {
  const { t, formatCurrency } = useI18nStore();

  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ExpenseFormState>(INITIAL_FORM);
  const [deleteTarget, setDeleteTarget] = useState<OtherExpenseItem | null>(
    null
  );

  const categoryOptions = useMemo(
    () =>
      CATEGORIES.map((cat) => ({
        value: cat,
        label: t(`hqCostPnl.cat_${cat}`),
      })),
    [t]
  );

  const cycleOptions = useMemo(
    () =>
      CYCLES.map((cy) => ({
        value: cy,
        label: t(`hqCostPnl.cycle_${cy}`),
      })),
    [t]
  );

  const filteredRows = useMemo(() => {
    if (categoryFilter === 'all') return otherSummary.rows;
    return otherSummary.rows.filter((r) => r.item.category === categoryFilter);
  }, [categoryFilter, otherSummary.rows]);

  const openCreateModal = () => {
    setForm({
      ...INITIAL_FORM,
      effectiveDate: new Date().toISOString().slice(0, 10),
    });
    setModalOpen(true);
  };

  const openEditModal = (item: OtherExpenseItem) => {
    setForm({
      id: item.id,
      name: item.name,
      category: item.category,
      amount: String(item.amount),
      currency: item.currency,
      billingCycle: item.billingCycle,
      effectiveDate: item.effectiveDate ?? new Date().toISOString().slice(0, 10),
      notes: item.notes,
      isActive: item.isActive,
    });
    setModalOpen(true);
  };

  const handleSaveRatesClick = async () => {
    if (
      !Number.isFinite(exchangeRates.USD) ||
      exchangeRates.USD <= 0 ||
      !Number.isFinite(exchangeRates.EUR) ||
      exchangeRates.EUR <= 0
    ) {
      toast.error(t('hqCostPnl.fxValidationError'));
      return;
    }
    await onSaveRates();
  };

  const handleSubmitExpense = async () => {
    const cleanName = form.name.trim();
    const numericAmt = Number(form.amount);
    if (!cleanName || !Number.isFinite(numericAmt) || numericAmt < 0) {
      toast.error(t('hqCostPnl.expenseValidationError'));
      return;
    }

    const nextItem: OtherExpenseItem = {
      id: form.id ?? `exp_${Date.now()}`,
      name: cleanName,
      category: form.category,
      amount: numericAmt,
      currency: form.currency,
      billingCycle: form.billingCycle,
      effectiveDate:
        form.billingCycle === 'one_time' ? form.effectiveDate || null : null,
      notes: form.notes.trim(),
      isActive: form.isActive,
    };

    const nextList = form.id
      ? otherExpenses.map((e) => (e.id === form.id ? nextItem : e))
      : [nextItem, ...otherExpenses];

    await onPersistExpenses(
      nextList,
      form.id ? 'hqCostPnl.expenseUpdatedToast' : 'hqCostPnl.expenseAddedToast'
    );
    setModalOpen(false);
  };

  const handleToggleActive = async (item: OtherExpenseItem, nextActive: boolean) => {
    const nextList = otherExpenses.map((e) =>
      e.id === item.id ? { ...e, isActive: nextActive } : e
    );
    await onPersistExpenses(nextList, 'hqCostPnl.expenseUpdatedToast');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const nextList = otherExpenses.filter((e) => e.id !== deleteTarget.id);
    await onPersistExpenses(nextList, 'hqCostPnl.expenseDeletedToast');
    setDeleteTarget(null);
  };

  return (
    <div className="space-y-5">
      {/* FX Exchange Rates Panel */}
      <Card padding="md">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-start gap-2.5">
            <Coins className="h-5 w-5 text-[var(--accent-primary)] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('hqCostPnl.fxPanelTitle')}
              </h3>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5 max-w-2xl">
                {t('hqCostPnl.fxPanelDesc')}
              </p>
            </div>
          </div>

          <Button
            variant="primary"
            size="sm"
            leftIcon={<Save className="h-3.5 w-3.5" />}
            isSubmitting={saving}
            onClick={() => void handleSaveRatesClick()}
          >
            {t('hqCostPnl.fxSaveCta')}
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
          <Input
            label={t('hqCostPnl.fxUsdRateLabel')}
            type="number"
            step="0.01"
            min="0.01"
            value={String(exchangeRates.USD)}
            onChange={(e) =>
              onChangeExchangeRates({
                ...exchangeRates,
                USD: Number(e.target.value) || 0,
              })
            }
          />
          <Input
            label={t('hqCostPnl.fxEurRateLabel')}
            type="number"
            step="0.01"
            min="0.01"
            value={String(exchangeRates.EUR)}
            onChange={(e) =>
              onChangeExchangeRates({
                ...exchangeRates,
                EUR: Number(e.target.value) || 0,
              })
            }
          />
          <Select
            label={t('hqCostPnl.reportCurrencyLabel')}
            value={defaultReportCurrency}
            onChange={(e) =>
              onChangeDefaultReportCurrency(e.target.value as SupportedCurrency)
            }
            options={CURRENCY_OPTIONS}
          />
        </div>
      </Card>

      {/* Other Expenses CRUD Card */}
      <Card padding="md">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('hqCostPnl.otherExpensesTitle')}
            </h3>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5 max-w-2xl">
              {t('hqCostPnl.otherExpensesDesc')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-52">
              <Select
                aria-label={t('hqCostPnl.colCategory')}
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                options={[
                  { value: 'all', label: t('common.all') },
                  ...categoryOptions,
                ]}
              />
            </div>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={openCreateModal}
            >
              {t('hqCostPnl.addExpenseCta')}
            </Button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-[var(--border-subtle)] text-[length:var(--text-sm)]">
          <span className="text-[var(--text-secondary)]">
            {otherSummary.activeItemsCount} aktif / {otherSummary.totalItemsCount}{' '}
            toplam gider kalemi
          </span>
          <span className="font-mono tabular-nums font-bold text-[var(--status-danger)]">
            {t('hqCostPnl.colPeriodPrice')}:{' '}
            {formatCurrency(otherSummary.totalCostReport, reportCurrency)}
          </span>
        </div>

        {filteredRows.length === 0 ? (
          <div className="py-8">
            <EmptyState
              icon={<ReceiptText className="h-6 w-6" />}
              title={t('hqCostPnl.otherExpensesEmptyTitle')}
              description={t('hqCostPnl.otherExpensesEmptyDesc')}
              actionLabel={t('hqCostPnl.addExpenseCta')}
              onAction={openCreateModal}
            />
          </div>
        ) : (
          <div className="overflow-x-auto mt-3">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                  <th className="py-2 pr-3">{t('hqCostPnl.expenseNameLabel')}</th>
                  <th className="py-2 px-2">{t('hqCostPnl.colCategory')}</th>
                  <th className="py-2 px-2">{t('hqCostPnl.colCycle')}</th>
                  <th className="py-2 px-2 text-right">
                    {t('hqCostPnl.colOriginalPrice')}
                  </th>
                  <th className="py-2 px-2 text-right">
                    {t('hqCostPnl.colPeriodPrice')} ({reportCurrency})
                  </th>
                  <th className="py-2 px-2 text-center">{t('common.status')}</th>
                  <th className="py-2 pl-2 text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="text-[length:var(--text-sm)]">
                {filteredRows.map(({ item, costReport, includedInPeriod }) => (
                  <tr
                    key={item.id}
                    className={`border-b border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]/40 ${
                      !item.isActive ? 'opacity-60' : ''
                    }`}
                  >
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-[var(--text-primary)]">
                        {item.name}
                      </p>
                      {item.notes && (
                        <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate max-w-xs">
                          {item.notes}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-[var(--text-secondary)]">
                      {t(`hqCostPnl.cat_${item.category}`)}
                    </td>
                    <td className="py-2.5 px-2 text-[var(--text-secondary)]">
                      <span>{t(`hqCostPnl.cycle_${item.billingCycle}`)}</span>
                      {item.billingCycle === 'one_time' && item.effectiveDate && (
                        <span className="block text-[length:var(--text-xs)] text-[var(--text-muted)] font-mono">
                          {item.effectiveDate}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {formatCurrency(item.amount, item.currency)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-[var(--status-danger)]">
                      {includedInPeriod
                        ? formatCurrency(costReport, reportCurrency)
                        : '—'}
                    </td>
                    <td className="py-2.5 px-2">
                      <div className="flex justify-center">
                        <Switch
                          checked={item.isActive}
                          disabled={saving}
                          onChange={(checked) =>
                            void handleToggleActive(item, checked)
                          }
                        />
                      </div>
                    </td>
                    <td className="py-2.5 pl-2">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          aria-label={t('common.edit')}
                          onClick={() => openEditModal(item)}
                          className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={t('common.delete')}
                          onClick={() => setDeleteTarget(item)}
                          className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Add / Edit Expense Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={
          form.id
            ? t('hqCostPnl.editExpenseTitle')
            : t('hqCostPnl.newExpenseTitle')
        }
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={saving}
              onClick={() => void handleSubmitExpense()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('hqCostPnl.expenseNameLabel')}
            placeholder={t('hqCostPnl.expenseNamePlaceholder')}
            required
            value={form.name}
            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Select
              label={t('hqCostPnl.expenseCategoryLabel')}
              value={form.category}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  category: e.target.value as OtherExpenseCategory,
                }))
              }
              options={categoryOptions}
            />
            <Select
              label={t('hqCostPnl.expenseCycleLabel')}
              value={form.billingCycle}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  billingCycle: e.target.value as ExpenseBillingCycle,
                }))
              }
              options={cycleOptions}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <Input
                label={t('hqCostPnl.expenseAmountLabel')}
                type="number"
                step="0.01"
                min="0"
                required
                value={form.amount}
                onChange={(e) =>
                  setForm((p) => ({ ...p, amount: e.target.value }))
                }
              />
            </div>
            <Select
              label={t('hqCostPnl.expenseCurrencyLabel')}
              value={form.currency}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  currency: e.target.value as SupportedCurrency,
                }))
              }
              options={CURRENCY_OPTIONS}
            />
          </div>

          {form.billingCycle === 'one_time' && (
            <Input
              label={t('hqCostPnl.expenseEffectiveDateLabel')}
              type="date"
              value={form.effectiveDate}
              onChange={(e) =>
                setForm((p) => ({ ...p, effectiveDate: e.target.value }))
              }
            />
          )}

          <Textarea
            label={t('hqCostPnl.expenseNotesLabel')}
            rows={2}
            value={form.notes}
            onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
          />

          <Switch
            checked={form.isActive}
            onChange={(checked) => setForm((p) => ({ ...p, isActive: checked }))}
            label={t('hqCostPnl.expenseActiveLabel')}
          />
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={t('hqCostPnl.deleteExpenseTitle')}
        description={t('hqCostPnl.deleteExpenseDesc', {
          name: deleteTarget?.name ?? '',
        })}
        confirmLabel={t('common.delete')}
        tone="danger"
        isSubmitting={saving}
      />
    </div>
  );
}
