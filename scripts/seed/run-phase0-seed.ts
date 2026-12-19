// FILE: scripts/seed/run-phase0-seed.ts
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import {
  buildI18nTranslationsSeedData,
  buildSiteBlueprintSeedData,
  seedI18nAndBlueprint,
} from './i18n-blueprint.seed';
import { buildRbacRolesSeedData, seedRbacRoles } from './rbac-roles.seed';
import {
  buildSystemSettingsSeedData,
  seedSystemSettings,
} from './system-settings.seed';

const LIVE_PRODUCTION_PROJECT_IDS = new Set<string>([
  'gen-lang-client-0140076974',
  'omernasuhakademi-prod',
]);

export interface SeedRunnerOptions {
  target: 'emulator' | 'staging' | null;
  dryRun: boolean;
  projectId: string;
  databaseId: string;
}

export function parseSeedCliArgs(argv: string[]): SeedRunnerOptions {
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

export function enforceProductionGuard(options: SeedRunnerOptions): void {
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

async function runPhase0Seed(): Promise<void> {
  const options = parseSeedCliArgs(process.argv.slice(2));
  enforceProductionGuard(options);

  const rolesData = buildRbacRolesSeedData();
  const settingsData = buildSystemSettingsSeedData();
  const i18nData = buildI18nTranslationsSeedData();
  const blueprintData = buildSiteBlueprintSeedData();

  if (options.dryRun) {
    console.log('==========================================================');
    console.log(' FAZ 0 SEED — DRY-RUN RAPORU (VERİTABANINA YAZMA YAPILMADI)');
    console.log('==========================================================');
    console.log(`Hedef Ortam          : ${options.target}`);
    console.log(`Proje ID             : ${options.projectId}`);
    console.log(`rbac_roles           : ${rolesData.length} doküman`);
    console.log(`system_settings      : ${settingsData.length} doküman`);
    console.log(`i18n_translations    : ${i18nData.length} doküman`);
    console.log(`system_site_blueprint: ${blueprintData.length} doküman`);
    console.log(
      `TOPLAM YAZILACAK     : ${
        rolesData.length +
        settingsData.length +
        i18nData.length +
        blueprintData.length
      } doküman`
    );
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

  const rolesResult = await seedRbacRoles(db, { dryRun: false });
  const settingsResult = await seedSystemSettings(db, { dryRun: false });
  const i18nBlueprintResult = await seedI18nAndBlueprint(db, { dryRun: false });

  console.log('==========================================================');
  console.log(' FAZ 0 İDEMPOTENT SEED BAŞARIYLA TAMAMLANDI');
  console.log('==========================================================');
  console.log(`Hedef Ortam          : ${options.target}`);
  console.log(`rbac_roles           : ${rolesResult.count} doküman yazıldı`);
  console.log(`system_settings      : ${settingsResult.count} doküman yazıldı`);
  console.log(
    `i18n_translations    : ${i18nBlueprintResult.i18nCount} doküman yazıldı`
  );
  console.log(
    `system_site_blueprint: ${i18nBlueprintResult.blueprintCount} doküman yazıldı`
  );
  console.log('==========================================================');
}

runPhase0Seed().catch((err: unknown) => {
  console.error('[run-phase0-seed HATA]', err);
  process.exit(1);
});
