// FILE: scripts/seed/phase1-ecosystem.seed.ts
import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { ROLE_IDS } from '../../src/lib/types/constants';
import { buildMembershipId } from '../../src/lib/utils/ids';

export interface Phase1EcosystemSeedBundle {
  assessmentTemplates: Array<Record<string, unknown> & { id: string }>;
  organizations: Array<Record<string, unknown> & { id: string }>;
  coupons: Array<Record<string, unknown> & { id: string }>;
  users: Array<Record<string, unknown> & { uid: string }>;
  memberships: Array<Record<string, unknown> & { id: string }>;
  providerProfiles: Array<Record<string, unknown> & { id: string }>;
  subscriptions: Array<Record<string, unknown> & { id: string }>;
  announcements: Array<Record<string, unknown> & { id: string }>;
  marketingAssets: Array<Record<string, unknown> & { id: string }>;
}

export function buildPhase1EcosystemSeedData(): Phase1EcosystemSeedBundle {
  const futureDemoDate = Timestamp.fromMillis(Date.now() + 72 * 3_600_000);
  const nextMonthDate = Timestamp.fromMillis(Date.now() + 30 * 86_400_000);
  const nextYearDate = Timestamp.fromMillis(Date.now() + 365 * 86_400_000);
  const nowTs = Timestamp.now();

  const assessmentTemplates = [
    {
      id: 'tpl_vark_learning_style',
      orgId: null,
      code: 'vark_learning_style',
      title: 'VARK Öğrenme Stilleri Envanteri',
      description: 'Görsel (V), İşitsel (A), Okuma-Yazma (R) ve Kinestetik (K) baskın öğrenme kanalını belirler.',
      category: 'learning_style',
      version: 1,
      scoringMode: 'dominant_dimension',
      questions: [
        {
          id: 'q1',
          order: 1,
          text: 'Yeni bir konuyu öğrenirken en hızlı nasıl kavrarsınız?',
          questionType: 'single_choice',
          options: [
            { value: 'v', label: 'Şema, grafik ve renkli zihin haritaları görerek', scoreWeight: 1, dimensionKey: 'V' },
            { value: 'a', label: 'Sesli dinleyerek veya birine anlatarak', scoreWeight: 1, dimensionKey: 'A' },
            { value: 'r', label: 'Detaylı özet notlar okuyup yazarak', scoreWeight: 1, dimensionKey: 'R' },
            { value: 'k', label: 'Doğrudan pratik soru çözüp deneyerek', scoreWeight: 1, dimensionKey: 'K' },
          ],
        },
        {
          id: 'q2',
          order: 2,
          text: 'Deneme sınavında unuttuğunuz bir bilgiyi hatırlarken gözünüzün önüne ne gelir?',
          questionType: 'single_choice',
          options: [
            { value: 'v', label: 'Sayfadaki tablonun yeri ve şekli', scoreWeight: 1, dimensionKey: 'V' },
            { value: 'a', label: 'Öğretmenin derste kurduğu cümlenin sesi', scoreWeight: 1, dimensionKey: 'A' },
            { value: 'r', label: 'Kendi defterime yazdığım madde başlıkları', scoreWeight: 1, dimensionKey: 'R' },
            { value: 'k', label: 'Soruyu çözerken yaptığım işlem adımları', scoreWeight: 1, dimensionKey: 'K' },
          ],
        },
      ],
      resultRules: [
        { id: 'r_v', dimensionKey: 'V', minScore: 0, maxScore: 100, label: 'Görsel Öğrenen (Visual)', interpretation: 'Diyagram, renk kodlama ve video destekli çalışma yüksek verim sağlar.' },
        { id: 'r_a', dimensionKey: 'A', minScore: 0, maxScore: 100, label: 'İşitsel Öğrenen (Auditory)', interpretation: 'Sesli tekrar, tartışma ve koç görüşmeleri öğrenmeyi hızlandırır.' },
        { id: 'r_r', dimensionKey: 'R', minScore: 0, maxScore: 100, label: 'Okuma-Yazma Odaklı (Read/Write)', interpretation: 'Özet çıkarma ve yazılı soru bankası takibi en güçlü yöntemdir.' },
        { id: 'r_k', dimensionKey: 'K', minScore: 0, maxScore: 100, label: 'Kinestetik Öğrenen (Kinesthetic)', interpretation: 'Uygulamalı soru çözümü ve zamanlı deneme blokları önerilir.' },
      ],
      aiPromptTemplate: 'Öğrenci {{studentName}} için {{templateTitle}} sonucu: {{resultLabel}}. Boyutlar: {{dimensionScoresJson}}',
      isActive: true,
      createdBy: 'seed_system',
      isDeleted: false,
    },
    {
      id: 'tpl_exam_anxiety_scale',
      orgId: null,
      code: 'exam_anxiety_scale',
      title: 'Sınav Kaygısı ve Zaman Baskısı Ölçeği',
      description: '5’li Likert ölçeğiyle sınav anı kaygı düzeyini ve odaklanma dengesini ölçer.',
      category: 'exam_anxiety',
      version: 1,
      scoringMode: 'likert_sum',
      questions: [
        { id: 'ax1', order: 1, text: 'Deneme sınavı yaklaştığında kalp atışım hızlanır ve heyecanlanırım.', questionType: 'likert_5', dimensionKey: 'anxiety' },
        { id: 'ax2', order: 2, text: 'Sınav süresinin yetmeyeceği endişesiyle bildiğim soruları atlarım.', questionType: 'likert_5', dimensionKey: 'anxiety' },
        { id: 'ax3', order: 3, text: 'Sınav sırasında sakin kalıp turlama tekniğini uygulayabilirim.', questionType: 'likert_5', dimensionKey: 'anxiety', reverseScored: true },
      ],
      resultRules: [
        { id: 'low', minScore: 3, maxScore: 7, label: 'Düşük / Dengeli Kaygı', interpretation: 'Sınav stresi yapıcı düzeyde ve kontrol altında.' },
        { id: 'mid', minScore: 8, maxScore: 11, label: 'Orta Düzey Sınav Kaygısı', interpretation: 'Süre yönetimi ve nefes egzersizi koçluk planına eklenebilir.' },
        { id: 'high', minScore: 12, maxScore: 15, label: 'Yüksek Sınav Kaygısı', interpretation: 'Koç ve PDR desteğiyle deneme simülasyonu artırılmalıdır.' },
      ],
      aiPromptTemplate: 'Envanter: {{templateTitle}}, Toplam Puan: {{totalScore}}, Sonuç: {{resultLabel}}',
      isActive: true,
      createdBy: 'seed_system',
      isDeleted: false,
    },
  ];

  const organizations = [
    {
      id: 'org-demo-inst-01',
      slug: 'aksaray-merkez-akademi',
      name: 'Aksaray Merkez Akademi Kursu',
      orgType: 'institution',
      status: 'active',
      ownerUserId: 'demo-inst-admin-01',
      parentOrgId: null,
      city: 'Aksaray',
      district: 'Merkez',
      geoLat: 38.3687,
      geoLng: 34.037,
      isDiscoverable: true,
      shipsNationwide: false,
      antiPoachingEnabled: true,
      branding: { logoUrl: null },
      contact: { phone: '0382 000 00 01', email: 'kurum@demo.local', address: 'Merkez / Aksaray' },
      enabledModules: { coaching: true, online_courses: true, turnstile: true, ai_solver: true },
      license: { planId: 'institution_100', maxStudents: 100, activeStudentCount: 18, maxProducts: 0, maxSeats: 0, maxStaff: 15, aiMonthlyQuota: 1000, expiresAt: '2027-01-01' },
      financialConfig: { billingModel: 'monthly_quota', monthlyFee: 6900, commissionRate: 8, isVerified: true },
      isDeleted: false,
    },
    {
      id: 'org-demo-library-01',
      slug: 'aksaray-sessiz-calisma-salonu',
      name: 'Aksaray Sessiz Çalışma Salonu',
      orgType: 'library',
      status: 'active',
      ownerUserId: 'demo-inst-admin-01',
      parentOrgId: null,
      city: 'Aksaray',
      district: 'Merkez',
      geoLat: 38.3712,
      geoLng: 34.031,
      isDiscoverable: true,
      shipsNationwide: false,
      antiPoachingEnabled: false,
      branding: { logoUrl: null },
      contact: { phone: '0382 000 00 02', email: 'kutuphane@demo.local', address: 'Merkez / Aksaray' },
      enabledModules: { library_seats: true, turnstile: true, events: true },
      license: { planId: 'library_pro', maxStudents: 0, activeStudentCount: 0, maxProducts: 0, maxSeats: 60, maxStaff: 5, aiMonthlyQuota: 200, expiresAt: '2027-01-01' },
      financialConfig: { billingModel: 'monthly_quota', monthlyFee: 2400, commissionRate: 10, isVerified: true },
      isDeleted: false,
    },
    {
      id: 'org-demo-store-01',
      slug: 'anadolu-egitim-kirtasiye',
      name: 'Anadolu Eğitim Kitap & Kırtasiye',
      orgType: 'bookstore',
      status: 'active',
      ownerUserId: 'demo-inst-admin-01',
      parentOrgId: null,
      city: 'Aksaray',
      district: 'Merkez',
      geoLat: 38.3661,
      geoLng: 34.0285,
      isDiscoverable: true,
      shipsNationwide: true,
      antiPoachingEnabled: false,
      branding: { logoUrl: null },
      contact: { phone: '0382 000 00 03', email: 'magaza@demo.local', address: 'Merkez / Aksaray' },
      enabledModules: { store: true },
      license: { planId: 'store_standard', maxStudents: 0, activeStudentCount: 0, maxProducts: 250, maxSeats: 0, maxStaff: 4, aiMonthlyQuota: 100, expiresAt: '2027-01-01' },
      financialConfig: { billingModel: 'monthly_quota', monthlyFee: 1490, commissionRate: 8, isVerified: true },
      isDeleted: false,
    },
  ];

  const coupons = [
    { id: 'cpn_hosgeldin20', orgId: null, code: 'HOSGELDIN20', name: 'Demo Geçiş %20 İndirim Kuponu', discountType: 'percent', discountValue: 20, applicableTo: 'all', maxUsage: 500, currentUsage: 0, startsAt: nowTs, endsAt: nextYearDate, isActive: true },
    { id: 'cpn_deneme150', orgId: null, code: 'DENEME150', name: '150 TL Sabit İlk Paket İndirimi', discountType: 'fixed_amount', discountValue: 150, applicableTo: 'coaching', maxUsage: 250, currentUsage: 0, startsAt: nowTs, endsAt: nextYearDate, isActive: true },
  ];

  const users = [
    {
      uid: 'demo-student-01', email: 'demo.ogrenci@egitim.local', emailVerified: true, phone: null, phoneVerified: false,
      username: 'demo_ogrenci', firstName: 'Elif', lastName: 'Demir (Demo)', avatarUrl: null,
      city: 'Aksaray', district: 'Merkez', locale: 'tr', status: 'active', isDemo: true, demoExpiresAt: futureDemoDate,
      defaultOrgId: 'org-demo-inst-01', activeRoleContext: { panelKey: 'student', orgId: null, roleId: ROLE_IDS.STUDENT },
      activeCourseOrgId: null, activeCoachId: null, activeCoachOrgId: null, activeCoachLinkId: null,
      studentProfile: { gradeId: '12', branchCode: 'SAY', targetTyt: 95, targetAyt: 65, learningStyle: 'V' },
      xp: 350, streakInfo: { count: 4, freezeRights: 1, lastActivityDate: null }, completedTours: {},
      referralCode: 'ELIFDEMO01', referredByCode: null, isOnline: false, lastSeenAt: null, isDeleted: false,
    },
    {
      uid: 'demo-coach-01', email: 'demo.koc@egitim.local', emailVerified: true, phone: null, phoneVerified: false,
      username: 'demo_koc', firstName: 'Ahmet', lastName: 'Kaya (Demo Koç)', avatarUrl: null,
      city: 'Aksaray', district: 'Merkez', locale: 'tr', status: 'active', isDemo: true, demoExpiresAt: futureDemoDate,
      defaultOrgId: null, activeRoleContext: { panelKey: 'coach', orgId: null, roleId: ROLE_IDS.COACH },
      activeCourseOrgId: null, activeCoachId: null, activeCoachOrgId: null, activeCoachLinkId: null,
      studentProfile: null, xp: 0, streakInfo: { count: 0, freezeRights: 0, lastActivityDate: null }, completedTours: {},
      referralCode: 'AHMETKOC01', referredByCode: null, isOnline: false, lastSeenAt: null, isDeleted: false,
    },
    {
      uid: 'demo-user-01', email: 'demo.sandbox@egitim.local', emailVerified: true, phone: null, phoneVerified: false,
      username: 'demo_sandbox', firstName: 'Deneme', lastName: 'Kullanıcısı', avatarUrl: null,
      city: 'Ankara', district: 'Çankaya', locale: 'tr', status: 'active', isDemo: true, demoExpiresAt: futureDemoDate,
      defaultOrgId: 'org-demo-inst-01', activeRoleContext: { panelKey: 'demo', orgId: 'org-demo-inst-01', roleId: ROLE_IDS.DEMO_USER },
      activeCourseOrgId: null, activeCoachId: null, activeCoachOrgId: null, activeCoachLinkId: null,
      studentProfile: { gradeId: '12', branchCode: 'EA' },
      xp: 120, streakInfo: { count: 2, freezeRights: 1, lastActivityDate: null }, completedTours: {},
      referralCode: 'SANDBOX01', referredByCode: null, isOnline: false, lastSeenAt: null, isDeleted: false,
    },
  ];

  const memberships = [
    {
      id: buildMembershipId('org-demo-inst-01', 'demo-student-01'),
      orgId: 'org-demo-inst-01', orgType: 'institution', userId: 'demo-student-01', roleId: ROLE_IDS.STUDENT, secondaryRoleIds: [],
      branchId: null, classId: null, permissionOverrides: { grant: [], revoke: [] }, status: 'active', isDemo: true, expiresAt: futureDemoDate,
      userSnapshot: { uid: 'demo-student-01', firstName: 'Elif', lastName: 'Demir (Demo)', fullName: 'Elif Demir (Demo)' },
      orgSnapshot: { id: 'org-demo-inst-01', name: 'Aksaray Merkez Akademi Kursu', orgType: 'institution', city: 'Aksaray' },
      isDeleted: false,
    },
    {
      id: buildMembershipId('org-demo-inst-01', 'demo-user-01'),
      orgId: 'org-demo-inst-01', orgType: 'institution', userId: 'demo-user-01', roleId: ROLE_IDS.DEMO_USER, secondaryRoleIds: [],
      branchId: null, classId: null, permissionOverrides: { grant: [], revoke: [] }, status: 'active', isDemo: true, expiresAt: futureDemoDate,
      userSnapshot: { uid: 'demo-user-01', firstName: 'Deneme', lastName: 'Kullanıcısı', fullName: 'Deneme Kullanıcısı' },
      orgSnapshot: { id: 'org-demo-inst-01', name: 'Aksaray Merkez Akademi Kursu', orgType: 'institution', city: 'Aksaray' },
      isDeleted: false,
    },
  ];

  const providerProfiles = [
    {
      id: 'demo-coach-01', userId: 'demo-coach-01', providerRoles: ['coach'], city: 'Aksaray', district: 'Merkez',
      deliveryModes: ['online', 'in_person'], subjectIds: ['tyt_mat', 'ayt_mat'], levelIds: ['tyt', 'ayt'],
      headline: 'YKS Sayısal & Stratejik Koçluk Uzmanı',
      bio: '28 günlük döngüsel takip, deneme hata analizi ve kişiselleştirilmiş haftalık planlama.',
      experienceYears: 7, displayHourlyRate: null, displayMonthlyCoachingFee: 1450,
      affiliatedOrgIds: ['org-demo-inst-01'], isVerified: true, isDiscoverable: true, acceptingNewStudents: true,
      maxStudentCapacity: 25, activeStudentCount: 4, avgRating: 4.9, reviewCount: 18, isDeleted: false,
    },
  ];

  const subscriptions = [
    { id: 'sub-org-demo-inst-01', subscriberType: 'organization', billingType: 'monthly_quota', userId: null, orgId: 'org-demo-inst-01', planCode: 'institution_100', status: 'active', activeStudentQuota: 100, productQuota: 0, seatQuota: 0, aiQuestionQuota: 1000, aiQuestionUsed: 42, autoRenew: true, startsAt: nowTs, endsAt: nextMonthDate },
    { id: 'sub-org-demo-library-01', subscriberType: 'organization', billingType: 'monthly_quota', userId: null, orgId: 'org-demo-library-01', planCode: 'library_pro', status: 'active', activeStudentQuota: 0, productQuota: 0, seatQuota: 60, aiQuestionQuota: 200, aiQuestionUsed: 0, autoRenew: true, startsAt: nowTs, endsAt: nextMonthDate },
    { id: 'sub-org-demo-store-01', subscriberType: 'organization', billingType: 'monthly_quota', userId: null, orgId: 'org-demo-store-01', planCode: 'store_standard', status: 'active', activeStudentQuota: 0, productQuota: 250, seatQuota: 0, aiQuestionQuota: 100, aiQuestionUsed: 0, autoRenew: true, startsAt: nowTs, endsAt: nextMonthDate },
  ];

  const announcements = [
    { id: 'ann_faz1_platform_live', orgId: null, authorId: 'seed_system', title: 'Akademi Yönetim & Demo Sandbox Altyapısı Aktif', summary: '4’lü müfredat ağacı, dinamik test motoru ve 12 panelli sandbox ortamı kullanıma açıldı.', content: 'Tüm öğrenciler, koçlar ve kurum yöneticileri sandbox veya aktif üyelikleri üzerinden panelleri inceleyebilir.', category: 'Sistem', priority: 'normal', targetAudience: ['student', 'coach', 'parent', 'institution_admin', 'demo_user'], isPinned: true, bannerUrl: null, actionUrl: '/demo/baslat', status: 'published', viewsCount: 0 },
    { id: 'ann_yks_deneme_hazirlik', orgId: null, authorId: 'seed_system', title: 'Nisan Türkiye Geneli Deneme Takvimi Yayınlandı', summary: 'Akademik takvim üzerinden YKS ve LGS deneme tarihlerini inceleyebilirsiniz.', content: 'Deneme sonuçlarınız analiz edilerek konu eksiklerinize göre haftalık programınıza aktarılır.', category: 'Akademik', priority: 'high', targetAudience: ['student', 'coach', 'institution_admin'], isPinned: false, bannerUrl: null, actionUrl: '/yonetici/mufredat-katalog', status: 'published', viewsCount: 0 },
  ];

  const marketingAssets = [
    {
      id: 'mkt_yks_erken_kayit_2026', orgId: null, assetType: 'instagram_post', title: '2026 YKS Erken Kayıt & 28G Koçluk Lansmanı',
      copyPack: { headline: 'Hedefine Giden Yolda Planlı İlerle', subheadline: '28 Günlük Birebir Koçluk + AI Deneme Analizi', primaryText: 'Haftalık ders programın, çözdüğün kaynaklar ve deneme netlerin tek kontrol odasında buluşsun.', callToAction: '72 Saat Ücretsiz Demo Başlat', hashtags: ['#yks2026', '#ogrencikoclugu', '#basari'] },
      imageRecipes: [{ id: 'recipe_1', aspectRatio: '1:1', prompt: 'Minimal editorial student study desk with clean indigo progress dashboard cards, warm daylight', generatedAssetUrl: null }],
      storyboardScenes: [{ sceneOrder: 1, durationSeconds: 5, visualDescription: 'Öğrenci çalışma masasında haftalık plan kartını işaretliyor.', voiceoverText: 'Her gün ne çalışacağını düşünmeyi bırak, planlı ilerle.', onScreenCaption: '28G Koçluk Başlat' }],
      createdBy: 'seed_system',
    },
  ];

  return { assessmentTemplates, organizations, coupons, users, memberships, providerProfiles, subscriptions, announcements, marketingAssets };
}

export async function seedPhase1Ecosystem(db: Firestore): Promise<Record<string, number>> {
  const bundle = buildPhase1EcosystemSeedData();
  const batch = db.batch();
  for (const tpl of bundle.assessmentTemplates) {
    batch.set(db.collection('assessment_templates').doc(tpl.id), { ...tpl, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  }
  for (const org of bundle.organizations) {
    batch.set(db.collection('organizations').doc(org.id), { ...org, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  }
  for (const cpn of bundle.coupons) {
    batch.set(db.collection('coupons').doc(cpn.id), { ...cpn, createdAt: FieldValue.serverTimestamp() });
  }
  for (const usr of bundle.users) {
    batch.set(db.collection('users').doc(usr.uid), { ...usr, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  }
  for (const mem of bundle.memberships) {
    batch.set(db.collection('memberships').doc(mem.id), { ...mem, joinedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  }
  for (const prv of bundle.providerProfiles) {
    batch.set(db.collection('provider_profiles').doc(prv.id), { ...prv, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  }
  for (const sub of bundle.subscriptions) {
    batch.set(db.collection('subscriptions').doc(sub.id), { ...sub, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  }
  for (const ann of bundle.announcements) {
    batch.set(db.collection('announcements').doc(ann.id), { ...ann, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  }
  for (const mkt of bundle.marketingAssets) {
    batch.set(db.collection('marketing_assets').doc(mkt.id), { ...mkt, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  }
  await batch.commit();
  return {
    assessment_templates: bundle.assessmentTemplates.length, organizations: bundle.organizations.length, coupons: bundle.coupons.length,
    users: bundle.users.length, memberships: bundle.memberships.length, provider_profiles: bundle.providerProfiles.length,
    subscriptions: bundle.subscriptions.length, announcements: bundle.announcements.length, marketing_assets: bundle.marketingAssets.length,
  };
}
