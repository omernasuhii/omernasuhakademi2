// FILE: scripts/verify/phase2-master-catalog-assessments.test.ts
import assert from 'node:assert/strict';
import { loadFocusonAssessmentTemplates } from '../../src/lib/data/assessments/load-focuson-assessments';
import { validateAssessmentTemplate } from '../../src/lib/utils/assessment-scoring';
import {
  resolveAssessmentAccess,
  type AssessmentEntitlementInput,
} from '../../src/lib/utils/assessment-entitlement';

async function main(): Promise<void> {
  const tpls = await loadFocusonAssessmentTemplates();
  assert.equal(tpls.length, 45);
  assert.equal(new Set(tpls.map((t) => t.code)).size, 45);
  for (const t of tpls) {
    assert.ok(!/cikolata|ç-mod/i.test(t.code + t.title), t.code);
    const v = validateAssessmentTemplate({
      code: t.code,
      title: t.title,
      description: t.description,
      category: t.category,
      scoringMode: t.scoringMode,
      questions: t.questions,
      resultRules: t.resultRules,
      aiPromptTemplate: t.aiPromptTemplate,
    });
    assert.ok(v.valid, `${t.code}: ${v.issues[0]?.message ?? ''}`);
  }
  const count = (input: AssessmentEntitlementInput): number =>
    tpls.filter((t) => resolveAssessmentAccess(t, input).unlocked).length;
  const base = { hasInstitutionalAccess: false, isDemo: false };
  assert.equal(count({ ...base, tier: 'none' }), 1);
  assert.equal(count({ ...base, tier: 'silver' }), 11);
  assert.equal(count({ ...base, tier: 'gold' }), 45);
  assert.equal(count({ ...base, tier: 'none', hasInstitutionalAccess: true }), 45);
  console.log('phase2 assessments: OK (45 şablon, kota 1/11/45)');
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
