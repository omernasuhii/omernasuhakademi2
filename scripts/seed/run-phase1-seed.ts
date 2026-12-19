// FILE: scripts/seed/run-phase1-seed.ts
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import {
  buildI18nTranslationsSeedData,
  buildSiteBlueprintSeedData,
  seedI18nAndBlueprint,
} from './i18n-blueprint.seed';
import {
  buildPhase1CurriculumSeedData,
  seedPhase1Curriculum,
} from './phase1-curriculum.seed';
import {
  buildPhase1EcosystemSeedData,
  seedPhase1Ecosystem,
} from './phase1-ecosystem.seed';
import { buildRbacRolesSeedData, seedRbacRoles } from './rbac-roles.seed';
import {
  buildSystemSettingsSeedData,
  seedSystemSettings,
} from './system-settings.seed';

const LIVE_PRODUCTION_PROJECT_IDS = new Set<string>([
  'gen-lang-client-0140076974',
  'omernasuhakademi-prod',
]);

export interface Phase1SeedCliOptions {
  target: 'emulator' | 'staging' | null;
  dryRun: boolean;
  projectId: string;
  databaseId: string;
}

export function parsePhase1CliArgs(argv: string[]): Phase1SeedCliOptions {
  let target: 'emulator' | 'staging' | null = null;
  let dryRun = false;
  let projectId = process.env.FIREBASE_PROJECT_ID ?? 'demo-egitim-staging';
  let databaseId = process.env.FIRESTORE_DATABASE_ID ?? '(default)';

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--target=')) {
      const val = arg.split('=')[1]?.trim();
      if (val === 'emulator' || val === 'staging') {
        target = val;
      }
    } else if (arg.startsWith('--project=')) {
      projectId = arg.split('=')[1]?.trim() || projectId;
    } else if (arg.startsWith('--database=')) {
      databaseId = arg.split('=')[1]?.trim() || databaseId;
    }
  }

  return { target, dryRun, projectId, databaseId };
}

export function enforcePhase1ProductionGuard(options: Phase1SeedCliOptions): void {
  if (!options.target) {
    console.error(
      '[ÜRETİM KORUMA KİLİDİ] "--target=emulator" veya "--target=staging" parametresi zorunludur. İşlem durduruldu.'
    );
    process.exit(1);
  }

  if (
    options.target === 'staging' &&
    LIVE_PRODUCTION_PROJECT_IDS.has(options.projectId)
  ) {
    console.error(
      `[ÜRETİM KORUMA KİLİDİ] Hedef proje ("${options.projectId}") canlı üretim veritabanıdır! Canlı ortama seed yazılması kesinlikle yasaktır.`
    );
    process.exit(1);
  }

  if (options.target === 'emulator' && !options.dryRun) {
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
      process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    }
  }
}

async function runPhase1Seed(): Promise<void> {
  const options = parsePhase1CliArgs(process.argv.slice(2));
  enforcePhase1ProductionGuard(options);

  const rolesData = buildRbacRolesSeedData();
  const settingsData = buildSystemSettingsSeedData();
  const i18nData = buildI18nTranslationsSeedData();
  const blueprintData = buildSiteBlueprintSeedData();
  const currBundle = buildPhase1CurriculumSeedData();
  const ecoBundle = buildPhase1EcosystemSeedData();

  const summaryCounts: Record<string, number> = {
    rbac_roles: rolesData.length,
    system_settings: settingsData.length,
    i18n_translations: i18nData.length,
    system_site_blueprint: blueprintData.length,
    curriculum_levels: currBundle.levels.length,
    curriculum_subjects: currBundle.subjects.length,
    curriculum_topics: currBundle.topics.length,
    curriculum_task_types: currBundle.taskTypes.length,
    academic_calendar: currBundle.calendarEvents.length,
    resources_catalog: currBundle.resourcesCatalog.length,
    assessment_templates: ecoBundle.assessmentTemplates.length,
    organizations: ecoBundle.organizations.length,
    coupons: ecoBundle.coupons.length,
    users: ecoBundle.users.length,
    memberships: ecoBundle.memberships.length,
    provider_profiles: ecoBundle.providerProfiles.length,
    subscriptions: ecoBundle.subscriptions.length,
    announcements: ecoBundle.announcements.length,
    marketing_assets: ecoBundle.marketingAssets.length,
  };

  const totalDocs = Object.values(summaryCounts).reduce((a, b) => a + b, 0);

  if (options.dryRun) {
    console.log('==========================================================');
    console.log(' FAZ 1 KAPANIŞ MASTER SEED — DRY-RUN RAPORU (YAZMA YOK)');
    console.log('==========================================================');
    console.log(`Hedef Ortam : ${options.target}`);
    console.log(`Proje ID    : ${options.projectId}`);
    for (const [col, count] of Object.entries(summaryCounts)) {
      console.log(`  ${col.padEnd(24, ' ')}: ${count} doküman`);
    }
    console.log(`TOPLAM      : ${totalDocs} doküman`);
    console.log('==========================================================');
    return;
  }

  const app = getApps().length
    ? getApp()
    : initializeApp({ projectId: options.projectId });
  const db =
    options.databaseId && options.databaseId !== '(default)'
      ? getFirestore(app, options.databaseId)
      : getFirestore(app);

  await seedRbacRoles(db, { dryRun: false });
  await seedSystemSettings(db, { dryRun: false });
  await seedI18nAndBlueprint(db, { dryRun: false });
  const currResult = await seedPhase1Curriculum(db);
  const ecoResult = await seedPhase1Ecosystem(db);

  console.log('==========================================================');
  console.log(' FAZ 1 KAPANIŞ MASTER SEED BAŞARIYLA TAMAMLANDI');
  console.log('==========================================================');
  console.log(`Hedef Ortam : ${options.target}`);
  console.log(`Proje ID    : ${options.projectId}`);
  console.log('Faz 0 Çekirdek + Faz 1 Master Verisi Yazıldı:');
  for (const [col, count] of Object.entries({ ...currResult, ...ecoResult })) {
    console.log(`  ${col.padEnd(24, ' ')}: ${count} doküman`);
  }
  console.log('==========================================================');
}

runPhase1Seed().catch((err: unknown) => {
  console.error('[run-phase1-seed HATA]', err);
  process.exit(1);
});
