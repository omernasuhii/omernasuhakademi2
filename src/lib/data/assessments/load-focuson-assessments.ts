// FILE: src/lib/data/assessments/load-focuson-assessments.ts
import type {
  AssessmentQuestion,
  AssessmentResultRule,
} from '@/lib/types/domains/academic';
import type {
  AssessmentCategory,
  AssessmentScoringMode,
} from '@/lib/utils/assessment-scoring';

export interface FocusonAssessmentSeedTemplate {
  readonly id: string;
  readonly orgId: null;
  readonly code: string;
  readonly title: string;
  readonly description: string;
  readonly category: AssessmentCategory;
  readonly version: number;
  readonly scoringMode: AssessmentScoringMode;
  readonly questions: AssessmentQuestion[];
  readonly resultRules: AssessmentResultRule[];
  readonly aiPromptTemplate: string;
  readonly isActive: boolean;
  readonly createdBy: string;
  readonly isDeleted: boolean;
}

/**
 * 45 FocusON envanter şablonunu (1 ücretsiz ÇABA + 44 kişilik/akademik envanter)
 * dinamik chunk olarak yükler; başlangıç JS paketini şişirmez.
 */
export async function loadFocusonAssessmentTemplates(): Promise<FocusonAssessmentSeedTemplate[]> {
  const mod = await import('./focuson-assessments-45.json');
  const list = (mod.default ?? mod) as unknown as FocusonAssessmentSeedTemplate[];
  return Array.isArray(list) ? list : [];
}
