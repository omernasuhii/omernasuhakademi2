// FILE: src/components/turnstile/StudentDigitalPassModal.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, CreditCard, QrCode, ShieldCheck } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Modal,
  SkeletonLoader,
  toast,
} from '@/components/ui';
import {
  turnstileService,
  type BoundCardSummary,
} from '@/lib/services/turnstile.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface StudentDigitalPassModalProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  fullName: string;
  referralCode: string;
}

function buildMatrixFromCode(code: string): boolean[][] {
  const size = 9;
  const grid: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false)
  );
  const seed = code || 'FOC-PASS';
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c <= Math.floor(size / 2); c += 1) {
      const bit = ((hash >>> ((r * 5 + c * 3) % 24)) ^ (r + c + seed.length)) & 1;
      const isCorner =
        (r < 3 && c < 3) || (r >= size - 3 && c < 3);
      const val = isCorner ? !(r === 1 && c === 1) : bit === 1;
      grid[r][c] = val;
      grid[r][size - 1 - c] = val;
    }
  }
  return grid;
}

export function StudentDigitalPassModal({
  open,
  onClose,
  userId,
  fullName,
  referralCode,
}: StudentDigitalPassModalProps) {
  const { t } = useI18nStore();
  const [cards, setCards] = useState<BoundCardSummary[]>([]);
  const [loadingCards, setLoadingCards] = useState<boolean>(false);

  const loadCards = useCallback(async () => {
    if (!open || !userId) return;
    setLoadingCards(true);
    try {
      const list = await turnstileService.listMyTurnstileCards(userId);
      setCards(list);
    } catch {
      setCards([]);
    } finally {
      setLoadingCards(false);
    }
  }, [open, userId]);

  useEffect(() => {
    void loadCards();
  }, [loadCards]);

  const matrix = useMemo(
    () => buildMatrixFromCode(referralCode || userId),
    [referralCode, userId]
  );

  const handleCopy = async () => {
    const val = referralCode || userId;
    try {
      await navigator.clipboard.writeText(val);
      toast.success(t('turnstile.digitalPass.copiedToast'));
    } catch {
      toast.warning(val);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('turnstile.digitalPass.modalTitle')}
      description={t('turnstile.digitalPass.modalSubtitle')}
      size="sm"
    >
      <div className="space-y-4">
        <Card className="flex flex-col items-center border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-5 text-center">
          <div className="mb-3 flex items-center gap-2">
            <QrCode className="h-4 w-4 text-[var(--accent-primary)]" />
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              {fullName || t('turnstile.digitalPass.studentLabel')}
            </span>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <svg
              viewBox="0 0 90 90"
              className="h-36 w-36 text-[var(--text-primary)]"
              role="img"
              aria-label={referralCode || userId}
            >
              {matrix.map((row, r) =>
                row.map((filled, c) =>
                  filled ? (
                    <rect
                      key={`${r}-${c}`}
                      x={c * 10 + 1}
                      y={r * 10 + 1}
                      width={8}
                      height={8}
                      rx={1.5}
                      fill="currentColor"
                    />
                  ) : null
                )
              )}
            </svg>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <span className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-base font-bold tracking-widest text-[var(--text-primary)]">
              {referralCode || userId}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleCopy()}
              leftIcon={<Copy className="h-3.5 w-3.5" />}
            >
              {t('common.copy')}
            </Button>
          </div>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            {t('turnstile.digitalPass.qrHint')}
          </p>
        </Card>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <CreditCard className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              {t('turnstile.digitalPass.cardsSectionTitle')}
            </span>
            <Badge tone={cards.length > 0 ? 'success' : 'neutral'}>
              {cards.length > 0
                ? t('turnstile.digitalPass.cardsActiveCount', { count: cards.length })
                : t('turnstile.digitalPass.noCardBadge')}
            </Badge>
          </div>

          {loadingCards ? (
            <SkeletonLoader variant="list" count={1} />
          ) : cards.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-3 text-xs text-[var(--text-muted)]">
              {t('turnstile.digitalPass.noCardDesc')}
            </div>
          ) : (
            <div className="space-y-2">
              {cards.map((card) => (
                <div
                  key={card.cardDocId}
                  className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-medium text-[var(--text-primary)]">
                      {card.deviceName}
                    </div>
                    <div className="font-mono text-[var(--text-muted)]">
                      UID: {card.cardUid}
                    </div>
                  </div>
                  <Badge tone="success">
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="h-3 w-3" />
                      {card.cardType.toUpperCase()}
                    </span>
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
