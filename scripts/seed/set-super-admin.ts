// FILE: scripts/seed/set-super-admin.ts
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { USER_STATUSES } from '../../src/lib/types/constants';

const LIVE_PRODUCTION_PROJECT_IDS = new Set<string>([
  'gen-lang-client-0140076974',
  'omernasuhakademi-prod',
]);

interface CliOptions {
  target: 'emulator' | 'staging' | null;
  uid: string | null;
  email: string | null;
  projectId: string;
  databaseId: string;
  dryRun: boolean;
}

function parseCliArgs(argv: string[]): CliOptions {
  let target: 'emulator' | 'staging' | null = null;
  let uid: string | null = null;
  let email: string | null = null;
  let projectId = process.env.FIREBASE_PROJECT_ID ?? 'demo-egitim-staging';
  let databaseId = process.env.FIRESTORE_DATABASE_ID ?? '(default)';
  let dryRun = false;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--target=')) {
      const val = arg.split('=')[1]?.trim();
      if (val === 'emulator' || val === 'staging') {
        target = val;
      }
    } else if (arg.startsWith('--uid=')) {
      uid = arg.split('=')[1]?.trim() ?? null;
    } else if (arg.startsWith('--email=')) {
      email = arg.split('=')[1]?.trim() ?? null;
    } else if (arg.startsWith('--project=')) {
      projectId = arg.split('=')[1]?.trim() || projectId;
    } else if (arg.startsWith('--database=')) {
      databaseId = arg.split('=')[1]?.trim() || databaseId;
    }
  }

  return { target, uid, email, projectId, databaseId, dryRun };
}

function enforceNonProductionSafetyLock(options: CliOptions): void {
  if (!options.target) {
    console.error(
      '[GÜVENLİK KİLİDİ] Eksik parametre: "--target=emulator" veya "--target=staging" zorunludur.'
    );
    process.exit(1);
  }

  const isEmulatorEnv = Boolean(
    process.env.FIRESTORE_EMULATOR_HOST ||
      process.env.FIREBASE_AUTH_EMULATOR_HOST
  );

  if (options.target === 'emulator' && !options.dryRun && !isEmulatorEnv) {
    process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
  }

  if (
    options.target === 'staging' &&
    LIVE_PRODUCTION_PROJECT_IDS.has(options.projectId)
  ) {
    console.error(
      `[ÜRETİM KORUMA KİLİDİ] "${options.projectId}" canlı üretim projesidir! Canlı veritabanına SuperAdmin scripti çalıştırılamaz.`
    );
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const options = parseCliArgs(process.argv.slice(2));
  enforceNonProductionSafetyLock(options);

  if (!options.uid && !options.email) {
    console.error(
      '[HATA] Lütfen "--uid=<UID>" veya "--email=<EMAIL>" argümanlarından birini verin.'
    );
    process.exit(1);
  }

  const targetClaims = {
    isSuperAdmin: true,
    isHqAdmin: true,
    role: 'super_admin',
  };

  if (options.dryRun) {
    console.log(
      JSON.stringify(
        {
          mode: 'DRY_RUN',
          target: options.target,
          projectId: options.projectId,
          uid: options.uid,
          email: options.email,
          claimsToAssign: targetClaims,
          userDocPatch: {
            status: USER_STATUSES.ACTIVE,
            isDeleted: false,
          },
        },
        null,
        2
      )
    );
    return;
  }

  const app = getApps().length
    ? getApp()
    : initializeApp({ projectId: options.projectId });
  const adminAuth = getAuth(app);
  const db =
    options.databaseId && options.databaseId !== '(default)'
      ? getFirestore(app, options.databaseId)
      : getFirestore(app);

  const userRecord = options.uid
    ? await adminAuth.getUser(options.uid)
    : await adminAuth.getUserByEmail(options.email!);

  const existingClaims = userRecord.customClaims ?? {};
  await adminAuth.setCustomUserClaims(userRecord.uid, {
    ...existingClaims,
    ...targetClaims,
  });

  await db
    .collection('users')
    .doc(userRecord.uid)
    .set(
      {
        uid: userRecord.uid,
        email: userRecord.email ?? options.email ?? '',
        emailVerified: userRecord.emailVerified,
        status: USER_STATUSES.ACTIVE,
        isDeleted: false,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

  console.log(
    `[BAŞARILI] "${userRecord.uid}" (${userRecord.email ?? '-'}) hesabına { isSuperAdmin: true, isHqAdmin: true } Custom Claims atandı ve users/${userRecord.uid} aktif olarak doğrulandı.`
  );
}

main().catch((err: unknown) => {
  console.error('[set-super-admin HATA]', err);
  process.exit(1);
});
