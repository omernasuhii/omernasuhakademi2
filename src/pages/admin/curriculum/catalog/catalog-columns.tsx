// FILE: src/pages/admin/curriculum/catalog/catalog-columns.tsx
import { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, Edit2, Eye, Trash2 } from 'lucide-react';
import { Badge, Button, type ColumnDef } from '@/components/ui';
import { calculateTotalQuestions } from '@/lib/services';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import { countPendingTopicProposals } from '@/lib/utils/book-question-consensus';
import {
  getResourceTypeLabel,
  getResourceTypeTone,
  getVerificationBadgeProps,
} from './catalog-ui-helpers';

function CatalogCoverThumbnail({
  src,
  alt,
}: {
  src: string | null;
  alt: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  return (
    <div className="h-12 w-9 shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] overflow-hidden flex items-center justify-center">
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <BookOpen
          className="h-4 w-4 text-[var(--text-muted)]"
          aria-hidden="true"
        />
      )}
    </div>
  );
}

export interface BuildCatalogColumnsParams {
  t: (key: string, params?: Record<string, string | number>) => string;
  formatNumber: (value: number) => string;
  levelMap: Map<string, CurriculumLevelDoc>;
  subjectMap: Map<string, CurriculumSubjectDoc>;
  canManage: boolean;
  onInspect: (row: ResourceCatalogDoc) => void;
  onEdit: (row: ResourceCatalogDoc) => void;
  onDelete: (row: ResourceCatalogDoc) => void;
}

export function buildCatalogColumns({
  t,
  formatNumber,
  levelMap,
  subjectMap,
  canManage,
  onInspect,
  onEdit,
  onDelete,
}: BuildCatalogColumnsParams): ColumnDef<ResourceCatalogDoc>[] {
  return [
    {
      key: 'title',
      label: t('adminCatalog.colResourceTitle'),
      sortable: true,
      render: (row) => (
        <div className="flex items-center gap-3 min-w-0">
          <CatalogCoverThumbnail src={row.coverImageUrl} alt={row.title} />
          <div className="min-w-0">
            <div className="font-semibold text-[var(--text-primary)] truncate">
              {row.title}
            </div>
            <div className="text-[length:var(--text-xs)] text-[var(--text-muted)] font-mono tabular-nums">
              <span>{row.isbn ?? t('adminCatalog.noIsbnLabel')}</span>
              {row.submittedByUid ? (
                <span className="font-sans text-[var(--accent-primary)]">
                  {' '}· Topluluk Önerisi
                </span>
              ) : null}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'resourceType',
      label: t('adminCatalog.colType'),
      render: (row) => (
        <Badge tone={getResourceTypeTone(row.resourceType)} size="sm">
          {getResourceTypeLabel(row.resourceType, t)}
        </Badge>
      ),
    },
    {
      key: 'levelId',
      label: t('adminCatalog.colLevelSubject'),
      render: (row) => {
        const lvl = row.levelId
          ? (levelMap.get(row.levelId)?.shortName ?? row.levelId)
          : '—';
        const subj = row.subjectId
          ? (subjectMap.get(row.subjectId)?.name ?? row.subjectId)
          : '—';
        return (
          <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {lvl} · {subj}
          </span>
        );
      },
    },
    {
      key: 'metrics',
      label: t('adminCatalog.colContentMetrics'),
      render: (row) => {
        const totalQ = calculateTotalQuestions(row.topicQuestionCounts);
        const pendingProposals = countPendingTopicProposals(
          row.topicQuestionProposals,
          row.topicQuestionMeta
        );
        return (
          <div className="space-y-0.5">
            <div className="text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
              {t('adminCatalog.questionsCountLabel', {
                count: formatNumber(totalQ),
              })}{' '}
              ·{' '}
              {t('adminCatalog.videosCountLabel', {
                count: formatNumber(row.videos.length),
              })}
            </div>
            {pendingProposals > 0 && (
              <div className="text-[11px] font-medium text-[var(--status-warning)] tabular-nums">
                {pendingProposals} konu soru önerisi bekliyor
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'verificationStatus',
      label: t('adminCatalog.colVerification'),
      render: (row) => {
        const badge = getVerificationBadgeProps(row.verificationStatus, t);
        return (
          <Badge tone={badge.tone} size="sm">
            {badge.label}
          </Badge>
        );
      },
    },
    {
      key: 'isDefault',
      label: t('adminCatalog.colDefault'),
      align: 'center',
      render: (row) =>
        row.isDefault ? (
          <CheckCircle2
            className="h-4 w-4 text-[var(--status-success)] inline"
            aria-label={t('adminCatalog.defaultYes')}
          />
        ) : (
          <span className="text-[var(--text-muted)]">—</span>
        ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('adminCatalog.inspectAction')}
            onClick={() => onInspect(row)}
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
          </Button>
          {canManage && (
            <>
              <Button
                variant="outline"
                size="sm"
                aria-label={t('common.edit')}
                onClick={() => onEdit(row)}
              >
                <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('common.delete')}
                onClick={() => onDelete(row)}
              >
                <Trash2
                  className="h-3.5 w-3.5 text-[var(--status-danger)]"
                  aria-hidden="true"
                />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];
}
