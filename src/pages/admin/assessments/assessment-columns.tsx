// FILE: src/pages/admin/assessments/assessment-columns.tsx
import { Copy, Edit2, Eye, Play, Trash2 } from 'lucide-react';
import { Badge, Button, type ColumnDef, Switch } from '@/components/ui';
import type { AssessmentTemplateDoc } from '@/lib/types/domains/academic';
import {
  getCategoryLabel,
  getCategoryTone,
  getScoringModeLabel,
} from './assessment-ui-helpers';

export interface BuildAssessmentColumnsParams {
  t: (key: string, params?: Record<string, string | number>) => string;
  formatNumber: (value: number) => string;
  responseCounts: Record<string, number>;
  canManage: boolean;
  onToggleActive: (row: AssessmentTemplateDoc, nextActive: boolean) => void;
  onPreview: (row: AssessmentTemplateDoc) => void;
  onViewResponses: (row: AssessmentTemplateDoc) => void;
  onEdit: (row: AssessmentTemplateDoc) => void;
  onDuplicate: (row: AssessmentTemplateDoc) => void;
  onDelete: (row: AssessmentTemplateDoc) => void;
}

export function buildAssessmentColumns({
  t,
  formatNumber,
  responseCounts,
  canManage,
  onToggleActive,
  onPreview,
  onViewResponses,
  onEdit,
  onDuplicate,
  onDelete,
}: BuildAssessmentColumnsParams): ColumnDef<AssessmentTemplateDoc>[] {
  return [
    {
      key: 'title',
      label: t('adminAssessments.colCodeTitle'),
      sortable: true,
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-[var(--text-primary)] truncate">
            {row.title}
          </div>
          <div className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
            {row.code}
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      label: t('adminAssessments.colCategory'),
      render: (row) => (
        <Badge tone={getCategoryTone(row.category)} size="sm">
          {getCategoryLabel(row.category, t)}
        </Badge>
      ),
    },
    {
      key: 'scoringMode',
      label: t('adminAssessments.colScoringMode'),
      render: (row) => (
        <Badge tone="neutral" size="sm">
          {getScoringModeLabel(row.scoringMode, t)}
        </Badge>
      ),
    },
    {
      key: 'version',
      label: t('adminAssessments.colQuestionsVersion'),
      render: (row) => (
        <div className="flex items-center gap-2 text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
          <span>
            {t('adminAssessments.questionCountShort', {
              count: formatNumber(row.questions.length),
            })}
          </span>
          <Badge tone="info" size="sm">
            v{row.version}
          </Badge>
        </div>
      ),
    },
    {
      key: 'responsesCount',
      label: t('adminAssessments.colResponses'),
      align: 'center',
      render: (row) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onViewResponses(row)}
        >
          <span className="tabular-nums font-semibold">
            {formatNumber(responseCounts[row.id] ?? 0)}
          </span>
        </Button>
      ),
    },
    {
      key: 'isActive',
      label: t('common.status'),
      render: (row) => (
        <Switch
          checked={row.isActive}
          disabled={!canManage}
          onChange={(next) => onToggleActive(row, next)}
          aria-label={row.title}
        />
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('adminAssessments.livePreviewAction')}
            onClick={() => onPreview(row)}
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('adminAssessments.viewResponsesAction')}
            onClick={() => onViewResponses(row)}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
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
                aria-label={t('adminAssessments.duplicateAction')}
                onClick={() => onDuplicate(row)}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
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
