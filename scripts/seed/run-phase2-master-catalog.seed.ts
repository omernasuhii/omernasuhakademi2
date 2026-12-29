// FILE: scripts/seed/run-phase2-master-catalog.seed.ts
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { loadFocusonAssessmentTemplates } from '../../src/lib/data/assessments/load-focuson-assessments';

const LIVE_PRODUCTION_PROJECT_IDS = new Set<string>([
  'gen-lang-client-0140076974',
  'omernasuhakademi-prod',
]);
const BATCH_SIZE = 400;

interface CliOptions {
  target: 'emulator' | 'staging' | null;
  dryRun: boolean;
  projectId: string;
  databaseId: string;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    target: null,
    dryRun: false,
    projectId: process.env.FIREBASE_PROJECT_ID ?? 'demo-egitim-staging',
    databaseId: process.env.FIRESTORE_DATABASE_ID ?? '(default)',
  };
  for (const arg of argv) {
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--target=emulator') {
      opts.target = 'emulator';
    } else if (arg === '--target=staging') {
      opts.target = 'staging';
    } else if (arg.startsWith('--project=')) {
      opts.projectId = arg.split('=')[1]?.trim() || opts.projectId;
    } else if (arg.startsWith('--database=')) {
      opts.databaseId = arg.split('=')[1]?.trim() || opts.databaseId;
    }
  }
  return opts;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.target) {
    console.error('[ÜRETİM KORUMA KİLİDİ] --target=emulator veya --target=staging zorunludur.');
    process.exit(1);
  }
  if (opts.target === 'staging' && LIVE_PRODUCTION_PROJECT_IDS.has(opts.projectId)) {
    console.error(`[ÜRETİM KORUMA KİLİDİ] "${opts.projectId}" canlı üretimdir; seed yasaktır.`);
    process.exit(1);
  }
  if (opts.target === 'emulator' && !opts.dryRun && !process.env.FIRESTORE_EMULATOR_HOST) {
    process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
  }

  const templates = await loadFocusonAssessmentTemplates();
  console.log(`${templates.length} envanter şablonu hazır (dryRun=${String(opts.dryRun)}).`);
  if (opts.dryRun) {
    return;
  }

  const app = getApps().length > 0 ? getApp() : initializeApp({ projectId: opts.projectId });
  const db = getFirestore(app, opts.databaseId);

  for (let i = 0; i < templates.length; i += BATCH_SIZE) {
    const batch = db.batch();
    for (const tpl of templates.slice(i, i + BATCH_SIZE)) {
      batch.set(db.collection('assessment_templates').doc(tpl.id), {
        ...tpl,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
  }
  console.log('assessment_templates yazıldı. Müfredat/kaynak/tercih/RAG için Admin > Katalog İçe Aktar > "FocusON Master Verisini Yükle" kullanılır.');
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
