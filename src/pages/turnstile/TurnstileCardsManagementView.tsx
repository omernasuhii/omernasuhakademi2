// FILE: src/pages/turnstile/TurnstileCardsManagementView.tsx
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { CreditCard, Plus, Radio, Search, ShieldOff } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  type ColumnDef,
  DataStateBoundary,
  DataTable,
  FormField,
  Input,
  Modal,
  Select,
  toast,
} from '@/components/ui';
import { useTurnstileContext } from '@/components/turnstile/TurnstileContextGuard';
import {
  callBindAccessCardToUser,
  callRevokeAccessCard,
} from '@/lib/services/functions-client.service';
import {
  turnstileService,
  type BoundCardSummary,
  type MemberWithCardsRow,
} from '@/lib/services/turnstile.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { attachHidScannerListener } from '@/lib/utils/hid-scanner';

export function TurnstileCardsManagementView() {
  const { t } = useI18nStore();
  const { orgId } = useTurnstileContext();

  const [rows, setRows] = useState<MemberWithCardsRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');

  const [bindTarget, setBindTarget] = useState<MemberWithCardsRow | null>(null);
  const [cardUid, setCardUid] = useState<string>('');
  const [cardType, setCardType] = useState<'rfid' | 'nfc'>('rfid');
  const [cardLabel, setCardLabel] = useState<string>('Öğrenci Kimlik Kartı');
  const [isBinding, setIsBinding] = useState<boolean>(false);

  const [revokeTarget, setRevokeTarget] = useState<{
    memberName: string;
    card: BoundCardSummary;
  } | null>(null);
  const [revokeReason, setRevokeReason] = useState<string>('Kayıp / Yenileme');
  const [isRevoking, setIsRevoking] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await turnstileService.listOrgMembersWithCards(orgId);
      setRows(list);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Kart tanımlama modalı açıkken USB RFID/NFC okuyucu okutursa UID alanını otomatik doldurur
  useEffect(() => {
    if (!bindTarget) return undefined;
    return attachHidScannerListener({
      enabled: true,
      onScan: (code) => {
        setCardUid(code.trim().toUpperCase());
        toast.info(t('turnstile.cards.hidCapturedToast'));
      },
    });
  }, [bindTarget, t]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.cards.some((c) => c.cardUid.toLowerCase().includes(q))
    );
  }, [rows, searchTerm]);

  const handleBindSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!bindTarget || !cardUid.trim()) return;
    setIsBinding(true);
    try {
      const res = await callBindAccessCardToUser({
        orgId,
        targetUserId: bindTarget.membership.userId,
        cardUid: cardUid.trim().toUpperCase(),
        cardType,
        cardLabel,
      });
      toast.success(
        t('turnstile.cards.bindSuccessToast', {
          name: bindTarget.fullName,
          uid: res.cardUid,
        })
      );
      setBindTarget(null);
      setCardUid('');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsBinding(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setIsRevoking(true);
    try {
      await callRevokeAccessCard({
        orgId,
        cardDocId: revokeTarget.card.cardDocId,
        reason: revokeReason,
      });
      toast.success(
        t('turnstile.cards.revokeSuccessToast', {
          uid: revokeTarget.card.cardUid,
        })
      );
      setRevokeTarget(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsRevoking(false);
    }
  };

  const columns: ColumnDef<MemberWithCardsRow>[] = [
    {
      key: 'fullName',
      label: t('turnstile.cards.colMember'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">{row.fullName}</div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.className || row.roleId} {row.email ? `· ${row.email}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'cards',
      label: t('turnstile.cards.colCards'),
      render: (row) => {
        const activeCards = row.cards.filter((c) => c.isActive);
        if (activeCards.length === 0) {
          return (
            <Badge tone="neutral">{t('turnstile.cards.unassignedBadge')}</Badge>
          );
        }
        return (
          <div className="flex flex-wrap gap-1.5">
            {activeCards.map((card) => (
              <div
                key={card.cardDocId}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs"
              >
                <CreditCard className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span className="font-mono font-semibold">{card.cardUid}</span>
                <Badge tone="info">{card.cardType.toUpperCase()}</Badge>
                <button
                  type="button"
                  onClick={() =>
                    setRevokeTarget({ memberName: row.fullName, card })
                  }
                  title={t('turnstile.cards.revokeCta')}
                  className="ml-1 rounded p-0.5 text-[var(--status-danger)] hover:bg-[var(--bg-surface)]"
                >
                  <ShieldOff className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        );
      },
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (row) => (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setBindTarget(row);
            setCardUid('');
          }}
          leftIcon={<Plus className="h-3.5 w-3.5" />}
        >
          {t('turnstile.cards.bindCardCta')}
        </Button>
      ),
    },
  ];

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t('turnstile.cards.title')}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {t('turnstile.cards.subtitle')}
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t('turnstile.cards.searchPlaceholder')}
            className="pl-9"
          />
        </div>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={filteredRows.length === 0}
        onRetry={() => void loadData()}
        emptyTitle={t('turnstile.cards.emptyTitle')}
        emptyDescription={t('turnstile.cards.emptyDesc')}
      >
        <DataTable
          columns={columns}
          data={filteredRows}
          getRowKey={(row) => row.membership.id}
        />
      </DataStateBoundary>

      <Modal
        open={Boolean(bindTarget)}
        onClose={() => setBindTarget(null)}
        title={t('turnstile.cards.bindModalTitle')}
        description={
          bindTarget
            ? t('turnstile.cards.bindModalDesc', { name: bindTarget.fullName })
            : undefined
        }
        size="md"
      >
        <form onSubmit={(e) => void handleBindSubmit(e)} className="space-y-4">
          <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-muted)]">
            <Radio className="h-4 w-4 text-[var(--accent-primary)]" />
            <span>{t('turnstile.cards.hidListenerHint')}</span>
          </div>

          <FormField label={t('turnstile.cards.fieldUid')} required>
            <Input
              data-hid-capture="true"
              value={cardUid}
              onChange={(e) => setCardUid(e.target.value)}
              placeholder="04A2B1C9"
              className="font-mono uppercase"
              required
            />
          </FormField>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('turnstile.cards.fieldType')}>
              <Select
                value={cardType}
                onChange={(e) =>
                  setCardType(e.target.value === 'nfc' ? 'nfc' : 'rfid')
                }
                options={[
                  { value: 'rfid', label: 'RFID (125kHz / Mifare)' },
                  { value: 'nfc', label: 'NFC (13.56MHz)' },
                ]}
              />
            </FormField>
            <FormField label={t('turnstile.cards.fieldLabel')}>
              <Input
                value={cardLabel}
                onChange={(e) => setCardLabel(e.target.value)}
                placeholder="Öğrenci Kimlik Kartı"
              />
            </FormField>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setBindTarget(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              isSubmitting={isBinding}
              disabled={!cardUid.trim()}
            >
              {t('turnstile.cards.saveBindingCta')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(revokeTarget)}
        onClose={() => {
          if (!isRevoking) setRevokeTarget(null);
        }}
        title={t('turnstile.cards.revokeModalTitle')}
        description={
          revokeTarget
            ? t('turnstile.cards.revokeModalDesc', {
                name: revokeTarget.memberName,
                uid: revokeTarget.card.cardUid,
              })
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isRevoking}
              onClick={() => setRevokeTarget(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              isSubmitting={isRevoking}
              onClick={() => void handleConfirmRevoke()}
            >
              {t('turnstile.cards.revokeCta')}
            </Button>
          </>
        }
      >
        <FormField label={t('turnstile.cards.revokeReasonLabel')}>
          <Input
            value={revokeReason}
            onChange={(e) => setRevokeReason(e.target.value)}
          />
        </FormField>
      </Modal>
    </Card>
  );
}
