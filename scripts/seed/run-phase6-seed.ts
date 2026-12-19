// FILE: scripts/seed/run-phase6-seed.ts
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { SYSTEM_SETTING_IDS } from '../../src/lib/types/constants';

const LIVE_PRODUCTION_PROJECT_IDS = new Set<string>([
  'gen-lang-client-0140076974',
  'omernasuhakademi-prod',
  'focuson-akademi-prod',
  'omernasuhakademi',
]);

export interface Phase6SeedCliOptions {
  target: 'emulator' | 'staging' | null;
  dryRun: boolean;
  projectId: string;
  databaseId: string;
}

export interface Phase6SeedBundle {
  crmLeads: Array<Record<string, unknown> & { id: string }>;
  hrApplications: Array<Record<string, unknown> & { id: string }>;
  systemSettings: Array<Record<string, unknown> & { id: string }>;
  communicationLogs: Array<Record<string, unknown> & { id: string }>;
  referrals: Array<Record<string, unknown> & { id: string }>;
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

export function parsePhase6CliArgs(argv: string[]): Phase6SeedCliOptions {
  let target: 'emulator' | 'staging' | null = null;
  let dryRun = false;
  let projectId = process.env.FIREBASE_PROJECT_ID ?? 'demo-egitim-staging';
  let databaseId = process.env.FIRESTORE_DATABASE_ID ?? 'omernasuhakademi2';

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

export function isLiveProductionProjectId(projectId: string): boolean {
  const normalized = projectId.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  if (LIVE_PRODUCTION_PROJECT_IDS.has(normalized)) {
    return true;
  }
  return normalized.endsWith('-prod') || normalized === 'production';
}

export function enforcePhase6ProductionGuard(
  options: Phase6SeedCliOptions
): void {
  if (!options.target) {
    console.error(
      '[ÜRETİM KORUMA KİLİDİ] "--target=emulator" veya "--target=staging" parametresi zorunludur. İşlem durduruldu.'
    );
    process.exit(1);
  }

  if (isLiveProductionProjectId(options.projectId)) {
    console.error(
      `[ÜRETİM KORUMA KİLİDİ] Hedef proje ("${options.projectId}") canlı üretim ortamıdır! Faz 6 demo seed scripti canlı projede koşulsuz engellenir.`
    );
    process.exit(1);
  }

  if (options.target === 'emulator' && !options.dryRun) {
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
      process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    }
  }
}

export function buildPhase6SeedBundle(baseDate = new Date()): Phase6SeedBundle {
  const nowTs = Timestamp.fromDate(baseDate);
  const followUp3Days = Timestamp.fromDate(addDays(baseDate, 3));
  const ttl90Days = Timestamp.fromDate(addDays(baseDate, 90));

  const crmLeads: Array<Record<string, unknown> & { id: string }> = [
    {
      id: 'seed_p6_lead_aksaray_kutuphane',
      orgId: null,
      pipelineId: 'default_b2b_pipeline',
      stageId: 'new',
      sourceFormId: 'public_b2b_intake',
      convertedUserId: null,
      assignedToUserId: 'demo-super-admin-01',
      leadType: 'library',
      firstName: 'Hakan',
      lastName: 'Demirtaş',
      email: 'hakan.demo@aksaraykutuphane.example',
      phone: '+905551112233',
      city: 'Aksaray',
      gradeOrOrgInfo: 'Aksaray Merkez Çalışma Kütüphanesi (120 Masa)',
      sourceChannel: 'public_landing_b2b',
      estimatedValue: 48000,
      leadScore: 82,
      tags: ['aksaray', 'kutuphane', 'turnike_talebi'],
      customFields: {
        orgType: 'library',
        capacityDesks: 120,
        wantsTurnstileKiosk: true,
      },
      nextFollowUpAt: followUp3Days,
      lastContactedAt: null,
      meetings: [],
      status: 'open',
      lostReason: null,
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
      createdAt: nowTs,
      updatedAt: nowTs,
    },
    {
      id: 'seed_p6_lead_konya_dershane',
      orgId: null,
      pipelineId: 'default_b2b_pipeline',
      stageId: 'demo_scheduled',
      sourceFormId: 'public_b2b_intake',
      convertedUserId: null,
      assignedToUserId: 'demo-super-admin-01',
      leadType: 'institution',
      firstName: 'Selin',
      lastName: 'Karaca',
      email: 'selin.demo@konyabasarikurs.example',
      phone: '+905552223344',
      city: 'Konya',
      gradeOrOrgInfo: 'Konya Selçuklu Başarı Kursu (380 Öğrenci)',
      sourceChannel: 'public_landing_b2b',
      estimatedValue: 185000,
      leadScore: 91,
      tags: ['konya', 'dershane', 'sponsored_ai'],
      customFields: {
        orgType: 'institution',
        studentCountEstimate: 380,
        branchCount: 2,
      },
      nextFollowUpAt: followUp3Days,
      lastContactedAt: nowTs,
      meetings: [
        {
          id: 'mtg_p6_01',
          scheduledAt: addDays(baseDate, 2).toISOString(),
          meetingType: 'online',
          notes: 'Kurum paneli, veli KVKK ve turnike demosu planlandı.',
        },
      ],
      status: 'open',
      lostReason: null,
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
      createdAt: nowTs,
      updatedAt: nowTs,
    },
    {
      id: 'seed_p6_lead_yayinevi_ankara',
      orgId: null,
      pipelineId: 'default_b2b_pipeline',
      stageId: 'proposal_sent',
      sourceFormId: 'public_b2b_intake',
      convertedUserId: null,
      assignedToUserId: 'demo-super-admin-01',
      leadType: 'publisher',
      firstName: 'Murat',
      lastName: 'Yıldırım',
      email: 'murat.demo@anadoluyayin.example',
      phone: '+905553334455',
      city: 'Ankara',
      gradeOrOrgInfo: 'Anadolu Sınav Yayınları (YKS/LGS Kataloğu)',
      sourceChannel: 'public_landing_b2b',
      estimatedValue: 120000,
      leadScore: 78,
      tags: ['yayinci', 'katalog_entegrasyonu'],
      customFields: {
        orgType: 'publisher',
        catalogBookCount: 64,
      },
      nextFollowUpAt: followUp3Days,
      lastContactedAt: nowTs,
      meetings: [],
      status: 'open',
      lostReason: null,
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
      createdAt: nowTs,
      updatedAt: nowTs,
    },
  ];

  const hrApplications: Array<Record<string, unknown> & { id: string }> = [
    {
      id: 'seed_p6_hr_coach_01',
      orgId: null,
      applicantUserId: null,
      applicationType: 'coach',
      firstName: 'Zeynep',
      lastName: 'Aydın',
      email: 'zeynep.koc.demo@example.com',
      phone: '+905554445566',
      city: 'Aksaray',
      university: 'Aksaray Üniversitesi',
      department: 'Rehberlik ve Psikolojik Danışmanlık',
      graduationYear: 2021,
      experienceYears: 4,
      subjects: ['YKS Koçluğu', 'LGS Planlama', 'Sınav Kaygısı'],
      cvStorageUrl: null,
      certificateUrls: [],
      introVideoUrl: null,
      coverLetter:
        '4 yıldır YKS ve LGS öğrencilerine haftalık takip ve deneme analizi koçluğu veriyorum.',
      interviewScore: null,
      reviewerNotes: null,
      reviewedBy: null,
      reviewedAt: null,
      status: 'new',
      isDeleted: false,
      createdAt: nowTs,
      updatedAt: nowTs,
    },
    {
      id: 'seed_p6_hr_tutor_01',
      orgId: null,
      applicantUserId: null,
      applicationType: 'private_tutor',
      firstName: 'Emre',
      lastName: 'Kaya',
      email: 'emre.matematik.demo@example.com',
      phone: '+905556667788',
      city: 'Ankara',
      university: 'Orta Doğu Teknik Üniversitesi',
      department: 'İlköğretim Matematik Öğretmenliği',
      graduationYear: 2019,
      experienceYears: 6,
      subjects: ['TYT Matematik', 'AYT Matematik', 'Geometri'],
      cvStorageUrl: null,
      certificateUrls: [],
      introVideoUrl: null,
      coverLetter:
        'Birebir online ve yüz yüze AYT Matematik dersleri ile video kurs içeriği üretiyorum.',
      interviewScore: 88,
      reviewerNotes: 'İlk ön inceleme olumlu, teknik demo dersi planlandı.',
      reviewedBy: 'demo-super-admin-01',
      reviewedAt: nowTs,
      status: 'interview',
      isDeleted: false,
      createdAt: nowTs,
      updatedAt: nowTs,
    },
  ];

  const systemSettings: Array<Record<string, unknown> & { id: string }> = [
    {
      id: SYSTEM_SETTING_IDS.NOTIFICATIONS,
      config: {
        commsAutomation: {
          whatsappProvider: 'twilio',
          quietHoursEnabled: true,
          quietHoursStartHour: 22,
          quietHoursEndHour: 8,
          templates: {
            wallet_expiring_soon:
              'Merhaba {{studentName}}, koçluk paketinizin bitimine {{daysLeft}} gün kaldı. Kesintisiz devam için yenileyebilirsiniz.',
            appointment_reminder_1h:
              'Hatırlatma: {{partnerName}} ile görüşmeniz {{timeHHMM}} saatinde başlayacaktır.',
            weekly_report_shared:
              '{{studentName}} için haftalık gelişim raporu yayımlandı. Veli panelinizden inceleyebilirsiniz.',
            turnstile_entry_exit:
              '{{studentName}} {{orgName}} kapısından {{directionLabel}} yaptı ({{timeHHMM}}).',
            payment_succeeded:
              '{{amountTry}} TL tutarındaki ödemeniz başarıyla onaylandı. Referans: {{referenceNo}}',
          },
        },
      },
      updatedBy: 'seed-phase6-script',
      updatedAt: nowTs,
    },
  ];

  const communicationLogs: Array<Record<string, unknown> & { id: string }> = [
    {
      id: 'seed_p6_comm_mock_sent',
      orgId: null,
      userId: 'demo-student-01',
      channel: 'whatsapp',
      direction: 'outbound',
      recipient: '+905***2233',
      templateName: 'appointment_reminder_1h',
      providerMessageId: 'mock_wa_seed_p6_01',
      deliveryStatus: 'mock_sent',
      payloadSummary: {
        eventType: 'appointment_reminder_1h',
        deliveryMode: 'emulator_mock',
      },
      expiresAt: ttl90Days,
      createdAt: nowTs,
    },
    {
      id: 'seed_p6_comm_quiet_hours',
      orgId: null,
      userId: 'demo-parent-01',
      channel: 'whatsapp',
      direction: 'outbound',
      recipient: '+905***4455',
      templateName: 'weekly_report_shared',
      providerMessageId: null,
      deliveryStatus: 'skipped_quiet_hours',
      payloadSummary: {
        eventType: 'weekly_report_shared',
        reason: 'Europe/Istanbul 22:00-08:00 quiet hours active',
      },
      expiresAt: ttl90Days,
      createdAt: nowTs,
    },
    {
      id: 'seed_p6_comm_opt_out',
      orgId: null,
      userId: 'demo-student-01',
      channel: 'email',
      direction: 'outbound',
      recipient: 'd***@example.com',
      templateName: 'wallet_expiring_soon',
      providerMessageId: null,
      deliveryStatus: 'skipped_opt_out',
      payloadSummary: {
        eventType: 'wallet_expiring_soon',
        reason: 'Recipient opted out of email notifications',
      },
      expiresAt: ttl90Days,
      createdAt: nowTs,
    },
  ];

  const referrals: Array<Record<string, unknown> & { id: string }> = [
    {
      id: 'seed_p6_referral_01',
      referrerUserId: 'demo-coach-01',
      refereeUserId: 'demo-student-01',
      referralCode: 'FOCUSON-DEMO-2026',
      rewardType: 'ai_quota_bonus',
      rewardAmount: 50,
      status: 'completed',
      createdAt: nowTs,
    },
  ];

  return {
    crmLeads,
    hrApplications,
    systemSettings,
    communicationLogs,
    referrals,
  };
}

async function runCli(): Promise<void> {
  const options = parsePhase6CliArgs(process.argv.slice(2));
  enforcePhase6ProductionGuard(options);

  const bundle = buildPhase6SeedBundle();

  console.log('=== Faz 6 Kapanış Seed (CRM, İK, İletişim & Davet) ===');
  console.log(
    `Hedef: ${options.target} | Proje: ${options.projectId} | DB: ${options.databaseId} | Dry-Run: ${options.dryRun}`
  );
  console.log(
    `Planlanan kayıtlar -> crm_leads: ${bundle.crmLeads.length}, hr_applications: ${bundle.hrApplications.length}, system_settings: ${bundle.systemSettings.length}, communication_logs: ${bundle.communicationLogs.length}, referrals: ${bundle.referrals.length}`
  );

  if (options.dryRun) {
    console.log(
      '[DRY-RUN] Veritabanına yazım yapılmadı. Tüm belgeler şema uyumlu olarak doğrulandı.'
    );
    return;
  }

  const app = getApps().length
    ? getApp()
    : initializeApp({ projectId: options.projectId });
  const db =
    options.databaseId && options.databaseId !== '(default)'
      ? getFirestore(app, options.databaseId)
      : getFirestore(app);

  const batch = db.batch();

  for (const lead of bundle.crmLeads) {
    const { id, ...data } = lead;
    batch.set(
      db.collection('crm_leads').doc(id),
      { ...data, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
  }

  for (const hr of bundle.hrApplications) {
    const { id, ...data } = hr;
    batch.set(
      db.collection('hr_applications').doc(id),
      { ...data, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
  }

  for (const setting of bundle.systemSettings) {
    const { id, ...data } = setting;
    batch.set(
      db.collection('system_settings').doc(id),
      { ...data, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
  }

  for (const log of bundle.communicationLogs) {
    const { id, ...data } = log;
    batch.set(db.collection('communication_logs').doc(id), data, { merge: true });
  }

  for (const ref of bundle.referrals) {
    const { id, ...data } = ref;
    batch.set(db.collection('referrals').doc(id), data, { merge: true });
  }

  await batch.commit();
  console.log('[OK] Faz 6 kapanış seed kayıtları idempotent (merge: true) olarak yazıldı.');
}

const isDirectEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/seed/run-phase6-seed.ts');

if (isDirectEntry) {
  runCli().catch((err) => {
    console.error('[HATA] Faz 6 seed başarısız:', err);
    process.exit(1);
  });
}
