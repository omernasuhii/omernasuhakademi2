// FILE: scripts/verify/active-student-store.test.ts
import assert from 'node:assert/strict';
import {
  ACTIVE_STUDENT_STORAGE_PREFIX,
  buildActiveStudentStorageKey,
  clearAllPersistedActiveStudents,
  filterSelectableStudents,
  formatStudentRelationBadge,
  formatTutoringCreditBadge,
  readPersistedActiveStudent,
  reconcileSelectedStudent,
  resolveActiveStudentActorScope,
  toSidebarStudentContext,
  writePersistedActiveStudent,
  type SelectableStudentItem,
} from '../../src/lib/utils/active-student-context';

class MemoryStorage implements Storage {
  private readonly store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

function makeStudent(
  overrides: Partial<SelectableStudentItem> = {}
): SelectableStudentItem {
  return {
    studentUid: 'stu-1',
    displayName: 'Deniz Kaya',
    avatarUrl: null,
    email: 'deniz@example.com',
    gradeLabel: '12. Sınıf',
    trackLabel: 'SAY',
    relationKind: 'independent_coaching',
    linkId: 'link-1',
    orgId: null,
    orgName: null,
    activeCoachOrgId: null,
    membershipMode: null,
    accessStatus: 'active',
    creditSummary: null,
    lastActivityAtMs: 1_700_000_000_000,
    ...overrides,
  };
}

const tests: Array<{ name: string; run: () => void }> = [];

function registerTest(name: string, run: () => void): void {
  tests.push({ name, run });
}

registerTest(
  'Test 1: 5-Scenario coaching badges, activeCoachOrgId and toSidebarStudentContext',
  () => {
    assert.equal(resolveActiveStudentActorScope('coach', false), 'coach');
    assert.equal(resolveActiveStudentActorScope('hq_admin', false), 'admin');
    assert.equal(resolveActiveStudentActorScope('student', true), 'admin');
    assert.equal(resolveActiveStudentActorScope('institution_admin', false), 'institution');
    assert.equal(resolveActiveStudentActorScope('student', false), 'none');

    const independent = makeStudent({
      studentUid: 'stu-ind',
      relationKind: 'independent_coaching',
      activeCoachOrgId: null,
    });
    const institutional = makeStudent({
      studentUid: 'stu-inst',
      relationKind: 'institutional_coaching',
      orgId: 'org-beta',
      orgName: 'Beta Kurum',
      activeCoachOrgId: 'org-beta',
      membershipMode: 'full_course',
    });
    const external = makeStudent({
      studentUid: 'stu-ext',
      relationKind: 'external_coaching',
      orgId: 'org-gamma',
      orgName: 'Gamma Akademi',
      activeCoachOrgId: 'org-gamma',
      membershipMode: 'coaching_only',
    });

    assert.equal(formatStudentRelationBadge(independent).label, 'Bağımsız Koçluk');
    assert.equal(formatStudentRelationBadge(institutional).label, 'Beta Kurum • Kurum');
    assert.equal(formatStudentRelationBadge(external).label, 'Gamma Akademi • Dış Koçluk');

    assert.equal(independent.activeCoachOrgId, null);
    assert.equal(institutional.activeCoachOrgId, 'org-beta');
    assert.equal(external.activeCoachOrgId, 'org-gamma');

    const sidebarCtx = toSidebarStudentContext(institutional);
    assert.deepEqual(sidebarCtx, {
      studentUid: 'stu-inst',
      displayName: 'Deniz Kaya',
      subtitle: '12. Sınıf • SAY',
      relationBadge: 'Beta Kurum • Kurum',
    });
  }
);

registerTest(
  'Test 2: Private tutoring credit badges (remaining/total, depleted, unlimited org)',
  () => {
    const partial = formatTutoringCreditBadge({
      remainingCredits: 8,
      totalCredits: 10,
      isUnlimited: false,
    });
    assert.deepEqual(partial, { label: '8/10 Ders', tone: 'success' });

    const depleted = formatTutoringCreditBadge({
      remainingCredits: 0,
      totalCredits: 10,
      isUnlimited: false,
    });
    assert.deepEqual(depleted, { label: 'Kredi Bitti', tone: 'danger' });

    const unlimitedOrg = formatTutoringCreditBadge(
      {
        remainingCredits: null,
        totalCredits: null,
        isUnlimited: true,
      },
      'Alfa Kurum'
    );
    assert.deepEqual(unlimitedOrg, {
      label: 'Alfa Kurum • Sınırsız',
      tone: 'success',
    });
  }
);

registerTest(
  'Test 3: actorUid-isolated storage and clearAllPersistedActiveStudents',
  () => {
    const storage = new MemoryStorage();
    const keyCoachA = buildActiveStudentStorageKey('coach-A', 'coach', null);
    const keyCoachB = buildActiveStudentStorageKey('coach-B', 'coach', null);
    const unrelatedKey = 'focuson_theme_mode';

    const studentA = makeStudent({ studentUid: 'stu-A', displayName: 'Ali Yılmaz' });
    writePersistedActiveStudent(storage, keyCoachA, studentA);
    storage.setItem(unrelatedKey, 'dark');

    assert.equal(readPersistedActiveStudent(storage, keyCoachA)?.studentUid, 'stu-A');
    assert.equal(readPersistedActiveStudent(storage, keyCoachB), null);
    assert.ok(keyCoachA.startsWith(ACTIVE_STUDENT_STORAGE_PREFIX));

    clearAllPersistedActiveStudents(storage);
    assert.equal(readPersistedActiveStudent(storage, keyCoachA), null);
    assert.equal(storage.getItem(unrelatedKey), 'dark');
  }
);

registerTest(
  'Test 4: reconcileSelectedStudent clears unauthorized student and refreshes authorized item',
  () => {
    const freshStu1 = makeStudent({
      studentUid: 'stu-1',
      displayName: 'Ayşe Demir',
    });
    const freshStu2 = makeStudent({
      studentUid: 'stu-2',
      displayName: 'Mehmet Güncel',
      creditSummary: { remainingCredits: 5, totalCredits: 10, isUnlimited: false },
    });

    const staleUnauthorized = makeStudent({
      studentUid: 'stu-99',
      displayName: 'Yetkisiz Öğrenci',
    });
    assert.equal(
      reconcileSelectedStudent([freshStu1, freshStu2], staleUnauthorized, 'coach'),
      null
    );

    const staleStu2 = makeStudent({
      studentUid: 'stu-2',
      displayName: 'Mehmet Eski',
      creditSummary: { remainingCredits: 9, totalCredits: 10, isUnlimited: false },
    });
    const refreshed = reconcileSelectedStudent(
      [freshStu1, freshStu2],
      staleStu2,
      'private_tutor'
    );
    assert.equal(refreshed?.displayName, 'Mehmet Güncel');
    assert.equal(refreshed?.creditSummary?.remainingCredits, 5);
  }
);

registerTest(
  'Test 5: Parent auto-selects first approved child and preserves valid persisted selection',
  () => {
    const child1 = makeStudent({
      studentUid: 'child-1',
      displayName: 'Birinci Çocuk',
      relationKind: 'family_child',
    });
    const child2 = makeStudent({
      studentUid: 'child-2',
      displayName: 'İkinci Çocuk',
      relationKind: 'family_child',
    });

    const autoSelected = reconcileSelectedStudent([child1, child2], null, 'parent');
    assert.equal(autoSelected?.studentUid, 'child-1');

    const preserved = reconcileSelectedStudent([child1, child2], child2, 'parent');
    assert.equal(preserved?.studentUid, 'child-2');
  }
);

registerTest(
  'Test 6: Turkish-aware filterSelectableStudents matches İ/i and Ş/ş',
  () => {
    const list = [
      makeStudent({ studentUid: 's-1', displayName: 'İsmail Çelik' }),
      makeStudent({ studentUid: 's-2', displayName: 'Şeyma Öz' }),
      makeStudent({ studentUid: 's-3', displayName: 'Caner Aydın' }),
    ];

    const matchedIsmail = filterSelectableStudents(list, 'ismail');
    assert.equal(matchedIsmail.length, 1);
    assert.equal(matchedIsmail[0]?.studentUid, 's-1');

    const matchedSeyma = filterSelectableStudents(list, 'şeyma');
    assert.equal(matchedSeyma.length, 1);
    assert.equal(matchedSeyma[0]?.studentUid, 's-2');
  }
);

let failedCount = 0;
for (const entry of tests) {
  try {
    entry.run();
    console.log(`PASS: ${entry.name}`);
  } catch (error) {
    failedCount += 1;
    console.error(`FAIL: ${entry.name}`);
    console.error(error);
  }
}

if (failedCount > 0) {
  console.error(`\n${failedCount} / ${tests.length} tests failed.`);
  process.exit(1);
}

console.log(`\nALL ${tests.length} ACTIVE-STUDENT-STORE TESTS PASSED.`);
