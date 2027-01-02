// FILE: src/pages/admin/curriculum/catalog/ResourceVerificationDrawer.tsx
import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Lock,
  ScanBarcode,
  XCircle,
} from 'lucide-react';
import { Badge, Button, ConfirmModal, Drawer, toast } from '@/components/ui';
import {
  AppError,
  calculateTotalQuestions,
  curriculumService,
  resourcesCatalogService,
} from '@/lib/services';
import { adminConfirmBookTopicQuestionCount } from '@/lib/services/book-barcode-consensus.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import {
  BOOK_QUESTION_CONSENSUS_THRESHOLD,
  resolveBookTopicQuestionState,
  summarizeTopicProposals,
} from '@/lib/utils/book-question-consensus';
import {
  getDifficultyLabel,
  getResourceTypeLabel,
  getResourceTypeTone,
  getVerificationBadgeProps,
} from './catalog-ui-helpers';

export interface ResourceVerificationDrawerProps {
  resource: ResourceCatalogDoc | null;
  onClose: () => void;
  levels: readonly CurriculumLevelDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  publishers: readonly OrganizationDoc[];
  canManage: boolean;
  onStatusChanged: () => Promise<void>;
}

export function ResourceVerificationDrawer({
  resource,
  onClose,
  levels,
  subjects,
  publishers,
  canManage,
  onStatusChanged,
}: ResourceVerificationDrawerProps) {
  const { t, formatNumber } = useI18nStore();
  const { firebaseUser } = useAuthStore();
  const adminUid = firebaseUser?.uid ?? '';
  const [localResource, setLocalResource] = useState<ResourceCatalogDoc | null>(resource);
  const [imgError, setImgError] = useState(false);
  const [topicNameMap, setTopicNameMap] = useState<Map<string, string>>(
    () => new Map()
  );
  const [topicDraftCounts, setTopicDraftCounts] = useState<Record<string, string>>({});
  const [savingTopicId, setSavingTopicId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<
    'verified' | 'rejected' | null
  >(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setLocalResource(resource);
    setImgError(false);
    setPendingAction(null);
    setTopicDraftCounts({});
    let cancelled = false;

    if (!resource?.levelId || !resource?.subjectId) {
      setTopicNameMap(new Map());
      return;
    }

    void (async () => {
      try {
        const res = await curriculumService.listTopicsPaginated({
          levelId: resource.levelId ?? '',
          subjectId: resource.subjectId ?? '',
          limit: 100,
        });
        if (!cancelled) {
          setTopicNameMap(new Map(res.items.map((item) => [item.id, item.name])));
        }
      } catch {
        if (!cancelled) {
          setTopicNameMap(new Map());
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [resource]);

  const activeResource = localResource;

  const levelLabel = useMemo(() => {
    if (!activeResource?.levelId) return '—';
    const found = levels.find((l) => l.id === activeResource.levelId);
    return found ? `${found.shortName} — ${found.name}` : activeResource.levelId;
  }, [levels, activeResource?.levelId]);

  const subjectLabel = useMemo(() => {
    if (!activeResource?.subjectId) return '—';
    return (
      subjects.find((s) => s.id === activeResource.subjectId)?.name ??
      activeResource.subjectTitle ??
      activeResource.subjectId
    );
  }, [subjects, activeResource?.subjectId, activeResource?.subjectTitle]);

  const publisherLabel = useMemo(() => {
    if (activeResource?.publisher) return activeResource.publisher;
    if (!activeResource?.publisherOrgId) {
      return t('adminCatalog.independentPublisherLabel');
    }
    return (
      publishers.find((p) => p.id === activeResource.publisherOrgId)?.name ??
      activeResource.publisherOrgId
    );
  }, [publishers, activeResource?.publisherOrgId, activeResource?.publisher, t]);

  const totalQuestions = useMemo(
    () => calculateTotalQuestions(activeResource?.topicQuestionCounts),
    [activeResource?.topicQuestionCounts]
  );

  const allTopicIds = useMemo(() => {
    if (!activeResource) return [];
    const set = new Set<string>();
    for (const id of activeResource.coveredTopicIds ?? []) if (id) set.add(id);
    for (const id of Object.keys(activeResource.topicQuestionCounts ?? {})) if (id) set.add(id);
    for (const id of Object.keys(activeResource.topicQuestionProposals ?? {})) if (id) set.add(id);
    return Array.from(set);
  }, [activeResource]);

  const handleConfirmAction = async () => {
    if (!activeResource || !pendingAction || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await resourcesCatalogService.setVerificationStatus(
        activeResource.id,
        pendingAction
      );
      toast.success(
        pendingAction === 'verified'
          ? t('adminCatalog.approvedToast')
          : t('adminCatalog.rejectedToast')
      );
      setPendingAction(null);
      onClose();
      await onStatusChanged();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAdminConfirmTopic = async (topicId: string, rawCount: number | string) => {
    if (!activeResource || !adminUid || savingTopicId) return;
    const numeric = typeof rawCount === 'number' ? rawCount : Number(rawCount);
    if (!Number.isFinite(numeric) || numeric < 1 || numeric > 5000) {
      toast.error('Soru sayısı 1 ile 5000 arasında geçerli bir tam sayı olmalıdır.');
      return;
    }

    setSavingTopicId(topicId);
    try {
      const updated = await adminConfirmBookTopicQuestionCount({
        catalogId: activeResource.id,
        topicId,
        confirmedCount: Math.round(numeric),
        adminUid,
      });
      setLocalResource(updated);
      setTopicDraftCounts((prev) => {
        const copy = { ...prev };
        delete copy[topicId];
        return copy;
      });
      toast.success('Konu soru sayısı yönetici tarafından onaylanıp kilitlendi.');
      void onStatusChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Konu soru sayısı onaylanamadı.');
    } finally {
      setSavingTopicId(null);
    }
  };

  const verificationBadge = activeResource
    ? getVerificationBadgeProps(activeResource.verificationStatus, t)
    : null;

  return (
    <>
      <Drawer
        open={Boolean(activeResource)}
        onClose={onClose}
        side="right"
        widthClassName="max-w-xl"
        title={t('adminCatalog.drawerTitle')}
        description={t('adminCatalog.drawerSubtitle')}
        footer={
          canManage && activeResource ? (
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <Button
                variant="danger"
                size="sm"
                disabled={activeResource.verificationStatus === 'rejected'}
                leftIcon={<XCircle className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setPendingAction('rejected')}
              >
                {t('adminCatalog.rejectCta')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={activeResource.verificationStatus === 'verified'}
                leftIcon={
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                }
                onClick={() => setPendingAction('verified')}
              >
                {t('adminCatalog.approveCta')}
              </Button>
            </div>
          ) : undefined
        }
      >
        {activeResource && (
          <div className="space-y-5">
            <div className="flex items-start gap-4">
              <div className="h-32 w-24 shrink-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] overflow-hidden flex items-center justify-center">
                {activeResource.coverImageUrl && !imgError ? (
                  <img
                    src={activeResource.coverImageUrl}
                    alt={activeResource.title}
                    referrerPolicy="no-referrer"
                    onError={() => setImgError(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <BookOpen
                    className="h-7 w-7 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                )}
              </div>

              <div className="space-y-2 min-w-0 flex-1">
                <h3 className="text-[length:var(--text-lg)] font-bold text-[var(--text-primary)]">
                  {activeResource.title}
                </h3>

                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={getResourceTypeTone(activeResource.resourceType)}
                    size="sm"
                  >
                    {getResourceTypeLabel(activeResource.resourceType, t)}
                  </Badge>
                  {verificationBadge && (
                    <Badge tone={verificationBadge.tone} size="sm">
                      {verificationBadge.label}
                    </Badge>
                  )}
                </div>

                <div className="text-[length:var(--text-xs)] text-[var(--text-secondary)] space-y-1">
                  <div>
                    {t('adminCatalog.fieldIsbnLabel')}:{' '}
                    <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                      {activeResource.isbn ?? t('adminCatalog.noIsbnLabel')}
                    </span>
                  </div>
                  <div>
                    {t('adminCatalog.fieldPublisherLabel')}:{' '}
                    <span className="text-[var(--text-primary)]">
                      {publisherLabel}
                    </span>
                  </div>
                  <div>
                    {levelLabel} · {subjectLabel} ·{' '}
                    {getDifficultyLabel(activeResource.difficulty, t)}
                  </div>
                </div>

                {activeResource.digitalFileUrl && (
                  <a
                    href={activeResource.digitalFileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[length:var(--text-xs)] font-medium text-[var(--accent-primary)] hover:underline pt-1"
                  >
                    <span>{t('adminCatalog.drawerOpenPdfCta')}</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>

            {activeResource.submittedByUid && (
              <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--accent-primary)]/30 bg-[var(--accent-primary-soft)]/35 px-3 py-2.5 text-xs text-[var(--text-primary)]">
                <ScanBarcode
                  className="h-4 w-4 mt-0.5 shrink-0 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="font-semibold">Topluluk Barkod Önerisi</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Kullanıcı tarafından barkod ile eklendi. ISBN numarası ve kitap başlığı
                    doğruysa onaylayarak genel kataloğa açabilirsiniz.
                  </p>
                </div>
              </div>
            )}

            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {t('adminCatalog.drawerTopicBreakdownTitle')}
                </h4>
                <span className="text-[length:var(--text-xs)] font-semibold font-mono tabular-nums text-[var(--accent-primary)]">
                  {t('adminCatalog.questionsCountLabel', {
                    count: formatNumber(totalQuestions),
                  })}
                </span>
              </div>

              {allTopicIds.length === 0 ? (
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('adminCatalog.drawerNoTopicsLabel')}
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  {allTopicIds.map((topicId) => {
                    const st = resolveBookTopicQuestionState({
                      topicId,
                      topicQuestionCounts: activeResource.topicQuestionCounts,
                      topicQuestionProposals: activeResource.topicQuestionProposals,
                      topicQuestionMeta: activeResource.topicQuestionMeta,
                      bookVerificationStatus: activeResource.verificationStatus,
                    });
                    const summary = summarizeTopicProposals(
                      activeResource.topicQuestionProposals?.[topicId]
                    );
                    const draftVal =
                      topicDraftCounts[topicId] ??
                      String(st.totalQuestions || summary.topCount || '');
                    const isSavingThis = savingTopicId === topicId;

                    return (
                      <div
                        key={topicId}
                        className="flex flex-col gap-2 px-3 py-2.5 text-[length:var(--text-xs)]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-[var(--text-primary)] truncate">
                              {topicNameMap.get(topicId) ?? topicId}
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              <span
                                className={
                                  st.status === 'admin_verified' ||
                                  st.status === 'consensus_verified'
                                    ? 'text-[var(--status-success)] font-medium'
                                    : 'text-[var(--status-warning)] font-medium'
                                }
                              >
                                {st.status === 'admin_verified'
                                  ? 'Yönetici Onaylı (Kilitli)'
                                  : st.status === 'consensus_verified'
                                    ? `${BOOK_QUESTION_CONSENSUS_THRESHOLD}/${BOOK_QUESTION_CONSENSUS_THRESHOLD} Uzlaşı Onaylı`
                                    : `Öneri (${st.agreementCount}/${BOOK_QUESTION_CONSENSUS_THRESHOLD})`}
                              </span>
                              {summary.breakdown.length > 0 && (
                                <span className="font-mono tabular-nums">
                                  {' · Oylar: '}
                                  {summary.breakdown
                                    .map((b) => `${b.count} (${b.voterCount} kişi)`)
                                    .join(', ')}
                                </span>
                              )}
                            </p>
                          </div>

                          <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)] shrink-0">
                            {formatNumber(st.totalQuestions)} soru
                          </span>
                        </div>

                        {canManage && (
                          <div className="flex items-center justify-end gap-1.5">
                            <input
                              type="number"
                              min={1}
                              max={5000}
                              inputMode="numeric"
                              value={draftVal}
                              onChange={(e) =>
                                setTopicDraftCounts((prev) => ({
                                  ...prev,
                                  [topicId]: e.target.value,
                                }))
                              }
                              aria-label={`${topicNameMap.get(topicId) ?? topicId} kesin soru sayısı`}
                              className="w-24 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-1 font-mono text-xs tabular-nums text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={isSavingThis || !draftVal.trim()}
                              onClick={() => void handleAdminConfirmTopic(topicId, draftVal)}
                              className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--accent-primary)]/40 bg-[var(--accent-primary-soft)] px-2.5 text-[11px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-[var(--text-on-accent)] disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                            >
                              {isSavingThis ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Lock className="h-3 w-3" aria-hidden="true" />
                              )}
                              <span>Onayla &amp; Kilitle</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {activeResource.videos.length > 0 && (
              <section className="space-y-2">
                <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {t('adminCatalog.drawerVideosTitle')} ({activeResource.videos.length})
                </h4>
                <ul className="space-y-1.5 text-[length:var(--text-xs)]">
                  {activeResource.videos.map((vid, idx) => (
                    <li
                      key={vid.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]"
                    >
                      <span className="truncate text-[var(--text-primary)]">
                        {idx + 1}. {vid.title}
                      </span>
                      <a
                        href={vid.videoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[var(--accent-primary)] hover:underline shrink-0"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </Drawer>

      <ConfirmModal
        open={Boolean(pendingAction && activeResource)}
        onClose={() => {
          if (!isSubmitting) setPendingAction(null);
        }}
        onConfirm={handleConfirmAction}
        tone={pendingAction === 'rejected' ? 'danger' : 'primary'}
        isSubmitting={isSubmitting}
        title={
          pendingAction === 'verified'
            ? t('adminCatalog.confirmApproveTitle')
            : t('adminCatalog.confirmRejectTitle')
        }
        description={
          pendingAction === 'verified'
            ? t('adminCatalog.confirmApproveDesc', {
                title: activeResource?.title ?? '',
              })
            : t('adminCatalog.confirmRejectDesc', {
                title: activeResource?.title ?? '',
              })
        }
      />
    </>
  );
}
