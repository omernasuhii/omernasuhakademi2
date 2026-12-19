// FILE: src/pages/admin/assessments/assessment-ui-helpers.ts
import type { BadgeTone, SelectOption } from '@/components/ui';
import type {
  AssessmentQuestion,
  AssessmentResultRule,
} from '@/lib/types/domains/academic';

export function getAssessmentCategoryOptions(
  t: (key: string) => string,
  includeAll = false
): SelectOption[] {
  const base: SelectOption[] = [
    { value: 'learning_style', label: t('adminAssessments.catLearningStyle') },
    { value: 'personality', label: t('adminAssessments.catPersonality') },
    { value: 'exam_anxiety', label: t('adminAssessments.catExamAnxiety') },
    { value: 'study_habits', label: t('adminAssessments.catStudyHabits') },
    { value: 'career_guidance', label: t('adminAssessments.catCareerGuidance') },
    { value: 'caba', label: t('adminAssessments.catCaba') },
  ];
  if (includeAll) {
    return [
      { value: 'all', label: t('adminAssessments.filterAllCategories') },
      ...base,
    ];
  }
  return base;
}

export function getCategoryLabel(
  category: string,
  t: (key: string) => string
): string {
  switch (category) {
    case 'learning_style':
      return t('adminAssessments.catLearningStyle');
    case 'personality':
      return t('adminAssessments.catPersonality');
    case 'exam_anxiety':
      return t('adminAssessments.catExamAnxiety');
    case 'study_habits':
      return t('adminAssessments.catStudyHabits');
    case 'career_guidance':
      return t('adminAssessments.catCareerGuidance');
    case 'caba':
      return t('adminAssessments.catCaba');
    default:
      return category;
  }
}

export function getCategoryTone(category: string): BadgeTone {
  switch (category) {
    case 'learning_style':
      return 'accent';
    case 'exam_anxiety':
      return 'warning';
    case 'caba':
      return 'info';
    case 'career_guidance':
      return 'success';
    default:
      return 'neutral';
  }
}

export function getScoringModeOptions(
  t: (key: string) => string,
  includeAll = false
): SelectOption[] {
  const base: SelectOption[] = [
    { value: 'likert_sum', label: t('adminAssessments.modeLikertSum') },
    {
      value: 'weighted_dimensions',
      label: t('adminAssessments.modeWeightedDimensions'),
    },
    {
      value: 'dominant_dimension',
      label: t('adminAssessments.modeDominantDimension'),
    },
    { value: 'open_ended_ai', label: t('adminAssessments.modeOpenEndedAi') },
  ];
  if (includeAll) {
    return [
      { value: 'all', label: t('adminAssessments.filterAllModes') },
      ...base,
    ];
  }
  return base;
}

export function getScoringModeLabel(
  mode: string,
  t: (key: string) => string
): string {
  switch (mode) {
    case 'likert_sum':
      return t('adminAssessments.modeLikertSum');
    case 'weighted_dimensions':
      return t('adminAssessments.modeWeightedDimensions');
    case 'dominant_dimension':
      return t('adminAssessments.modeDominantDimension');
    case 'open_ended_ai':
      return t('adminAssessments.modeOpenEndedAi');
    default:
      return mode;
  }
}

export function getQuestionTypeOptions(
  t: (key: string) => string
): SelectOption[] {
  return [
    { value: 'likert_5', label: t('adminAssessments.qTypeLikert5') },
    { value: 'single_choice', label: t('adminAssessments.qTypeSingleChoice') },
    { value: 'multi_choice', label: t('adminAssessments.qTypeMultiChoice') },
    { value: 'scale_10', label: t('adminAssessments.qTypeScale10') },
    { value: 'open_text', label: t('adminAssessments.qTypeOpenText') },
  ];
}

export function extractUniqueDimensions(
  questions: readonly AssessmentQuestion[],
  rules: readonly AssessmentResultRule[]
): string[] {
  const seen = new Set<string>();
  for (const q of questions) {
    if (q.dimensionKey?.trim()) {
      seen.add(q.dimensionKey.trim());
    }
    for (const opt of q.options ?? []) {
      if (opt.dimensionKey?.trim()) {
        seen.add(opt.dimensionKey.trim());
      }
    }
  }
  for (const r of rules) {
    if (r.dimensionKey?.trim()) {
      seen.add(r.dimensionKey.trim());
    }
  }
  return Array.from(seen);
}

export function detectRuleOverlaps(
  rules: readonly AssessmentResultRule[]
): string[] {
  const conflicts = new Set<string>();
  for (let i = 0; i < rules.length; i += 1) {
    const a = rules[i];
    if (!a) continue;
    for (let j = i + 1; j < rules.length; j += 1) {
      const b = rules[j];
      if (!b) continue;
      const sameScope =
        (a.dimensionKey?.trim() || '') === (b.dimensionKey?.trim() || '');
      if (!sameScope) continue;
      if (a.minScore <= b.maxScore && b.minScore <= a.maxScore) {
        conflicts.add(a.id);
        conflicts.add(b.id);
      }
    }
  }
  return Array.from(conflicts);
}
