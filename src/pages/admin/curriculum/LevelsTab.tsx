// FILE: src/pages/admin/curriculum/LevelsTab.tsx
import { useState } from 'react';
import { ArrowDown, ArrowUp, Edit2, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  type ColumnDef,
  DataTable,
  Switch,
  toast,
} from '@/components/ui';
import { AppError, curriculumService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CurriculumLevelDoc } from '@/lib/types/domains/academic';
import { resolveExamRulesForLevel } from '@/lib/utils/taxonomy-resolver';
import { getColorSwatchClass } from './curriculum-ui-helpers';
import { LevelFormModal } from './LevelFormModal';

export interface LevelsTabProps {
  levels: readonly CurriculumLevelDoc[];
  canManage: boolean;
  onLevelsChanged: () => Promise<void>;
}

export function LevelsTab({
  levels,
  canManage,
  onLevelsChanged,
}: LevelsTabProps) {
  const { t } = useI18nStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLevel, setEditingLevel] = useState<CurriculumLevelDoc | null>(
    null
  );
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const defaultSortOrder =
    levels.length > 0 ? Math.max(...levels.map((l) => l.sortOrder)) + 10 : 10;

  const openCreateModal = () => {
    setEditingLevel(null);
    setModalOpen(true);
  };

  const openEditModal = (level: CurriculumLevelDoc) => {
    setEditingLevel(level);
    setModalOpen(true);
  };

  const handleToggleActive = async (
    level: CurriculumLevelDoc,
    nextVal: boolean
  ) => {
    if (!canManage || togglingId) return;
    setTogglingId(level.id);
    try {
      await curriculumService.toggleLevelActive(level.id, nextVal);
      toast.success(t('adminCurriculum.levelToggledToast'));
      await onLevelsChanged();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (
      !canManage ||
      reorderingId ||
      targetIndex < 0 ||
      targetIndex >= levels.length
    ) {
      return;
    }
    const ordered = levels.map((l) => l.id);
    const currentId = ordered[index];
    const targetId = ordered[targetIndex];
    if (!currentId || !targetId) return;

    ordered[index] = targetId;
    ordered[targetIndex] = currentId;

    setReorderingId(currentId);
    try {
      await curriculumService.reorderLevels(ordered);
      toast.success(t('adminCurriculum.levelOrderSavedToast'));
      await onLevelsChanged();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setReorderingId(null);
    }
  };

  const columns: ColumnDef<CurriculumLevelDoc>[] = [
    {
      key: 'sortOrder',
      label: t('adminCurriculum.colSortOrder'),
      sortable: true,
      widthClassName: 'w-28',
      render: (row, idx) => (
        <div className="inline-flex items-center gap-1.5">
          <span className="tabular-nums font-semibold text-[var(--text-secondary)] w-8">
            {row.sortOrder}
          </span>
          {canManage && (
            <div className="inline-flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="sm"
                disabled={idx === 0 || Boolean(reorderingId)}
                aria-label={t('adminCurriculum.moveUp')}
                onClick={() => void handleMove(idx, -1)}
              >
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={idx === levels.length - 1 || Boolean(reorderingId)}
                aria-label={t('adminCurriculum.moveDown')}
                onClick={() => void handleMove(idx, 1)}
              >
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'name',
      label: t('adminCurriculum.colLevelName'),
      sortable: true,
      render: (row) => (
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className={`mt-1 h-3 w-3 shrink-0 rounded-[var(--radius-full)] ${getColorSwatchClass(row.color)}`}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[var(--text-primary)]">
                {row.name}
              </span>
              <Badge tone="accent" size="sm">
                {row.shortName}
              </Badge>
            </div>
            <code className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {row.id}
              {row.curriculumVersion ? ` • ${row.curriculumVersion}` : ''}
            </code>
          </div>
        </div>
      ),
    },
    {
      key: 'examRules',
      label: t('taxonomyAdmin.colExamRules'),
      render: (row) => {
        const rules = resolveExamRulesForLevel(row);
        return (
          <div className="flex flex-wrap gap-1">
            <Badge
              tone={rules.wrongToCorrectDivisor === 0 ? 'success' : 'info'}
              size="sm"
            >
              {rules.wrongToCorrectDivisor === 0
                ? t('taxonomyAdmin.penaltyZeroShort')
                : `${rules.wrongToCorrectDivisor}Y = 1D`}
            </Badge>
            <Badge tone="neutral" size="sm">
              {rules.defaultDurationMinutes} dk
            </Badge>
            <Badge tone="neutral" size="sm">
              {rules.rhythmTickSeconds} sn/soru
            </Badge>
          </div>
        );
      },
    },
    {
      key: 'isActive',
      label: t('common.status'),
      align: 'center',
      render: (row) => (
        <div className="inline-flex items-center gap-2">
          <Switch
            checked={row.isActive}
            disabled={!canManage || togglingId === row.id}
            onChange={(nextVal) => void handleToggleActive(row, nextVal)}
          />
          <Badge tone={row.isActive ? 'success' : 'neutral'} size="sm">
            {row.isActive ? t('common.active') : t('common.passive')}
          </Badge>
        </div>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <Button
          variant="outline"
          size="sm"
          disabled={!canManage}
          leftIcon={<Edit2 className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => openEditModal(row)}
        >
          {t('common.edit')}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        data={levels}
        getRowKey={(row) => row.id}
        emptyTitle={t('adminCurriculum.levelsEmptyTitle')}
        emptyDescription={t('adminCurriculum.levelsEmptyDesc')}
        emptyActionLabel={
          canManage ? t('adminCurriculum.newLevelCta') : undefined
        }
        onEmptyAction={canManage ? openCreateModal : undefined}
        toolbar={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {t('taxonomyAdmin.levelsRuleHint')}
            </p>
            {canManage && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={openCreateModal}
              >
                {t('adminCurriculum.newLevelCta')}
              </Button>
            )}
          </div>
        }
      />

      <LevelFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        level={editingLevel}
        defaultSortOrder={defaultSortOrder}
        onSaved={onLevelsChanged}
      />
    </div>
  );
}
