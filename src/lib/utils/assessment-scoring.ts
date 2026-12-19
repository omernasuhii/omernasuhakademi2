// FILE: src/lib/utils/assessment-scoring.ts
import type {
  AssessmentQuestion,
  AssessmentQuestionOption,
  AssessmentResultRule,
  AssessmentTemplateDoc,
} from '@/lib/types/domains/academic';

export type AssessmentCategory =
  | 'learning_style'
  | 'personality'
  | 'exam_anxiety'
  | 'study_habits'
  | 'career_guidance'
  | 'caba';

export type AssessmentScoringMode =
  | 'likert_sum'
  | 'weighted_dimensions'
  | 'dominant_dimension'
  | 'open_ended_ai';

export type AssessmentInputType =
  | 'likert_5'
  | 'single_choice'
  | 'multi_choice'
  | 'scale_10'
  | 'open_text'
  | 'likert'
  | 'multiple_choice'
  | 'open_ended';

export type AssessmentTemplateInput = Pick<
  AssessmentTemplateDoc,
  | 'code'
  | 'title'
  | 'description'
  | 'category'
  | 'scoringMode'
  | 'questions'
  | 'resultRules'
  | 'aiPromptTemplate'
>;

export interface AssessmentValidationIssue {
  key: string;
  params?: Record<string, string | number>;
  message: string;
}

export interface AssessmentValidationResult {
  valid: boolean;
  issues: AssessmentValidationIssue[];
}

export interface AssessmentAnswerValidationResult {
  valid: boolean;
  missingQuestionIds: string[];
}

export interface AssessmentEvaluationContext {
  studentName?: string;
  locale?: string;
}

export interface AssessmentEvaluationResult {
  dimensionScores: Record<string, number>;
  normalizedDimensionScores: Record<string, number>;
  totalScore: number | null;
  dominantDimension: string | null;
  matchedRule: AssessmentResultRule | null;
  resultLabel: string;
  answersSummary: string;
  renderedAiPrompt: string;
}

export const ASSESSMENT_CODE_REGEX = /^[a-z0-9_]{3,64}$/;

export const ALLOWED_AI_PROMPT_PLACEHOLDERS = [
  '{{templateTitle}}',
  '{{totalScore}}',
  '{{dominantDimension}}',
  '{{resultLabel}}',
  '{{dimensionScoresJson}}',
  '{{answersSummary}}',
] as const;

export const DEFAULT_LIKERT_5_OPTIONS: AssessmentQuestionOption[] = [
  { value: 1, label: 'Kesinlikle Katılmıyorum', scoreWeight: 1 },
  { value: 2, label: 'Katılmıyorum', scoreWeight: 1 },
  { value: 3, label: 'Kararsızım', scoreWeight: 1 },
  { value: 4, label: 'Katılıyorum', scoreWeight: 1 },
  { value: 5, label: 'Kesinlikle Katılıyorum', scoreWeight: 1 },
];

export function isOpenEndedQuestionType(questionType: string): boolean {
  return questionType === 'open_text' || questionType === 'open_ended';
}

export function isScale10QuestionType(questionType: string): boolean {
  return questionType === 'scale_10';
}

export function isMultiChoiceQuestionType(questionType: string): boolean {
  return questionType === 'multi_choice';
}

export function getEffectiveOptions(
  question: AssessmentQuestion
): AssessmentQuestionOption[] {
  if (isOpenEndedQuestionType(question.questionType)) {
    return [];
  }
  if (isScale10QuestionType(question.questionType)) {
    if (question.options && question.options.length > 0) {
      return question.options;
    }
    return Array.from({ length: 10 }, (_, idx) => ({
      value: idx + 1,
      label: String(idx + 1),
      scoreWeight: 1,
    }));
  }
  if (question.options && question.options.length > 0) {
    return question.options;
  }
  if (
    question.questionType === 'likert_5' ||
    question.questionType === 'likert'
  ) {
    return DEFAULT_LIKERT_5_OPTIONS;
  }
  return [];
}

function roundScore(value: number): number {
  return Math.round(value * 100) / 100;
}

function toNumericValue(
  raw: unknown,
  option: AssessmentQuestionOption | undefined,
  fallbackIndex: number
): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  if (option && typeof option.value === 'number' && Number.isFinite(option.value)) {
    return option.value;
  }
  return fallbackIndex + 1;
}

export function validateAssessmentTemplate(
  template: AssessmentTemplateInput
): AssessmentValidationResult {
  const issues: AssessmentValidationIssue[] = [];
  const normalizedCode = template.code.trim();

  if (!ASSESSMENT_CODE_REGEX.test(normalizedCode)) {
    issues.push({
      key: 'adminAssessments.validationInvalidCode',
      message:
        'Şablon kodu 3–64 karakter uzunluğunda yalnızca küçük harf, rakam ve alt çizgi (_) içermelidir.',
    });
  }

  if (!template.title.trim() || template.title.trim().length < 2) {
    issues.push({
      key: 'adminAssessments.validationTitleRequired',
      message: 'Şablon başlığı en az 2 karakter olmalıdır.',
    });
  }

  if (!Array.isArray(template.questions) || template.questions.length === 0) {
    issues.push({
      key: 'adminAssessments.validationQuestionsRequired',
      message: 'En az 1 soru eklenmelidir.',
    });
  }

  const requiresDimension =
    template.scoringMode === 'weighted_dimensions' ||
    template.scoringMode === 'dominant_dimension';

  (template.questions ?? []).forEach((q, idx) => {
    const indexNo = idx + 1;
    if (!q.text.trim()) {
      issues.push({
        key: 'adminAssessments.validationQuestionTextRequired',
        params: { index: indexNo },
        message: `${indexNo}. soru metni boş bırakılamaz.`,
      });
    }

    const isOpen = isOpenEndedQuestionType(q.questionType);
    const isScale10 = isScale10QuestionType(q.questionType);

    if (!isOpen && !isScale10) {
      const opts = q.options ?? [];
      if (opts.length < 2) {
        issues.push({
          key: 'adminAssessments.validationMinOptions',
          params: { index: indexNo },
          message: `${indexNo}. soru için en az 2 seçenek tanımlanmalıdır.`,
        });
      }
      const hasBlankOption = opts.some((opt) => !opt.label.trim());
      if (hasBlankOption) {
        issues.push({
          key: 'adminAssessments.validationOptionLabelRequired',
          params: { index: indexNo },
          message: `${indexNo}. sorudaki tüm seçenek etiketleri dolu olmalıdır.`,
        });
      }
    }

    if (requiresDimension && !isOpen) {
      const hasQuestionDimension = Boolean(q.dimensionKey?.trim());
      const opts = q.options ?? [];
      const allOptionsHaveDimension =
        opts.length > 0 && opts.every((opt) => Boolean(opt.dimensionKey?.trim()));

      if (!hasQuestionDimension && !allOptionsHaveDimension) {
        issues.push({
          key: 'adminAssessments.validationDimensionRequired',
          params: { index: indexNo },
          message: `${indexNo}. soru için bir boyut (dimensionKey) seçilmelidir.`,
        });
      }
    }
  });

  (template.resultRules ?? []).forEach((rule, idx) => {
    const indexNo = idx + 1;
    if (!rule.label.trim()) {
      issues.push({
        key: 'adminAssessments.validationRuleLabelRequired',
        params: { index: indexNo },
        message: `${indexNo}. sonuç kuralının etiketi boş olamaz.`,
      });
    }
    if (
      !Number.isFinite(rule.minScore) ||
      !Number.isFinite(rule.maxScore) ||
      rule.minScore > rule.maxScore
    ) {
      issues.push({
        key: 'adminAssessments.validationRuleRangeInvalid',
        params: { index: indexNo },
        message: `${indexNo}. sonuç kuralında minScore değeri maxScore değerinden büyük olamaz.`,
      });
    }
  });

  return {
    valid: issues.length === 0,
    issues,
  };
}

export function validateAssessmentAnswers(
  template: Pick<AssessmentTemplateDoc, 'questions'>,
  answers: Record<string, unknown>,
  options?: { optionalQuestionIds?: readonly string[] }
): AssessmentAnswerValidationResult {
  const optionalSet = new Set(options?.optionalQuestionIds ?? []);
  const missingQuestionIds: string[] = [];

  for (const question of template.questions) {
    if (optionalSet.has(question.id)) {
      continue;
    }
    const raw = answers[question.id];
    if (isMultiChoiceQuestionType(question.questionType)) {
      if (!Array.isArray(raw) || raw.length === 0) {
        missingQuestionIds.push(question.id);
      }
      continue;
    }
    if (isOpenEndedQuestionType(question.questionType)) {
      if (typeof raw !== 'string' || raw.trim().length === 0) {
        missingQuestionIds.push(question.id);
      }
      continue;
    }
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      missingQuestionIds.push(question.id);
    }
  }

  return {
    valid: missingQuestionIds.length === 0,
    missingQuestionIds,
  };
}

function getOptionBounds(options: AssessmentQuestionOption[]): {
  minValue: number;
  maxValue: number;
  maxWeight: number;
} {
  if (options.length === 0) {
    return { minValue: 1, maxValue: 5, maxWeight: 1 };
  }
  const numericValues = options.map((opt, idx) =>
    toNumericValue(opt.value, opt, idx)
  );
  const weights = options.map((opt) =>
    typeof opt.scoreWeight === 'number' && Number.isFinite(opt.scoreWeight)
      ? Math.max(0, opt.scoreWeight)
      : 1
  );
  return {
    minValue: Math.min(...numericValues),
    maxValue: Math.max(...numericValues),
    maxWeight: Math.max(...weights),
  };
}

function findMatchedOption(
  options: AssessmentQuestionOption[],
  rawAnswer: unknown
): { option: AssessmentQuestionOption | undefined; index: number } {
  const idx = options.findIndex(
    (opt) => String(opt.value) === String(rawAnswer)
  );
  return {
    option: idx >= 0 ? options[idx] : undefined,
    index: idx >= 0 ? idx : 0,
  };
}

function formatAnswersSummary(
  questions: readonly AssessmentQuestion[],
  answers: Record<string, unknown>
): string {
  return [...questions]
    .sort((a, b) => a.order - b.order)
    .map((q, idx) => {
      const raw = answers[q.id];
      const opts = getEffectiveOptions(q);
      let displayAnswer = '—';

      if (Array.isArray(raw)) {
        const labels = raw.map((val) => {
          const found = opts.find((o) => String(o.value) === String(val));
          return found ? found.label : String(val);
        });
        displayAnswer = labels.length > 0 ? labels.join(', ') : '—';
      } else if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
        const found = opts.find((o) => String(o.value) === String(raw));
        displayAnswer = found ? `${found.label} (${String(raw)})` : String(raw);
      }

      const dimSuffix = q.dimensionKey ? ` [${q.dimensionKey}]` : '';
      return `${idx + 1}. ${q.text}${dimSuffix}: ${displayAnswer}`;
    })
    .join('\n');
}

function findMatchingRule(
  rules: readonly AssessmentResultRule[],
  scoringMode: string,
  totalScore: number | null,
  dominantDimension: string | null,
  dimensionScores: Record<string, number>
): AssessmentResultRule | null {
  if (rules.length === 0) {
    return null;
  }

  if (scoringMode === 'dominant_dimension' && dominantDimension) {
    const dimScore = dimensionScores[dominantDimension] ?? 0;
    const exactRangeMatch = rules.find(
      (r) =>
        r.dimensionKey === dominantDimension &&
        dimScore >= r.minScore &&
        dimScore <= r.maxScore
    );
    if (exactRangeMatch) return exactRangeMatch;

    const dimOnlyMatch = rules.find(
      (r) => r.dimensionKey === dominantDimension
    );
    if (dimOnlyMatch) return dimOnlyMatch;
  }

  if (scoringMode === 'weighted_dimensions') {
    for (const rule of rules) {
      if (rule.dimensionKey) {
        const score = dimensionScores[rule.dimensionKey] ?? 0;
        if (score >= rule.minScore && score <= rule.maxScore) {
          return rule;
        }
      }
    }
  }

  if (totalScore !== null) {
    const globalMatch = rules.find(
      (r) =>
        !r.dimensionKey &&
        totalScore >= r.minScore &&
        totalScore <= r.maxScore
    );
    if (globalMatch) return globalMatch;

    const anyMatch = rules.find(
      (r) => totalScore >= r.minScore && totalScore <= r.maxScore
    );
    if (anyMatch) return anyMatch;
  }

  return rules[0] ?? null;
}

export function renderAssessmentAiPrompt(
  template: Pick<AssessmentTemplateDoc, 'title' | 'aiPromptTemplate'>,
  evaluation: Omit<AssessmentEvaluationResult, 'renderedAiPrompt'>,
  context?: AssessmentEvaluationContext
): string {
  const dimensionScoresJson = JSON.stringify(evaluation.dimensionScores, null, 2);
  const rawTemplate = template.aiPromptTemplate?.trim();

  const source =
    rawTemplate && rawTemplate.length > 0
      ? rawTemplate
      : [
          'Envanter: {{templateTitle}}',
          'Sonuç Etiketi: {{resultLabel}}',
          'Toplam Puan: {{totalScore}}',
          'Baskın Boyut: {{dominantDimension}}',
          'Boyut Puanları: {{dimensionScoresJson}}',
          'Yanıt Özeti:\n{{answersSummary}}',
        ].join('\n');

  const replacements: Record<string, string> = {
    '{{templateTitle}}': template.title,
    '{{totalScore}}':
      evaluation.totalScore !== null ? String(evaluation.totalScore) : 'N/A',
    '{{dominantDimension}}': evaluation.dominantDimension ?? '—',
    '{{resultLabel}}': evaluation.resultLabel,
    '{{dimensionScoresJson}}': dimensionScoresJson,
    '{{answersSummary}}': evaluation.answersSummary,
    '{{studentName}}': context?.studentName?.trim() || 'Öğrenci',
    '{{locale}}': context?.locale?.trim() || 'tr',
  };

  let rendered = source;
  for (const [token, value] of Object.entries(replacements)) {
    rendered = rendered.split(token).join(value);
  }
  return rendered;
}

export function evaluateAssessment(
  template: Pick<
    AssessmentTemplateDoc,
    'title' | 'scoringMode' | 'questions' | 'resultRules' | 'aiPromptTemplate'
  >,
  answers: Record<string, unknown>,
  context?: AssessmentEvaluationContext
): AssessmentEvaluationResult {
  const orderedQuestions = [...template.questions].sort(
    (a, b) => a.order - b.order
  );
  const dimensionScores: Record<string, number> = {};
  const dimensionMaxPossible: Record<string, number> = {};
  const dimensionOrder: string[] = [];

  const registerDimension = (key: string | undefined): string | null => {
    const clean = key?.trim();
    if (!clean) return null;
    if (!dimensionOrder.includes(clean)) {
      dimensionOrder.push(clean);
    }
    if (dimensionScores[clean] === undefined) {
      dimensionScores[clean] = 0;
      dimensionMaxPossible[clean] = 0;
    }
    return clean;
  };

  let totalScoreAccumulator = 0;
  const isOpenEndedMode = template.scoringMode === 'open_ended_ai';

  for (const question of orderedQuestions) {
    if (isOpenEndedMode || isOpenEndedQuestionType(question.questionType)) {
      continue;
    }

    const options = getEffectiveOptions(question);
    const { minValue, maxValue, maxWeight } = getOptionBounds(options);
    const rawAnswer = answers[question.id];
    const questionDim = registerDimension(question.dimensionKey);

    if (isMultiChoiceQuestionType(question.questionType)) {
      const selectedValues = Array.isArray(rawAnswer) ? rawAnswer : [];
      for (const opt of options) {
        const optDim = registerDimension(opt.dimensionKey) ?? questionDim;
        const optWeight =
          typeof opt.scoreWeight === 'number' && Number.isFinite(opt.scoreWeight)
            ? opt.scoreWeight
            : 1;
        if (optDim) {
          dimensionMaxPossible[optDim] += Math.max(0, optWeight);
        }
      }

      for (const val of selectedValues) {
        const { option } = findMatchedOption(options, val);
        if (!option) continue;
        const optDim = registerDimension(option.dimensionKey) ?? questionDim;
        const weight =
          typeof option.scoreWeight === 'number' &&
          Number.isFinite(option.scoreWeight)
            ? option.scoreWeight
            : 1;
        const numeric =
          typeof option.value === 'number' && Number.isFinite(option.value)
            ? option.value
            : 1;
        const delta =
          template.scoringMode === 'dominant_dimension' && option.dimensionKey
            ? weight
            : numeric * weight;
        totalScoreAccumulator += delta;
        if (optDim) {
          dimensionScores[optDim] += delta;
        }
      }
      continue;
    }

    // Track max possible score for normalized percentage
    if (questionDim) {
      dimensionMaxPossible[questionDim] += maxValue * maxWeight;
    } else {
      for (const opt of options) {
        const optDim = registerDimension(opt.dimensionKey);
        if (optDim) {
          const w =
            typeof opt.scoreWeight === 'number' && Number.isFinite(opt.scoreWeight)
              ? opt.scoreWeight
              : 1;
          dimensionMaxPossible[optDim] += Math.max(0, w);
        }
      }
    }

    if (
      rawAnswer === undefined ||
      rawAnswer === null ||
      String(rawAnswer).trim() === ''
    ) {
      continue;
    }

    const { option, index } = findMatchedOption(options, rawAnswer);
    const optDim = registerDimension(option?.dimensionKey) ?? questionDim;
    const rawNumeric = toNumericValue(rawAnswer, option, index);
    const adjustedNumeric = question.reverseScored
      ? maxValue + minValue - rawNumeric
      : rawNumeric;
    const weight =
      option &&
      typeof option.scoreWeight === 'number' &&
      Number.isFinite(option.scoreWeight)
        ? option.scoreWeight
        : 1;

    const scoreDelta =
      option?.dimensionKey &&
      !question.dimensionKey &&
      template.scoringMode === 'dominant_dimension'
        ? weight
        : adjustedNumeric * weight;

    totalScoreAccumulator += scoreDelta;
    if (optDim) {
      dimensionScores[optDim] += scoreDelta;
    }
  }

  const roundedDimensionScores: Record<string, number> = {};
  const normalizedDimensionScores: Record<string, number> = {};

  for (const key of dimensionOrder) {
    const score = roundScore(dimensionScores[key] ?? 0);
    roundedDimensionScores[key] = score;
    const maxPossible = dimensionMaxPossible[key] ?? 0;
    normalizedDimensionScores[key] =
      maxPossible > 0
        ? Math.min(100, Math.max(0, Math.round((score / maxPossible) * 100)))
        : 0;
  }

  let dominantDimension: string | null = null;
  if (dimensionOrder.length > 0) {
    let bestScore = -Infinity;
    for (const key of dimensionOrder) {
      const val = roundedDimensionScores[key] ?? 0;
      if (val > bestScore) {
        bestScore = val;
        dominantDimension = key;
      }
    }
  }

  const totalScore = isOpenEndedMode ? null : roundScore(totalScoreAccumulator);
  const matchedRule = findMatchingRule(
    template.resultRules ?? [],
    template.scoringMode,
    totalScore,
    dominantDimension,
    roundedDimensionScores
  );

  const resultLabel =
    matchedRule?.label ??
    (dominantDimension
      ? dominantDimension
      : template.title || 'Değerlendirme Tamamlandı');

  const answersSummary = formatAnswersSummary(orderedQuestions, answers);
  const partialEvaluation: Omit<AssessmentEvaluationResult, 'renderedAiPrompt'> =
    {
      dimensionScores: roundedDimensionScores,
      normalizedDimensionScores,
      totalScore,
      dominantDimension,
      matchedRule,
      resultLabel,
      answersSummary,
    };

  const renderedAiPrompt = renderAssessmentAiPrompt(
    template,
    partialEvaluation,
    context
  );

  return {
    ...partialEvaluation,
    renderedAiPrompt,
  };
}
