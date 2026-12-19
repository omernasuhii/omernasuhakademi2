// FILE: src/pages/admin/curriculum/TaskTypesTab.tsx
import { useMemo, useState } from 'react';
import { Edit2, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  type ColumnDef,
  DataTable,
  Input,
  Modal,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import {
  AppError,
  slugifyCurriculumId,
  taxonomyService,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { taxonomyStore, useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import type {
  AcademicTaskType,
  AcademicTaskTypeInputMode,
  CurriculumTaskTypeDoc,
} from '@/lib/types/domains/academic';

export interface TaskTypesTabProps {
  taskTypes?: readonly CurriculumTaskTypeDoc[];
  canManage: boolean;
  onTaskTypesChanged?: () => Promise<void>;
}

interface TaskTypeFormState {
  code: string;
  label: string;
  unitLabel: string;
  inputMode: AcademicTaskTypeInputMode;
  supportsFocusTimer: boolean;
  minTarget: string;
  defaultTarget: string;
  maxTarget: string;
  iconKey: string;
  orderIndex: string;
  isActive: boolean;
  isEditing: boolean;
}

const ICON_KEY_OPTIONS = [
  { value: 'file-question', label: 'Soru / Test (file-question)' },
  { value: 'book-open', label: 'Kitap / Okuma (book-open)' },
  { value: 'play-circle', label: 'Video / Ders (play-circle)' },
  { value: 'clock', label: 'Süre / Kronometre (clock)' },
  { value: 'award', label: 'Deneme / Sınav (award)' },
  { value: 'rotate-ccw', label: 'Tekrar / Hata Analizi (rotate-ccw)' },
  { value: 'headphones', label: 'Dinleme / Podcast (headphones)' },
  { value: 'check-square', label: 'Tik / Alışkanlık (check-square)' },
];

const EMPTY_FORM: TaskTypeFormState = {
  code: '',
  label: '',
  unitLabel: 'adet',
  inputMode: 'numeric',
  supportsFocusTimer: true,
  minTarget: '1',
  defaultTarget: '20',
  maxTarget: '500',
  iconKey: 'file-question',
  orderIndex: '10',
  isActive: true,
  isEditing: false,
};

export function TaskTypesTab({
  canManage,
  onTaskTypesChanged,
}: TaskTypesTabProps) {
  const { t } = useI18nStore();
  const { taxonomy } = useTaxonomyStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<TaskTypeFormState>(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [togglingCode, setTogglingCode] = useState<string | null>(null);

  const sortedTaskTypes = useMemo(
    () =>
      [...taxonomy.taskTypes].sort((a, b) => a.orderIndex - b.orderIndex),
    [taxonomy.taskTypes]
  );

  const inputModeOptions = useMemo(
    () => [
      { value: 'numeric', label: t('taxonomyAdmin.inputModeNumeric') },
      { value: 'boolean', label: t('taxonomyAdmin.inputModeBoolean') },
    ],
    [t]
  );

  const openCreateModal = () => {
    const nextOrder =
      sortedTaskTypes.length > 0
        ? Math.max(...sortedTaskTypes.map((tt) => tt.orderIndex)) + 10
        : 10;
    setForm({ ...EMPTY_FORM, orderIndex: String(nextOrder) });
    setModalOpen(true);
  };

  const openEditModal = (tt: AcademicTaskType) => {
    setForm({
      code: tt.code,
      label: tt.label,
      unitLabel: tt.unitLabel,
      inputMode: tt.inputMode,
      supportsFocusTimer: tt.supportsFocusTimer,
      minTarget: String(tt.minTarget),
      defaultTarget: String(tt.defaultTarget),
      maxTarget: String(tt.maxTarget),
      iconKey: tt.iconKey || 'file-question',
      orderIndex: String(tt.orderIndex),
      isActive: tt.isActive,
      isEditing: true,
    });
    setModalOpen(true);
  };

  const persistTaskTypes = async (nextTaskTypes: AcademicTaskType[]) => {
    const saved = await taxonomyService.saveAcademicTaxonomy({
      ...taxonomy,
      taskTypes: nextTaskTypes,
    });
    taxonomyStore.setTaxonomySnapshot(saved);
    if (onTaskTypesChanged) {
      await onTaskTypesChanged();
    }
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    const cleanLabel = form.label.trim();
    const cleanCode = form.isEditing
      ? form.code
      : slugifyCurriculumId(form.code || cleanLabel);
    if (!cleanLabel || !cleanCode) {
      toast.error(t('taxonomyAdmin.taskTypeRequiredError'));
      return;
    }

    const isBoolean = form.inputMode === 'boolean';
    const minTarget = isBoolean ? 1 : Math.max(1, Math.round(Number(form.minTarget) || 1));
    const maxTarget = isBoolean
      ? 1
      : Math.max(minTarget, Math.round(Number(form.maxTarget) || 500));
    const defaultTarget = isBoolean
      ? 1
      : Math.min(
          maxTarget,
          Math.max(minTarget, Math.round(Number(form.defaultTarget) || minTarget))
        );

    const nextItem: AcademicTaskType = {
      id: cleanCode,
      code: cleanCode,
      label: cleanLabel,
      unitLabel: isBoolean
        ? form.unitLabel.trim() || 'tamamlama'
        : form.unitLabel.trim() || 'adet',
      inputMode: form.inputMode,
      supportsFocusTimer: form.supportsFocusTimer,
      minTarget,
      defaultTarget,
      maxTarget,
      iconKey: form.iconKey || 'file-question',
      orderIndex: Math.max(0, Math.round(Number(form.orderIndex) || 0)),
      isActive: form.isActive,
    };

    setIsSubmitting(true);
    try {
      const exists = taxonomy.taskTypes.some((tt) => tt.code === cleanCode);
      const nextList = exists
        ? taxonomy.taskTypes.map((tt) => (tt.code === cleanCode ? nextItem : tt))
        : [...taxonomy.taskTypes, nextItem];
      await persistTaskTypes(nextList);
      toast.success(t('adminCurriculum.taskTypeSavedToast'));
      setModalOpen(false);
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (
    tt: AcademicTaskType,
    nextVal: boolean
  ) => {
    if (!canManage || togglingCode) return;
    setTogglingCode(tt.code);
    try {
      const nextList = taxonomy.taskTypes.map((item) =>
        item.code === tt.code ? { ...item, isActive: nextVal } : item
      );
      await persistTaskTypes(nextList);
      toast.success(t('adminCurriculum.taskTypeToggledToast'));
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setTogglingCode(null);
    }
  };

  const columns: ColumnDef<AcademicTaskType>[] = [
    {
      key: 'orderIndex',
      label: t('adminCurriculum.colSortOrder'),
      sortable: true,
      widthClassName: 'w-20',
      render: (row) => (
        <span className="tabular-nums font-semibold text-[var(--text-secondary)]">
          {row.orderIndex}
        </span>
      ),
    },
    {
      key: 'label',
      label: t('adminCurriculum.colTaskCode'),
      sortable: true,
      render: (row) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[var(--text-primary)]">
              {row.label}
            </span>
            <code className="text-[length:var(--text-xs)] px-1.5 py-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
              {row.code}
            </code>
          </div>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] mt-0.5">
            {row.inputMode === 'boolean'
              ? t('taxonomyAdmin.inputModeBoolean')
              : `${row.minTarget}–${row.maxTarget} ${row.unitLabel} (Varsayılan: ${row.defaultTarget})`}
          </p>
        </div>
      ),
    },
    {
      key: 'inputMode',
      label: t('taxonomyAdmin.colInputMode'),
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          <Badge
            tone={row.inputMode === 'boolean' ? 'accent' : 'info'}
            size="sm"
          >
            {row.inputMode === 'boolean'
              ? t('taxonomyAdmin.modeBooleanBadge')
              : row.unitLabel}
          </Badge>
          {row.supportsFocusTimer && (
            <Badge tone="success" size="sm">
              {t('taxonomyAdmin.focusTimerBadge')}
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: 'isActive',
      label: t('common.status'),
      align: 'center',
      render: (row) => (
        <Switch
          checked={row.isActive}
          disabled={!canManage || togglingCode === row.code}
          onChange={(nextVal) => void handleToggleActive(row, nextVal)}
        />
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
        data={sortedTaskTypes}
        getRowKey={(row) => row.code}
        emptyTitle={t('adminCurriculum.taskTypesEmptyTitle')}
        emptyDescription={t('adminCurriculum.taskTypesEmptyDesc')}
        emptyActionLabel={
          canManage ? t('adminCurriculum.newTaskTypeCta') : undefined
        }
        onEmptyAction={canManage ? openCreateModal : undefined}
        toolbar={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {t('taxonomyAdmin.taskTypesTabHint')}
            </p>
            {canManage && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={openCreateModal}
              >
                {t('adminCurriculum.newTaskTypeCta')}
              </Button>
            )}
          </div>
        }
      />

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!isSubmitting) setModalOpen(false);
        }}
        title={
          form.isEditing
            ? t('adminCurriculum.editTaskTypeTitle')
            : t('adminCurriculum.createTaskTypeTitle')
        }
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isSubmitting}
              onClick={() => setModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={isSubmitting}
              onClick={() => void handleSave()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('adminCurriculum.fieldTaskNameLabel')}
              placeholder="Örn: Paragraf Rutini"
              required
              value={form.label}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, label: e.target.value }))
              }
            />
            <Input
              label={t('adminCurriculum.fieldTaskCodeLabel')}
              placeholder="Örn: paragraf_rutini"
              disabled={form.isEditing}
              value={form.code}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, code: e.target.value }))
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('taxonomyAdmin.fieldInputModeLabel')}
              options={inputModeOptions}
              value={form.inputMode}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  inputMode: e.target.value as AcademicTaskTypeInputMode,
                }))
              }
            />
            <Input
              label={t('taxonomyAdmin.fieldUnitLabel')}
              placeholder="Örn: soru, dakika, sayfa"
              value={form.unitLabel}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, unitLabel: e.target.value }))
              }
            />
          </div>

          {form.inputMode === 'numeric' && (
            <div className="grid grid-cols-3 gap-3">
              <Input
                type="number"
                min={1}
                label={t('taxonomyAdmin.fieldMinTargetLabel')}
                value={form.minTarget}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, minTarget: e.target.value }))
                }
              />
              <Input
                type="number"
                min={1}
                label={t('taxonomyAdmin.fieldDefaultTargetLabel')}
                value={form.defaultTarget}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, defaultTarget: e.target.value }))
                }
              />
              <Input
                type="number"
                min={1}
                label={t('taxonomyAdmin.fieldMaxTargetLabel')}
                value={form.maxTarget}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, maxTarget: e.target.value }))
                }
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('taxonomyAdmin.fieldIconKeyLabel')}
              options={ICON_KEY_OPTIONS}
              value={form.iconKey}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, iconKey: e.target.value }))
              }
            />
            <Input
              type="number"
              min={0}
              label={t('adminCurriculum.fieldSortOrderLabel')}
              value={form.orderIndex}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, orderIndex: e.target.value }))
              }
            />
          </div>

          <Switch
            label={t('taxonomyAdmin.fieldSupportsFocusTimerLabel')}
            description={t('taxonomyAdmin.fieldSupportsFocusTimerDesc')}
            checked={form.supportsFocusTimer}
            onChange={(checked) =>
              setForm((prev) => ({ ...prev, supportsFocusTimer: checked }))
            }
          />

          <Switch
            label={t('adminCurriculum.fieldIsActiveLabel')}
            description={t('adminCurriculum.fieldIsActiveDesc')}
            checked={form.isActive}
            onChange={(checked) =>
              setForm((prev) => ({ ...prev, isActive: checked }))
            }
          />
        </div>
      </Modal>
    </div>
  );
}
