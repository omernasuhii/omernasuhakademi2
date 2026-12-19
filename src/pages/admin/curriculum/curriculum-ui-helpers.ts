// FILE: src/pages/admin/curriculum/curriculum-ui-helpers.ts
import type { BadgeTone, SelectOption } from '@/components/ui';
import {
  CURRICULUM_METRIC_TYPES,
  ROLE_IDS,
  type CurriculumMetricType,
} from '@/lib/types/constants';

export const COLOR_TOKEN_VALUES = [
  'var(--accent-primary)',
  'var(--accent-secondary)',
  'var(--status-info)',
  'var(--status-success)',
  'var(--status-warning)',
  'var(--status-danger)',
  'var(--text-secondary)',
] as const;

export type CurriculumColorToken = (typeof COLOR_TOKEN_VALUES)[number];

const COLOR_BG_CLASS_MAP: Record<string, string> = {
  'var(--accent-primary)': 'bg-[var(--accent-primary)]',
  'var(--accent-secondary)': 'bg-[var(--accent-secondary)]',
  'var(--status-info)': 'bg-[var(--status-info)]',
  'var(--status-success)': 'bg-[var(--status-success)]',
  'var(--status-warning)': 'bg-[var(--status-warning)]',
  'var(--status-danger)': 'bg-[var(--status-danger)]',
  'var(--text-secondary)': 'bg-[var(--text-secondary)]',
};

const COLOR_LABEL_KEYS: Record<string, string> = {
  'var(--accent-primary)': 'adminCurriculum.colorPrimaryAccent',
  'var(--accent-secondary)': 'adminCurriculum.colorSecondaryAccent',
  'var(--status-info)': 'adminCurriculum.colorInfo',
  'var(--status-success)': 'adminCurriculum.colorSuccess',
  'var(--status-warning)': 'adminCurriculum.colorWarning',
  'var(--status-danger)': 'adminCurriculum.colorDanger',
  'var(--text-secondary)': 'adminCurriculum.colorNeutral',
};

export function getColorSwatchClass(token: string | null | undefined): string {
  if (!token) return 'bg-[var(--accent-primary)]';
  return COLOR_BG_CLASS_MAP[token] ?? 'bg-[var(--accent-primary)]';
}

export function getColorSelectOptions(
  t: (key: string) => string
): SelectOption[] {
  return COLOR_TOKEN_VALUES.map((token) => ({
    value: token,
    label: t(COLOR_LABEL_KEYS[token] ?? 'adminCurriculum.colorPrimaryAccent'),
  }));
}

export function getMetricTypeOptions(
  t: (key: string) => string
): SelectOption[] {
  return [
    { value: CURRICULUM_METRIC_TYPES.QUESTION, label: t('adminCurriculum.metricQuestion') },
    { value: CURRICULUM_METRIC_TYPES.MINUTE, label: t('adminCurriculum.metricMinute') },
    { value: CURRICULUM_METRIC_TYPES.PAGE, label: t('adminCurriculum.metricPage') },
    { value: CURRICULUM_METRIC_TYPES.VIDEO, label: t('adminCurriculum.metricVideo') },
    { value: CURRICULUM_METRIC_TYPES.EXAM, label: t('adminCurriculum.metricExam') },
  ];
}

export function getMetricTypeTone(metricType: CurriculumMetricType): BadgeTone {
  switch (metricType) {
    case CURRICULUM_METRIC_TYPES.QUESTION:
      return 'accent';
    case CURRICULUM_METRIC_TYPES.MINUTE:
      return 'info';
    case CURRICULUM_METRIC_TYPES.PAGE:
      return 'success';
    case CURRICULUM_METRIC_TYPES.VIDEO:
      return 'warning';
    case CURRICULUM_METRIC_TYPES.EXAM:
      return 'danger';
    default:
      return 'neutral';
  }
}

export const BRANCH_CODE_LIST = ['SAY', 'EA', 'SÖZ', 'DİL'] as const;

export const CALENDAR_CATEGORY_VALUES = [
  'osym',
  'meb',
  'platform',
  'holiday',
] as const;

export function getCalendarCategoryOptions(
  t: (key: string) => string,
  includeAll = false
): SelectOption[] {
  const base: SelectOption[] = [
    { value: 'osym', label: t('adminCurriculum.catOsym') },
    { value: 'meb', label: t('adminCurriculum.catMeb') },
    { value: 'platform', label: t('adminCurriculum.catPlatform') },
    { value: 'holiday', label: t('adminCurriculum.catHoliday') },
  ];
  if (includeAll) {
    return [
      { value: 'all', label: t('adminCurriculum.filterAllCategories') },
      ...base,
    ];
  }
  return base;
}

export function getCalendarCategoryLabel(
  category: string,
  t: (key: string) => string
): string {
  switch (category) {
    case 'osym':
      return t('adminCurriculum.catOsym');
    case 'meb':
      return t('adminCurriculum.catMeb');
    case 'platform':
      return t('adminCurriculum.catPlatform');
    case 'holiday':
      return t('adminCurriculum.catHoliday');
    default:
      return category;
  }
}

export function getCalendarCategoryTone(category: string): BadgeTone {
  switch (category) {
    case 'osym':
      return 'danger';
    case 'meb':
      return 'info';
    case 'platform':
      return 'accent';
    case 'holiday':
      return 'success';
    default:
      return 'neutral';
  }
}

export const CALENDAR_TARGET_AUDIENCES = [
  ROLE_IDS.STUDENT,
  ROLE_IDS.PARENT,
  ROLE_IDS.COACH,
  ROLE_IDS.PRIVATE_TUTOR,
  ROLE_IDS.INSTITUTION_ADMIN,
  ROLE_IDS.LIBRARY_ADMIN,
] as const;

export const TOPIC_DISTRIBUTION_YEARS = [
  '2022',
  '2023',
  '2024',
  '2025',
  '2026',
] as const;
