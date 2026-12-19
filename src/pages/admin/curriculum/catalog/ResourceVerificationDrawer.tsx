// FILE: src/pages/admin/curriculum/catalog/ResourceVerificationDrawer.tsx
import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ExternalLink,
  XCircle,
} from 'lucide-react';
import { Badge, Button, ConfirmModal, Drawer, toast } from '@/components/ui';
import {
  AppError,
  calculateTotalQuestions,
  curriculumService,
  resourcesCatalogService,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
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
  const [imgError, setImgError] = useState(false);
  const [topicNameMap, setTopicNameMap] = useState<Map<string, string>>(
    () => new Map()
  );
  const [pendingAction, setPendingAction] = useState<
    'verified' | 'rejected' | null
  >(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setImgError(false);
    setPendingAction(null);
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

  const levelLabel = useMemo(() => {
    if (!resource?.levelId) return '—';
    const found = levels.find((l) => l.id === resource.levelId);
    return found ? `${found.shortName} — ${found.name}` : resource.levelId;
  }, [levels, resource?.levelId]);

  const subjectLabel = useMemo(() => {
    if (!resource?.subjectId) return '—';
    return (
      subjects.find((s) => s.id === resource.subjectId)?.name ??
      resource.subjectId
    );
  }, [subjects, resource?.subjectId]);

  const publisherLabel = useMemo(() => {
    if (!resource?.publisherOrgId) {
      return t('adminCatalog.independentPublisherLabel');
    }
    return (
      publishers.find((p) => p.id === resource.publisherOrgId)?.name ??
      resource.publisherOrgId
    );
  }, [publishers, resource?.publisherOrgId, t]);

  const totalQuestions = useMemo(
    () => calculateTotalQuestions(resource?.topicQuestionCounts),
    [resource?.topicQuestionCounts]
  );

  const handleConfirmAction = async () => {
    if (!resource || !pendingAction || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await resourcesCatalogService.setVerificationStatus(
        resource.id,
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

  const verificationBadge = resource
    ? getVerificationBadgeProps(resource.verificationStatus, t)
    : null;

  return (
    <>
      <Drawer
        open={Boolean(resource)}
        onClose={onClose}
        side="right"
        widthClassName="max-w-xl"
        title={t('adminCatalog.drawerTitle')}
        description={t('adminCatalog.drawerSubtitle')}
        footer={
          canManage && resource ? (
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <Button
                variant="danger"
                size="sm"
                disabled={resource.verificationStatus === 'rejected'}
                leftIcon={<XCircle className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setPendingAction('rejected')}
              >
                {t('adminCatalog.rejectCta')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={resource.verificationStatus === 'verified'}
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
        {resource && (
          <div className="space-y-5">
            <div className="flex items-start gap-4">
              <div className="h-32 w-24 shrink-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] overflow-hidden flex items-center justify-center">
                {resource.coverImageUrl && !imgError ? (
                  <img
                    src={resource.coverImageUrl}
                    alt={resource.title}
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
                  {resource.title}
                </h3>

                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={getResourceTypeTone(resource.resourceType)}
                    size="sm"
                  >
                    {getResourceTypeLabel(resource.resourceType, t)}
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
                    <span className="font-mono text-[var(--text-primary)]">
                      {resource.isbn ?? t('adminCatalog.noIsbnLabel')}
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
                    {getDifficultyLabel(resource.difficulty, t)}
                  </div>
                </div>

                {resource.digitalFileUrl && (
                  <a
                    href={resource.digitalFileUrl}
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

            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {t('adminCatalog.drawerTopicBreakdownTitle')}
                </h4>
                <span className="text-[length:var(--text-xs)] font-semibold tabular-nums text-[var(--accent-primary)]">
                  {t('adminCatalog.questionsCountLabel', {
                    count: formatNumber(totalQuestions),
                  })}
                </span>
              </div>

              {resource.coveredTopicIds.length === 0 ? (
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('adminCatalog.drawerNoTopicsLabel')}
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  {resource.coveredTopicIds.map((topicId) => (
                    <div
                      key={topicId}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-[length:var(--text-xs)]"
                    >
                      <span className="text-[var(--text-primary)] truncate">
                        {topicNameMap.get(topicId) ?? topicId}
                      </span>
                      <span className="tabular-nums font-semibold text-[var(--text-secondary)] shrink-0">
                        {formatNumber(
                          resource.topicQuestionCounts[topicId] ?? 0
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {resource.videos.length > 0 && (
              <section className="space-y-2">
                <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {t('adminCatalog.drawerVideosTitle')} ({resource.videos.length})
                </h4>
                <ul className="space-y-1.5 text-[length:var(--text-xs)]">
                  {resource.videos.map((vid, idx) => (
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
        open={Boolean(pendingAction && resource)}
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
                title: resource?.title ?? '',
              })
            : t('adminCatalog.confirmRejectDesc', {
                title: resource?.title ?? '',
              })
        }
      />
    </>
  );
}
