// FILE: scripts/seed/phase1-curriculum.seed.ts
import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';

export interface Phase1CurriculumSeedBundle {
  levels: Array<Record<string, unknown> & { id: string }>;
  subjects: Array<Record<string, unknown> & { id: string }>;
  topics: Array<Record<string, unknown> & { id: string }>;
  taskTypes: Array<Record<string, unknown> & { id: string }>;
  calendarEvents: Array<Record<string, unknown> & { id: string }>;
  resourcesCatalog: Array<Record<string, unknown> & { id: string }>;
}

export function buildPhase1CurriculumSeedData(): Phase1CurriculumSeedBundle {
  const levels = [
    { id: 'lgs', name: 'Liselere Geçiş Sistemi', shortName: 'LGS', description: '8. Sınıf ortaokul merkezi sınav müfredatı', color: 'var(--status-info)', sortOrder: 1, isActive: true },
    { id: 'tyt', name: 'Temel Yeterlilik Testi', shortName: 'TYT', description: 'YKS 1. Oturum ortak temel yeterlilik düzeyi', color: 'var(--accent-primary)', sortOrder: 2, isActive: true },
    { id: 'ayt', name: 'Alan Yeterlilik Testi', shortName: 'AYT', description: 'YKS 2. Oturum sayısal, eşit ağırlık ve sözel alanlar', color: 'var(--accent-secondary)', sortOrder: 3, isActive: true },
    { id: 'ydt', name: 'Yabancı Dil Testi', shortName: 'YDT', description: 'YKS 3. Oturum yabancı dil yeterlilik düzeyi', color: 'var(--status-success)', sortOrder: 4, isActive: true },
    { id: 'kpss', name: 'Kamu Personeli Seçme Sınavı', shortName: 'KPSS', description: 'Genel Yetenek & Genel Kültür hazırlık düzeyi', color: 'var(--status-warning)', sortOrder: 5, isActive: true },
  ];

  const subjects = [
    { id: 'tyt_mat', name: 'TYT Matematik', color: 'var(--accent-primary)', sortOrder: 1, levelIds: ['tyt'], taskTypeIds: ['question_solve', 'topic_study', 'video_watch', 'mock_exam'], branchCodesByLevel: { tyt: ['SAY', 'EA', 'SOZ'] }, isActive: true },
    { id: 'tyt_tur', name: 'TYT Türkçe', color: 'var(--status-info)', sortOrder: 2, levelIds: ['tyt'], taskTypeIds: ['question_solve', 'topic_study', 'book_reading', 'mock_exam'], branchCodesByLevel: { tyt: ['SAY', 'EA', 'SOZ'] }, isActive: true },
    { id: 'ayt_mat', name: 'AYT Matematik', color: 'var(--accent-primary)', sortOrder: 3, levelIds: ['ayt'], taskTypeIds: ['question_solve', 'topic_study', 'video_watch', 'mock_exam'], branchCodesByLevel: { ayt: ['SAY', 'EA'] }, isActive: true },
    { id: 'ayt_fiz', name: 'AYT Fizik', color: 'var(--accent-secondary)', sortOrder: 4, levelIds: ['ayt'], taskTypeIds: ['question_solve', 'topic_study', 'video_watch', 'mock_exam'], branchCodesByLevel: { ayt: ['SAY'] }, isActive: true },
    { id: 'lgs_mat', name: 'LGS Matematik', color: 'var(--status-success)', sortOrder: 5, levelIds: ['lgs'], taskTypeIds: ['question_solve', 'topic_study', 'video_watch', 'mock_exam'], branchCodesByLevel: { lgs: ['GENEL'] }, isActive: true },
    { id: 'ydt_ing', name: 'YDT İngilizce', color: 'var(--status-warning)', sortOrder: 6, levelIds: ['ydt'], taskTypeIds: ['question_solve', 'book_reading', 'mock_exam'], branchCodesByLevel: { ydt: ['DIL'] }, isActive: true },
  ];

  const topics = [
    { id: 'tyt_mat_temel_kavramlar', levelId: 'tyt', subjectId: 'tyt_mat', name: 'Temel Kavramlar ve Sayılar', subtopics: ['Tek-Çift Sayılar', 'Asal Sayılar', 'Basamak Kavramı'], outcomes: ['Sayı kümelerini ayırt eder ve işlem önceliği uygular.'], yearlyQuestionDistribution: { '2023': 3, '2024': 3, '2025': 4 }, importanceWeight: 5, sortOrder: 1, isActive: true },
    { id: 'tyt_mat_problemler', levelId: 'tyt', subjectId: 'tyt_mat', name: 'Sayı ve Kesir Problemleri', subtopics: ['Denklem Kurma', 'Yaş Problemleri', 'Yüzde ve Kar-Zarar'], outcomes: ['Günlük yaşam durumlarını matematiksel denkleme dönüştürür.'], yearlyQuestionDistribution: { '2023': 11, '2024': 12, '2025': 12 }, importanceWeight: 5, sortOrder: 2, isActive: true },
    { id: 'tyt_mat_fonksiyonlar', levelId: 'tyt', subjectId: 'tyt_mat', name: 'Fonksiyonlar', subtopics: ['Birebir ve Örten Fonksiyon', 'Bileşke ve Ters Fonksiyon'], outcomes: ['Grafik üzerinden fonksiyon değeri ve tanım kümesi okur.'], yearlyQuestionDistribution: { '2023': 2, '2024': 2, '2025': 2 }, importanceWeight: 4, sortOrder: 3, isActive: true },
    { id: 'tyt_tur_paragraf', levelId: 'tyt', subjectId: 'tyt_tur', name: 'Paragrafta Anlam ve Yapı', subtopics: ['Ana Düşünce', 'Yardımcı Düşünce', 'Akış Bozan Cümle'], outcomes: ['Uzun metinlerde çıkarım ve ana fikir ilişkisini çözer.'], yearlyQuestionDistribution: { '2023': 22, '2024': 23, '2025': 22 }, importanceWeight: 5, sortOrder: 1, isActive: true },
    { id: 'tyt_tur_dil_bilgisi', levelId: 'tyt', subjectId: 'tyt_tur', name: 'Sözcük Türleri ve Cümle Ögeleri', subtopics: ['Fiilimsiler', 'Öge Dizilişi', 'Anlatım Bozukluğu'], outcomes: ['Cümle ögelerini ve sözcük yapılarını doğru analiz eder.'], yearlyQuestionDistribution: { '2023': 6, '2024': 5, '2025': 6 }, importanceWeight: 4, sortOrder: 2, isActive: true },
    { id: 'ayt_mat_turev', levelId: 'ayt', subjectId: 'ayt_mat', name: 'Türev ve Uygulamaları', subtopics: ['Türev Alma Kuralları', 'Ekstremum Noktaları', 'Maksimum-Minimum'], outcomes: ['Türev yardımıyla fonksiyonların artan-azalan aralıklarını belirler.'], yearlyQuestionDistribution: { '2023': 4, '2024': 4, '2025': 4 }, importanceWeight: 5, sortOrder: 1, isActive: true },
    { id: 'ayt_mat_integral', levelId: 'ayt', subjectId: 'ayt_mat', name: 'İntegral ve Alan Hesabı', subtopics: ['Belirsiz İntegral', 'Belirli İntegral', 'Eğriler Arası Alan'], outcomes: ['Riemann toplamı ve belirli integral ile alan hesaplar.'], yearlyQuestionDistribution: { '2023': 4, '2024': 4, '2025': 4 }, importanceWeight: 5, sortOrder: 2, isActive: true },
    { id: 'ayt_fiz_vektorler_bagil', levelId: 'ayt', subjectId: 'ayt_fiz', name: 'Vektörler ve Bağıl Hareket', subtopics: ['Bileşke Vektör', 'Nehir Problemleri'], outcomes: ['İki boyutta vektörel bileşen ayrıştırması yapar.'], yearlyQuestionDistribution: { '2023': 2, '2024': 2, '2025': 2 }, importanceWeight: 4, sortOrder: 1, isActive: true },
    { id: 'ayt_fiz_elektrik_manyetizma', levelId: 'ayt', subjectId: 'ayt_fiz', name: 'Elektriksel Kuvvet ve Manyetizma', subtopics: ['Coulomb Yasası', 'İndüksiyon EMK'], outcomes: ['Manyetik akı değişiminin oluşturduğu akımı yorumlar.'], yearlyQuestionDistribution: { '2023': 4, '2024': 4, '2025': 4 }, importanceWeight: 5, sortOrder: 2, isActive: true },
    { id: 'lgs_mat_carpanlar_katlar', levelId: 'lgs', subjectId: 'lgs_mat', name: 'Çarpanlar ve Katlar', subtopics: ['EBOB-EKOK', 'Aralarında Asal Sayılar'], outcomes: ['Gerçek hayat problemlerinde EBOB-EKOK modellemesi kurar.'], yearlyQuestionDistribution: { '2023': 3, '2024': 3, '2025': 3 }, importanceWeight: 5, sortOrder: 1, isActive: true },
    { id: 'lgs_mat_karekoklu_ifadeler', levelId: 'lgs', subjectId: 'lgs_mat', name: 'Kareköklü İfadeler', subtopics: ['Tam Kare Sayılar', 'Karekök İşlemleri'], outcomes: ['Kareköklü sayılarla çarpma, bölme ve tahmin yapar.'], yearlyQuestionDistribution: { '2023': 4, '2024': 4, '2025': 4 }, importanceWeight: 5, sortOrder: 2, isActive: true },
    { id: 'ydt_ing_reading_cloze', levelId: 'ydt', subjectId: 'ydt_ing', name: 'Reading Comprehension & Cloze Test', subtopics: ['Academic Vocabulary', 'Inference Questions'], outcomes: ['Akademik metinlerde bağlamsal anlam bütünlüğünü çözer.'], yearlyQuestionDistribution: { '2023': 20, '2024': 20, '2025': 20 }, importanceWeight: 5, sortOrder: 1, isActive: true },
  ];

  const taskTypes = [
    { id: 'question_solve', code: 'question_solve', name: 'Soru Çözümü', description: 'Hedef soru adedine dayalı pratik görev', metricType: 'question', color: 'var(--accent-primary)', sortOrder: 1, isActive: true },
    { id: 'topic_study', code: 'topic_study', name: 'Konu Çalışması', description: 'Konu özeti ve kavram tekrar görevi', metricType: 'minute', color: 'var(--status-info)', sortOrder: 2, isActive: true },
    { id: 'video_watch', code: 'video_watch', name: 'Video Ders İzleme', description: 'Konu anlatımı veya soru çözüm video görevi', metricType: 'video', color: 'var(--accent-secondary)', sortOrder: 3, isActive: true },
    { id: 'book_reading', code: 'book_reading', name: 'Paragraf / Kitap Okuma', description: 'Sayfa bazlı okuma ve anlama hızı görevi', metricType: 'page', color: 'var(--status-success)', sortOrder: 4, isActive: true },
    { id: 'mock_exam', code: 'mock_exam', name: 'Deneme Sınavı', description: 'Süreli branş veya genel deneme uygulaması', metricType: 'exam', color: 'var(--status-warning)', sortOrder: 5, isActive: true },
  ];

  const calendarEvents = [
    { id: 'cal_2026_yks_basvuru', orgId: null, title: '2026 YKS Başvuru Dönemi', description: 'ÖSYM AİS üzerinden TYT-AYT-YDT başvuru takvimi', category: 'osym', targetAudience: ['student', 'coach', 'parent', 'institution_admin'], startDate: '2026-02-05', endDate: '2026-03-02' },
    { id: 'cal_2026_lgs_sinav', orgId: null, title: '2026 LGS Merkezi Sınavı', description: '8. Sınıf öğrencileri için MEB merkezi sınav günü', category: 'meb', targetAudience: ['student', 'coach', 'parent'], startDate: '2026-06-14', endDate: '2026-06-14' },
    { id: 'cal_2026_yks_oturumlar', orgId: null, title: '2026 YKS Sınav Oturumları (TYT / AYT / YDT)', description: 'Yükseköğretim Kurumları Sınavı hafta sonu oturumları', category: 'osym', targetAudience: ['student', 'coach', 'parent', 'institution_admin'], startDate: '2026-06-20', endDate: '2026-06-21' },
    { id: 'cal_platform_turkiye_denemesi', orgId: null, title: 'Akademi Türkiye Geneli Deneme Maratonu', description: 'Tüm kurum ve bağımsız öğrenciler için ortak analiz denemesi', category: 'platform', targetAudience: ['student', 'coach', 'institution_admin'], startDate: '2026-04-18', endDate: '2026-04-19' },
  ];

  const resourcesCatalog = [
    {
      id: 'res_tyt_mat_problemler_bank',
      publisherOrgId: null,
      isbn: '9786051000011',
      title: 'TYT Matematik Problemler ve Sayılar Soru Bankası',
      resourceType: 'question_bank',
      levelId: 'tyt',
      subjectId: 'tyt_mat',
      difficulty: 'medium',
      coveredTopicIds: ['tyt_mat_temel_kavramlar', 'tyt_mat_problemler', 'tyt_mat_fonksiyonlar'],
      topicQuestionCounts: { tyt_mat_temel_kavramlar: 180, tyt_mat_problemler: 340, tyt_mat_fonksiyonlar: 140 },
      videos: [{ id: 'vid_1', title: 'Problemlere Giriş Stratejisi', videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', topicId: 'tyt_mat_problemler', durationSeconds: 720, sortOrder: 1 }],
      digitalFileUrl: null,
      coverImageUrl: null,
      verificationStatus: 'verified',
      isDefault: true,
      isDeleted: false,
    },
    {
      id: 'res_tyt_tur_paragraf_kamp',
      publisherOrgId: null,
      isbn: '9786051000028',
      title: 'TYT Türkçe Paragraf Hız Kampı',
      resourceType: 'topic_book',
      levelId: 'tyt',
      subjectId: 'tyt_tur',
      difficulty: 'mixed',
      coveredTopicIds: ['tyt_tur_paragraf', 'tyt_tur_dil_bilgisi'],
      topicQuestionCounts: { tyt_tur_paragraf: 420, tyt_tur_dil_bilgisi: 160 },
      videos: [],
      digitalFileUrl: null,
      coverImageUrl: null,
      verificationStatus: 'verified',
      isDefault: true,
      isDeleted: false,
    },
    {
      id: 'res_pending_ayt_fizik_deneme',
      publisherOrgId: 'org-demo-store-01',
      isbn: '9786051000035',
      title: 'AYT Fizik 15li Özgün Deneme (Onay Havuzu Örneği)',
      resourceType: 'mock_exam',
      levelId: 'ayt',
      subjectId: 'ayt_fiz',
      difficulty: 'hard',
      coveredTopicIds: ['ayt_fiz_vektorler_bagil', 'ayt_fiz_elektrik_manyetizma'],
      topicQuestionCounts: { ayt_fiz_vektorler_bagil: 45, ayt_fiz_elektrik_manyetizma: 75 },
      videos: [],
      digitalFileUrl: null,
      coverImageUrl: null,
      verificationStatus: 'pending',
      isDefault: false,
      isDeleted: false,
    },
  ];

  return { levels, subjects, topics, taskTypes, calendarEvents, resourcesCatalog };
}

export async function seedPhase1Curriculum(db: Firestore): Promise<Record<string, number>> {
  const bundle = buildPhase1CurriculumSeedData();
  const batch = db.batch();

  for (const lvl of bundle.levels) {
    batch.set(db.collection('curriculum_levels').doc(lvl.id), {
      ...lvl,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  for (const subj of bundle.subjects) {
    batch.set(db.collection('curriculum_subjects').doc(subj.id), {
      ...subj,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  for (const topic of bundle.topics) {
    batch.set(db.collection('curriculum_topics').doc(topic.id), {
      ...topic,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  for (const tt of bundle.taskTypes) {
    batch.set(db.collection('curriculum_task_types').doc(tt.id), {
      ...tt,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  for (const cal of bundle.calendarEvents) {
    batch.set(db.collection('academic_calendar').doc(cal.id), {
      ...cal,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  for (const res of bundle.resourcesCatalog) {
    batch.set(db.collection('resources_catalog').doc(res.id), {
      ...res,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  await batch.commit();

  return {
    curriculum_levels: bundle.levels.length,
    curriculum_subjects: bundle.subjects.length,
    curriculum_topics: bundle.topics.length,
    curriculum_task_types: bundle.taskTypes.length,
    academic_calendar: bundle.calendarEvents.length,
    resources_catalog: bundle.resourcesCatalog.length,
  };
}
