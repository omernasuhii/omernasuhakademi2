// FILE: src/components/program/guided/BookTopicQuestionPanel.tsx
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { voteBookTopicQuestionCount } from '@/lib/services/book-barcode-consensus.service';
import type { StudentActiveBookOption } from '@/lib/services/weekly-program.service';
import {
  BOOK_QUESTION_CONSENSUS_THRESHOLD,
  buildQuickQuestionTargets,
  resolveBookTopicQuestionState,
  sanitizeTopicQuestionCount,
} from '@/lib/utils/book-question-consensus';

export interface BookTopicQuestionPanelProps {
  book: StudentActiveBookOption;
  topicId: string;
  topicTitle: string;
  actorUid: string | null;
  currentTargetQuestions: number;
  onSelectTargetQuestions: (count: number) => void;
  onBookUpdated: (updatedBook: StudentActiveBookOption) => void;
}

export const BookTopicQuestionPanel: React.FC<BookTopicQuestionPanelProps> = ({
  book,
  topicId,
  topicTitle,
  actorUid,
  currentTargetQuestions,
  onSelectTargetQuestions,
  onBookUpdated,
}) => {
  const [proposedInput, setProposedInput] = useState('');
  const [showCustomVoteInput, setShowCustomVoteInput] = useState(false);
  const [isVoting, setIsVoting] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isRealCatalogBook = Boolean(
    book.resourceId &&
      !book.resourceId.startsWith('custom_') &&
      !book.id.startsWith('virtual_book_')
  );

  useEffect(() => {
    setProposedInput('');
    setShowCustomVoteInput(false);
    setFeedbackMsg(null);
    setErrorMsg(null);
  }, [book.id, topicId]);

  const state = useMemo(
    () =>
      resolveBookTopicQuestionState({
        topicId,
        topicQuestionCounts: book.topicQuestionCounts,
        topicQuestionProposals: book.topicQuestionProposals,
        topicQuestionMeta: book.topicQuestionMeta,
        solvedCountsByTopic: book.solvedCountsByTopic,
        bookVerificationStatus: book.verificationStatus,
        actorUid,
      }),
    [book, topicId, actorUid]
  );

  const quickTargets = useMemo(
    () => buildQuickQuestionTargets(state.remainingQuestions, state.totalQuestions),
    [state.remainingQuestions, state.totalQuestions]
  );

  const progressPct =
    state.totalQuestions > 0
      ? Math.min(100, Math.round((state.solvedQuestions / state.totalQuestions) * 100))
      : 0;

  const isOverflowing =
    state.totalQuestions > 0 && currentTargetQuestions > state.remainingQuestions;

  const submitVote = async (rawValue: number | string) => {
    if (!isRealCatalogBook || !book.resourceId || !actorUid || isVoting) return;
    const sanitized = sanitizeTopicQuestionCount(rawValue);
    if (sanitized === null) {
      setErrorMsg('Lütfen 1 ile 5000 arasında geçerli bir toplam soru sayısı girin.');
      return;
    }

    setIsVoting(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await voteBookTopicQuestionCount({
        catalogId: book.resourceId,
        topicId,
        actorUid,
        proposedCount: sanitized,
      });

      const updatedBook: StudentActiveBookOption = {
        ...book,
        topicQuestionCounts: res.resource.topicQuestionCounts,
        topicQuestionProposals: res.resource.topicQuestionProposals,
        topicQuestionMeta: res.resource.topicQuestionMeta,
      };
      onBookUpdated(updatedBook);
      setProposedInput('');
      setShowCustomVoteInput(false);

      if (res.lockedByAdmin) {
        setFeedbackMsg(
          `Bu konunun soru sayısı yönetici tarafından ${res.appliedCount} olarak kilitlendi.`
        );
      } else if (res.reachedConsensus) {
        setFeedbackMsg(
          `3/3 uzlaşı sağlandı! Toplam ${res.appliedCount} soru ortak katalogda otomatik onaylandı.`
        );
      } else {
        setFeedbackMsg(
          `Öneriniz kaydedildi (${res.agreementCount}/${BOOK_QUESTION_CONSENSUS_THRESHOLD}). Kalan soru hesabına hemen yansıtıldı.`
        );
      }

      const nextRemaining = Math.max(0, res.appliedCount - state.solvedQuestions);
      if (nextRemaining > 0 && (currentTargetQuestions <= 0 || currentTargetQuestions > nextRemaining)) {
        onSelectTargetQuestions(Math.min(30, nextRemaining));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Soru sayısı önerisi kaydedilemedi.');
    } finally {
      setIsVoting(false);
    }
  };

  if (!topicId) return null;

  return (
    <div className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/70 p-3">
      {state.status === 'empty' ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Bu kitapta &ldquo;{topicTitle}&rdquo; toplam kaç soru içeriyor?
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {isRealCatalogBook
                  ? `Girdiğiniz sayı ortak barkod kataloğuna önerilir; ${BOOK_QUESTION_CONSENSUS_THRESHOLD} kullanıcı aynı sayıyı girerse otomatik onaylanır.`
                  : 'Bu kaynak için barkodlu katalog bağlantısı bulunmuyor; hedef soruyu aşağıdan manuel girebilirsiniz.'}
              </p>
            </div>
          </div>

          {isRealCatalogBook && actorUid && (
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={5000}
                inputMode="numeric"
                value={proposedInput}
                onChange={(e) => setProposedInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void submitVote(proposedInput);
                  }
                }}
                placeholder="Örn: 120"
                className="w-28 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs tabular-nums text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
              />
              <button
                type="button"
                disabled={isVoting || !proposedInput.trim()}
                onClick={() => void submitVote(proposedInput)}
                className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isVoting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Kaydet &amp; Öner (1/{BOOK_QUESTION_CONSENSUS_THRESHOLD})</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Özet Metrik Şeridi (Kutusuz, tabular-nums, nokta ayırıcı) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-mono tabular-nums text-[var(--text-primary)]">
              <span className="text-[var(--text-muted)]">Toplam</span>{' '}
              <strong>{state.totalQuestions}</strong>
              <span className="mx-1.5 text-[var(--text-muted)]">·</span>
              <span className="text-[var(--text-muted)]">Çözülen</span>{' '}
              <strong>{state.solvedQuestions}</strong>
              <span className="mx-1.5 text-[var(--text-muted)]">·</span>
              <span className="text-[var(--text-muted)]">Kalan</span>{' '}
              <strong
                className={
                  state.remainingQuestions > 0
                    ? 'text-[var(--accent-primary)]'
                    : 'text-[var(--status-success)]'
                }
              >
                {state.remainingQuestions}
              </strong>
            </p>

            <span
              className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                state.status === 'admin_verified' || state.status === 'consensus_verified'
                  ? 'text-[var(--status-success)]'
                  : 'text-[var(--status-warning)]'
              }`}
            >
              {(state.status === 'admin_verified' || state.status === 'consensus_verified') && (
                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              )}
              {state.status === 'admin_verified'
                ? 'Yönetici Onaylı'
                : state.status === 'consensus_verified'
                  ? `${BOOK_QUESTION_CONSENSUS_THRESHOLD}/${BOOK_QUESTION_CONSENSUS_THRESHOLD} Uzlaşı Onaylı`
                  : `Topluluk Önerisi (${state.agreementCount}/${BOOK_QUESTION_CONSENSUS_THRESHOLD})`}
            </span>
          </div>

          {/* İnce İlerleme Çubuğu */}
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
            <div
              className="h-full rounded-full bg-[var(--accent-primary)] transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Topluluk Doğrulama Şeridi (Yalnızca 1/3 - 2/3 pending durumunda) */}
          {state.status === 'pending' && isRealCatalogBook && actorUid && (
            <div className="flex flex-col gap-1.5 border-t border-[var(--border-subtle)] pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                {state.userVote === state.totalQuestions ? (
                  <span className="text-[var(--text-muted)]">
                    Doğrulamanız kaydedildi ({state.agreementCount}/{BOOK_QUESTION_CONSENSUS_THRESHOLD}).
                  </span>
                ) : (
                  <span className="text-[var(--text-secondary)]">
                    Bu konuda toplam <strong className="font-mono tabular-nums">{state.totalQuestions}</strong> soru olduğu doğru mu?
                  </span>
                )}
                <div className="flex items-center gap-1.5">
                  {state.userVote !== state.totalQuestions && (
                    <button
                      type="button"
                      disabled={isVoting}
                      onClick={() => void submitVote(state.totalQuestions)}
                      className="inline-flex h-6 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--status-success)]/45 bg-[var(--status-success-soft)]/30 px-2 text-[11px] font-semibold text-[var(--status-success)] hover:bg-[var(--status-success-soft)]/55 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {isVoting ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Check className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>Doğrula ({state.totalQuestions})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowCustomVoteInput((prev) => !prev)}
                    className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline whitespace-nowrap shrink-0"
                  >
                    {showCustomVoteInput ? 'Kapat' : 'Farklı Sayı Öner'}
                  </button>
                </div>
              </div>

              {showCustomVoteInput && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    inputMode="numeric"
                    value={proposedInput}
                    onChange={(e) => setProposedInput(e.target.value)}
                    placeholder="Doğru toplam soru"
                    className="w-32 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs tabular-nums text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isVoting || !proposedInput.trim()}
                    onClick={() => void submitVote(proposedInput)}
                    className="inline-flex h-7 items-center rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2.5 text-[11px] font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Öneriyi Kaydet
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Hızlı Hedef Soru Seçimi */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-[var(--text-muted)] mr-0.5">
              Hızlı hedef:
            </span>
            {quickTargets.map((opt) => {
              const active = currentTargetQuestions === opt.count;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSelectTargetQuestions(opt.count)}
                  className={`h-6 rounded-[var(--radius-sm)] border px-2 text-[11px] font-medium font-mono tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Kalan Soru Aşım Uyarısı (Amber, Engellemez) */}
          {isOverflowing && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--status-warning)]/45 bg-[var(--status-warning-soft)]/35 px-2.5 py-2 text-[11px] text-[var(--status-warning)]"
            >
              <div className="flex items-start gap-1.5 min-w-0 flex-1">
                <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  {state.remainingQuestions === 0
                    ? `Bu konudaki ${state.totalQuestions} sorunun tamamı çözülmüş görünüyor; yine de tekrar veya ek hedef olarak kaydedebilirsiniz.`
                    : `Hedef (${currentTargetQuestions} soru), konudaki kalan sorudan (${state.remainingQuestions}) fazla.`}
                </span>
              </div>
              {state.remainingQuestions > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectTargetQuestions(state.remainingQuestions)}
                  className="font-semibold underline hover:opacity-80 whitespace-nowrap shrink-0"
                >
                  Kalan soruya eşitle ({state.remainingQuestions})
                </button>
              )}
            </div>
          )}
        </>
      )}

      {feedbackMsg && (
        <p role="status" className="text-[11px] font-medium text-[var(--status-success)]">
          {feedbackMsg}
        </p>
      )}
      {errorMsg && (
        <p role="alert" className="text-[11px] font-medium text-[var(--status-danger)]">
          {errorMsg}
        </p>
      )}
    </div>
  );
};
