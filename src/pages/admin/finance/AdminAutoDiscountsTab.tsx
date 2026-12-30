// FILE: src/pages/admin/finance/AdminAutoDiscountsTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  Edit2,
  Percent,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  EmptyState,
  Input,
  Modal,
  Select,
  Switch,
  Textarea,
  toast,
} from '@/components/ui';
import {
  autoDiscountsService,
  evaluateAutoDiscounts,
  type AutoDiscountConditionType,
  type AutoDiscountRule,
  type AutoDiscountScope,
  type AutoDiscountValueType,
} from '@/lib/services/auto-discounts.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

interface AutoDiscountFormState {
  id?: string;
  name: string;
  description: string;
  conditionType: AutoDiscountConditionType;
  thresholdValue: string;
  discountType: AutoDiscountValueType;
  discountValue: string;
  maxDiscountAmount: string;
  applicableTo: AutoDiscountScope;
  stackable: boolean;
  priority: string;
  startsAtIso: string;
  endsAtIso: string;
  isActive: boolean;
}

const INITIAL_FORM: AutoDiscountFormState = {
  name: '',
  description: '',
  conditionType: 'min_cart_amount',
  thresholdValue: '1000',
  discountType: 'percentage',
  discountValue: '10',
  maxDiscountAmount: '',
  applicableTo: 'all',
  stackable: false,
  priority: '10',
  startsAtIso: '',
  endsAtIso: '',
  isActive: true,
};

const CONDITION_LABELS: Record<AutoDiscountConditionType, string> = {
  min_cart_amount: 'Minimum Sepet Tutarı',
  min_item_count: 'Minimum Ürün / Paket Adedi',
  first_order: 'İlk Sipariş Hoş Geldin',
  bundle_pack: 'Çoklu Paket (Bundle)',
};

const SCOPE_LABELS: Record<AutoDiscountScope, string> = {
  all: 'Tüm Ürün & Paketler',
  coaching: 'Koçluk Paketleri',
  course: 'Kurs / Ders Paketleri',
  library: 'Kütüphane & Materyal',
  wallet_topup: 'Cüzdan Yükleme',
};

export function AdminAutoDiscountsTab() {
  const { formatCurrency } = useI18nStore();

  const [rules, setRules] = useState<AutoDiscountRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<AutoDiscountFormState>(INITIAL_FORM);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [ruleToDelete, setRuleToDelete] = useState<AutoDiscountRule | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);

  // Canlı Simülatör
  const [simSubtotal, setSimSubtotal] = useState('1500');
  const [simItems, setSimItems] = useState('2');
  const [simFirstOrder, setSimFirstOrder] = useState(true);
  const [simScope, setSimScope] = useState<AutoDiscountScope>('all');

  const loadRules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await autoDiscountsService.listRules();
      setRules(list);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const simulation = useMemo(
    () =>
      evaluateAutoDiscounts(rules, {
        subtotal: Number(simSubtotal) || 0,
        itemCount: Number(simItems) || 1,
        isFirstOrder: simFirstOrder,
        scope: simScope,
      }),
    [rules, simFirstOrder, simItems, simScope, simSubtotal]
  );

  const openCreate = () => {
    setForm(INITIAL_FORM);
    setModalOpen(true);
  };

  const openEdit = (rule: AutoDiscountRule) => {
    setForm({
      id: rule.id,
      name: rule.name,
      description: rule.description,
      conditionType: rule.conditionType,
      thresholdValue: String(rule.thresholdValue),
      discountType: rule.discountType,
      discountValue: String(rule.discountValue),
      maxDiscountAmount:
        rule.maxDiscountAmount !== null ? String(rule.maxDiscountAmount) : '',
      applicableTo: rule.applicableTo,
      stackable: rule.stackable,
      priority: String(rule.priority),
      startsAtIso: rule.startsAtIso ? rule.startsAtIso.slice(0, 10) : '',
      endsAtIso: rule.endsAtIso ? rule.endsAtIso.slice(0, 10) : '',
      isActive: rule.isActive,
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const next = await autoDiscountsService.upsertRule({
        id: form.id,
        name: form.name,
        description: form.description,
        conditionType: form.conditionType,
        thresholdValue: Number(form.thresholdValue) || 0,
        discountType: form.discountType,
        discountValue: Number(form.discountValue) || 0,
        maxDiscountAmount: form.maxDiscountAmount.trim()
          ? Number(form.maxDiscountAmount)
          : null,
        applicableTo: form.applicableTo,
        stackable: form.stackable,
        priority: Number(form.priority) || 10,
        startsAtIso: form.startsAtIso
          ? `${form.startsAtIso}T00:00:00.000Z`
          : null,
        endsAtIso: form.endsAtIso ? `${form.endsAtIso}T23:59:59.999Z` : null,
        isActive: form.isActive,
      });
      setRules(next);
      setModalOpen(false);
      toast.success(
        form.id
          ? 'Otomatik indirim kuralı güncellendi.'
          : 'Yeni otomatik indirim kuralı oluşturuldu.'
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Kural kaydedilemedi.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (rule: AutoDiscountRule, nextActive: boolean) => {
    setTogglingId(rule.id);
    try {
      const next = await autoDiscountsService.toggleRule(rule.id, nextActive);
      setRules(next);
      toast.success(
        nextActive ? 'Kural aktif edildi.' : 'Kural pasif duruma alındı.'
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Durum güncellenemedi.'
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!ruleToDelete) return;
    setDeleting(true);
    try {
      const next = await autoDiscountsService.deleteRule(ruleToDelete.id);
      setRules(next);
      setRuleToDelete(null);
      toast.success('Otomatik indirim kuralı silindi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kural silinemedi.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
            Otomatik İndirim Kuralları
          </h2>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            Kupon kodu gerektirmeden sepet tutarı, paket adedi veya ilk sipariş
            koşuluna göre otomatik uygulanan kampanya kurallarını yönetin.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            loading={loading}
            onClick={() => void loadRules()}
          >
            Yenile
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={openCreate}
          >
            Yeni Kural Ekle
          </Button>
        </div>
      </div>

      {/* Canlı Sepet Simülatörü */}
      <Card padding="sm" className="space-y-3">
        <div className="flex items-center gap-2 text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
          <Calculator className="h-4 w-4 text-[var(--accent-primary)]" />
          Canlı Sepet İndirim Simülatörü
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <Input
            label="Sepet Tutarı (₺)"
            type="number"
            min="0"
            value={simSubtotal}
            onChange={(e) => setSimSubtotal(e.target.value)}
          />
          <Input
            label="Ürün / Paket Adedi"
            type="number"
            min="1"
            value={simItems}
            onChange={(e) => setSimItems(e.target.value)}
          />
          <Select
            label="Kategori"
            value={simScope}
            onChange={(e) => setSimScope(e.target.value as AutoDiscountScope)}
            options={Object.entries(SCOPE_LABELS).map(([value, label]) => ({
              value,
              label,
            }))}
          />
          <div className="pb-2">
            <Switch
              label="İlk Sipariş"
              checked={simFirstOrder}
              onChange={setSimFirstOrder}
            />
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2.5 text-right">
            <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              İndirim: -{formatCurrency(simulation.totalDiscount)}
            </div>
            <div className="text-[length:var(--text-base)] font-bold font-mono tabular-nums text-[var(--status-success)]">
              {formatCurrency(simulation.finalTotal)}
            </div>
          </div>
        </div>
        {simulation.applied.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            <span>Uygulanan kurallar:</span>
            {simulation.applied.map((item) => (
              <Badge key={item.ruleId} tone="success">
                {item.ruleName} (-{formatCurrency(item.discountAmount)})
              </Badge>
            ))}
          </div>
        )}
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={false}
        onRetry={() => void loadRules()}
      >
        {rules.length === 0 ? (
          <EmptyState
            icon={<Percent className="h-8 w-8" />}
            title="Henüz otomatik indirim kuralı yok"
            description="Sepet tutarı, çoklu paket veya ilk sipariş indirimi tanımlayarak öğrencilere otomatik avantaj sunabilirsiniz."
            actionLabel="İlk Kuralı Oluştur"
            onAction={openCreate}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {rules.map((rule) => (
              <Card key={rule.id} padding="sm" className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={rule.isActive ? 'success' : 'neutral'}>
                        {rule.isActive ? 'Aktif' : 'Pasif'}
                      </Badge>
                      <Badge tone="info">
                        {CONDITION_LABELS[rule.conditionType]}
                      </Badge>
                      <Badge tone="neutral">
                        Öncelik #{rule.priority}
                      </Badge>
                    </div>
                    <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                      {rule.name}
                    </h3>
                    {rule.description && (
                      <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                        {rule.description}
                      </p>
                    )}
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-[length:var(--text-lg)] font-bold font-mono tabular-nums text-[var(--accent-primary)]">
                      {rule.discountType === 'percentage'
                        ? `%${rule.discountValue}`
                        : formatCurrency(rule.discountValue)}
                    </div>
                    {rule.maxDiscountAmount !== null && (
                      <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                        Üst limit: {formatCurrency(rule.maxDiscountAmount)}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                  <span>
                    Kapsam: <strong>{SCOPE_LABELS[rule.applicableTo]}</strong>
                  </span>
                  <span>
                    Eşik:{' '}
                    <strong className="font-mono tabular-nums">
                      {rule.conditionType === 'min_cart_amount' ||
                      rule.conditionType === 'first_order'
                        ? formatCurrency(rule.thresholdValue)
                        : `${rule.thresholdValue} adet`}
                    </strong>
                  </span>
                  <span>
                    Birleştirilebilir:{' '}
                    <strong>{rule.stackable ? 'Evet' : 'Hayır'}</strong>
                  </span>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
                  <Switch
                    label={rule.isActive ? 'Yayında' : 'Durduruldu'}
                    checked={rule.isActive}
                    disabled={togglingId === rule.id}
                    onChange={(checked) => void handleToggle(rule, checked)}
                  />
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                      onClick={() => openEdit(rule)}
                    >
                      Düzenle
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                      onClick={() => setRuleToDelete(rule)}
                    >
                      Sil
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </DataStateBoundary>

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={
          form.id
            ? 'Otomatik İndirim Kuralını Düzenle'
            : 'Yeni Otomatik İndirim Kuralı'
        }
        size="lg"
        footer={
          <>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              İptal
            </Button>
            <Button
              variant="primary"
              isSubmitting={saving}
              onClick={() => void handleSave()}
            >
              Kaydet
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Kural Adı"
            required
            placeholder="Örn: 1.500 TL Üzeri %10 Sepet İndirimi"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
          <Textarea
            label="Açıklama"
            rows={2}
            placeholder="Öğrenci ödeme ekranında görünecek kısa kampanya notu"
            value={form.description}
            onChange={(e) =>
              setForm((f) => ({ ...f, description: e.target.value }))
            }
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Tetikleme Koşulu"
              value={form.conditionType}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  conditionType: e.target.value as AutoDiscountConditionType,
                }))
              }
              options={Object.entries(CONDITION_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
            />
            <Input
              label={
                form.conditionType === 'min_item_count' ||
                form.conditionType === 'bundle_pack'
                  ? 'Minimum Paket Adedi'
                  : 'Minimum Tutar (₺)'
              }
              type="number"
              min="0"
              value={form.thresholdValue}
              onChange={(e) =>
                setForm((f) => ({ ...f, thresholdValue: e.target.value }))
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="İndirim Tipi"
              value={form.discountType}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  discountType: e.target.value as AutoDiscountValueType,
                }))
              }
              options={[
                { value: 'percentage', label: 'Yüzde (%)' },
                { value: 'fixed', label: 'Sabit Tutar (₺)' },
              ]}
            />
            <Input
              label={
                form.discountType === 'percentage'
                  ? 'İndirim Oranı (%)'
                  : 'İndirim Tutarı (₺)'
              }
              type="number"
              min="1"
              value={form.discountValue}
              onChange={(e) =>
                setForm((f) => ({ ...f, discountValue: e.target.value }))
              }
            />
            <Input
              label="Maks. İndirim Üst Limiti (₺)"
              type="number"
              min="0"
              placeholder="Opsiyonel"
              value={form.maxDiscountAmount}
              onChange={(e) =>
                setForm((f) => ({ ...f, maxDiscountAmount: e.target.value }))
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Geçerli Kategori"
              value={form.applicableTo}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  applicableTo: e.target.value as AutoDiscountScope,
                }))
              }
              options={Object.entries(SCOPE_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
            />
            <Input
              label="Uygulama Önceliği (Küçük önce çalışır)"
              type="number"
              min="1"
              value={form.priority}
              onChange={(e) =>
                setForm((f) => ({ ...f, priority: e.target.value }))
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Başlangıç Tarihi (Opsiyonel)"
              type="date"
              value={form.startsAtIso}
              onChange={(e) =>
                setForm((f) => ({ ...f, startsAtIso: e.target.value }))
              }
            />
            <Input
              label="Bitiş Tarihi (Opsiyonel)"
              type="date"
              value={form.endsAtIso}
              onChange={(e) =>
                setForm((f) => ({ ...f, endsAtIso: e.target.value }))
              }
            />
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <Switch
              label="Kural aktif olsun"
              checked={form.isActive}
              onChange={(checked) =>
                setForm((f) => ({ ...f, isActive: checked }))
              }
            />
            <Switch
              label="Diğer otomatik indirimlerle birleşebilir"
              checked={form.stackable}
              onChange={(checked) =>
                setForm((f) => ({ ...f, stackable: checked }))
              }
            />
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(ruleToDelete)}
        onClose={() => setRuleToDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
        isSubmitting={deleting}
        tone="danger"
        title="Otomatik İndirim Kuralını Sil"
        description={`"${ruleToDelete?.name ?? ''}" kuralı finansal yapılandırmadan kalıcı olarak kaldırılacaktır. Onaylıyor musunuz?`}
        confirmLabel="Evet, Sil"
      />
    </div>
  );
}
