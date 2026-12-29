-- ============================================================================
-- EĞİTİM EKOSİSTEMİ NİHAİ KİLİTLİ VERİTABANI ŞEMASI (13 KATEGORİ / 78 TABLO)
-- Mimari: Öğrenci Merkezli + Yalnızca 12 Panel + Ön Ödemeli Koçluk / Kota SaaS
--         + Yerel Keşif + Evrensel Turnike/Bilet + Rol Bazlı Ön Filtreli RAG
-- Konvansiyon: Alt koleksiyonlar "__" ile ayrılır (73 Kök + 5 Alt Koleksiyon)
-- ============================================================================

-- ============================================================================
-- 1. KİMLİK, KURUM, EĞİTİMCİ KEŞİF & BAĞLAR, YETKİ (AUTH, MULTI-TENANT, RBAC)
-- ============================================================================

CREATE TABLE users (
  uid VARCHAR(128) PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  emailVerified BOOLEAN NOT NULL DEFAULT FALSE,
  phone VARCHAR(32),
  phoneVerified BOOLEAN NOT NULL DEFAULT FALSE,
  username VARCHAR(100) NOT NULL UNIQUE,
  firstName VARCHAR(100) NOT NULL,
  lastName VARCHAR(100) NOT NULL,
  avatarUrl TEXT,
  city VARCHAR(64) NOT NULL, -- Kayıtta alınır; yerel keşif (ör. Aksaray) otomatik filtresi
  district VARCHAR(64), -- ör. Merkez
  locale VARCHAR(10) NOT NULL DEFAULT 'tr',
  status VARCHAR(32) NOT NULL DEFAULT 'active', -- active | pending_approval | suspended
  isDemo BOOLEAN NOT NULL DEFAULT FALSE,
  demoExpiresAt TIMESTAMPTZ,
  defaultOrgId VARCHAR(128),
  activeRoleContext JSONB NOT NULL DEFAULT '{}', -- {panelKey, orgId, roleId}
  -- Öğrenci Merkezli Aktif Tekil Bağlar (En fazla 1 aktif kurs + en fazla 1 aktif koç)
  activeCourseOrgId VARCHAR(128), -- Öğrencinin aktif kayıtlı olduğu tek dershane/kurs ID'si
  activeCoachId VARCHAR(128), -- Öğrencinin aktif tek koç UID'si
  activeCoachOrgId VARCHAR(128), -- Koç bir kuruma bağlıysa o kurumun ID'si (A kursu + B koç kurumu destekli)
  activeCoachLinkId VARCHAR(256), -- Aktif student_provider_links ID'si
  studentProfile JSONB, -- {gradeId, branchCode, ydtLanguage, targetUniversity, targetDepartment, targetTyt, targetAyt, learningStyle, routines}
  xp INTEGER NOT NULL DEFAULT 0,
  streakInfo JSONB NOT NULL DEFAULT '{}', -- {count, freezeRights, lastActivityDate}
  completedTours JSONB NOT NULL DEFAULT '{}',
  referralCode VARCHAR(64) NOT NULL UNIQUE,
  referredByCode VARCHAR(64),
  isOnline BOOLEAN NOT NULL DEFAULT FALSE,
  lastSeenAt TIMESTAMPTZ,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE,
  deletedAt TIMESTAMPTZ,
  deletedBy VARCHAR(128)
);

CREATE TABLE organizations (
  id VARCHAR(128) PRIMARY KEY,
  slug VARCHAR(128) NOT NULL UNIQUE,
  name VARCHAR(255) NOT NULL,
  orgType VARCHAR(32) NOT NULL, -- hq | institution | coaching_office | library | bookstore | publisher
  status VARCHAR(32) NOT NULL DEFAULT 'pending', -- active | trial | suspended | pending
  ownerUserId VARCHAR(128) NOT NULL,
  parentOrgId VARCHAR(128),
  city VARCHAR(64) NOT NULL,
  district VARCHAR(64),
  geoLat DOUBLE PRECISION,
  geoLng DOUBLE PRECISION,
  isDiscoverable BOOLEAN NOT NULL DEFAULT TRUE, -- Öğrenci paneli yerel keşif ekranlarında görünürlük
  shipsNationwide BOOLEAN NOT NULL DEFAULT FALSE, -- Kitapçılar için şehir dışı gönderim desteği
  antiPoachingEnabled BOOLEAN NOT NULL DEFAULT TRUE, -- Kurum öğrencisinin aynı kurum personelinden bağımsız hizmet almasını engeller
  branding JSONB NOT NULL DEFAULT '{}', -- {logoUrl, primaryColor, accentColor}
  contact JSONB NOT NULL DEFAULT '{}', -- {phone, email, address, taxOffice, taxNumber}
  enabledModules JSONB NOT NULL DEFAULT '{}', -- Feature flags
  license JSONB NOT NULL DEFAULT '{}', -- {planId, maxStudents, activeStudentCount, maxProducts, maxSeats, maxStaff, aiMonthlyQuota, expiresAt}
  financialConfig JSONB NOT NULL DEFAULT '{}', -- {billingModel, monthlyFee, commissionRate, payoutIban, isVerified}
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE,
  deletedAt TIMESTAMPTZ,
  deletedBy VARCHAR(128)
);

CREATE TABLE rbac_roles (
  id VARCHAR(64) PRIMARY KEY, -- super_admin | hq_admin | institution_admin | library_admin | store_admin | publisher | turnstile_desk | coach | private_tutor | parent | student | demo_user
  name VARCHAR(128) NOT NULL,
  description TEXT,
  scope VARCHAR(32) NOT NULL DEFAULT 'organization', -- global | organization | independent
  hierarchyLevel INTEGER NOT NULL,
  isSystemRole BOOLEAN NOT NULL DEFAULT TRUE,
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  allowedPanels JSONB NOT NULL DEFAULT '[]',
  allowedRoutes JSONB NOT NULL DEFAULT '[]',
  permissions JSONB NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  updatedAt TIMESTAMPTZ NOT NULL,
  updatedBy VARCHAR(128)
);

CREATE TABLE memberships (
  id VARCHAR(256) PRIMARY KEY, -- Deterministik ID: {orgId}_{userId}
  orgId VARCHAR(128) NOT NULL,
  orgType VARCHAR(32) NOT NULL,
  userId VARCHAR(128) NOT NULL,
  roleId VARCHAR(64) NOT NULL,
  secondaryRoleIds JSONB NOT NULL DEFAULT '[]', -- Aynı kurumda ek rol (ör. hem coach hem private_tutor)
  branchId VARCHAR(128),
  classId VARCHAR(128),
  permissionOverrides JSONB NOT NULL DEFAULT '{}', -- {grant: [], revoke: []}
  status VARCHAR(32) NOT NULL DEFAULT 'active', -- active | invited | suspended | expired
  isDemo BOOLEAN NOT NULL DEFAULT FALSE,
  expiresAt TIMESTAMPTZ,
  userSnapshot JSONB NOT NULL DEFAULT '{}',
  orgSnapshot JSONB NOT NULL DEFAULT '{}',
  joinedAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE,
  deletedAt TIMESTAMPTZ,
  deletedBy VARCHAR(128)
);

-- Bağımsız / Hibrit Koç ve Özel Ders Hocası Yerel Keşif Profili
CREATE TABLE provider_profiles (
  id VARCHAR(128) PRIMARY KEY, -- Deterministik ID: {userId}
  userId VARCHAR(128) NOT NULL UNIQUE,
  providerRoles JSONB NOT NULL DEFAULT '[]', -- ["coach"] | ["private_tutor"] | ["coach", "private_tutor"]
  city VARCHAR(64) NOT NULL, -- Öğrenci yerel keşif eşleşmesi (ör. Aksaray)
  district VARCHAR(64),
  deliveryModes JSONB NOT NULL DEFAULT '["online"]', -- ["in_person", "online"]
  subjectIds JSONB NOT NULL DEFAULT '[]', -- Özel ders verilen branşlar
  levelIds JSONB NOT NULL DEFAULT '[]', -- LGS, TYT, AYT, YDT, KPSS
  headline VARCHAR(255),
  bio TEXT,
  experienceYears INTEGER NOT NULL DEFAULT 0,
  displayHourlyRate NUMERIC(10,2), -- Bilgilendirme amaçlı vitrin ücreti (özel ders)
  displayMonthlyCoachingFee NUMERIC(10,2), -- Bilgilendirme amaçlı vitrin ücreti (koçluk)
  affiliatedOrgIds JSONB NOT NULL DEFAULT '[]', -- Çalıştığı kurum ID'leri (anti-poaching engelleme kontrolü için)
  isVerified BOOLEAN NOT NULL DEFAULT FALSE,
  isDiscoverable BOOLEAN NOT NULL DEFAULT TRUE, -- Keşif ekranında görünme izni
  acceptingNewStudents BOOLEAN NOT NULL DEFAULT TRUE,
  maxStudentCapacity INTEGER NOT NULL DEFAULT 20,
  activeStudentCount INTEGER NOT NULL DEFAULT 0,
  avgRating NUMERIC(3,2) NOT NULL DEFAULT 0,
  reviewCount INTEGER NOT NULL DEFAULT 0,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

-- Öğrenci <-> Koç / Özel Ders Hocası Bağlantısı ("Bu Koçu Seç", 28 Günlük Kilit & Kurum İzolasyonu)
CREATE TABLE student_provider_links (
  id VARCHAR(256) PRIMARY KEY, -- Deterministik ID: {studentId}_{providerId}_{providerRole}_{contextKey} (contextKey: independent | orgId)
  studentId VARCHAR(128) NOT NULL,
  providerId VARCHAR(128) NOT NULL,
  providerRole VARCHAR(32) NOT NULL, -- coach | private_tutor | counselor
  contextType VARCHAR(24) NOT NULL, -- independent | organization
  orgId VARCHAR(128), -- Bağımsız ise NULL; kurum içi ise ilgili kurum ID'si
  subjectIds JSONB NOT NULL DEFAULT '[]', -- Özel ders hocasının sorumlu olduğu dersler
  requestSource VARCHAR(32) NOT NULL DEFAULT 'student_discovery_cta', -- student_discovery_cta | provider_invite | org_assignment
  requestMessage TEXT, -- "Bu Koçu Seç" talebi sırasında öğrencinin kısa ön notu
  billingModel VARCHAR(32) NOT NULL, -- prepaid_28d_per_student | provider_quota_slot | org_seat_license
  prepaidTierCode VARCHAR(32), -- bronze | silver | gold (koçun ön ödemeli açtığı paket/AI kotası)
  accessStatus VARCHAR(32) NOT NULL DEFAULT 'pending_approval', -- pending_approval | active | grace_period | frozen_locked | ended_by_student | ended_by_provider | rejected
  currentPeriodStart TIMESTAMPTZ,
  currentPeriodEnd TIMESTAMPTZ, -- Sabit 28 günlük dönem bitişi
  gracePeriodEnd TIMESTAMPTZ, -- 5-7 günlük esneklik süresi sonu
  lockedAt TIMESTAMPTZ, -- Akıllı dondurma (kilit simgesi) başlangıç zamanı
  lockedFeatures JSONB NOT NULL DEFAULT '[]', -- Kilitli sekmeler (ör. ["coaching_program", "book_tracking", "ai_pro_solver"])
  lastPrepaidDeductionTxId VARCHAR(128), -- Ön ödemeli sistem cüzdanından düşülen son işlem referansı
  permissions JSONB NOT NULL DEFAULT '{}', -- {canViewAllExams, canViewPsychometrics, canAssignTasks, canViewOtherTutorsTasks}
  studentSnapshot JSONB NOT NULL DEFAULT '{}',
  providerSnapshot JSONB NOT NULL DEFAULT '{}',
  startedAt TIMESTAMPTZ,
  endedAt TIMESTAMPTZ,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE,
  deletedAt TIMESTAMPTZ,
  deletedBy VARCHAR(128)
);

CREATE TABLE family_links (
  id VARCHAR(256) PRIMARY KEY, -- Deterministik ID: {parentUserId}_{studentUserId}
  parentUserId VARCHAR(128) NOT NULL,
  studentUserId VARCHAR(128) NOT NULL,
  orgId VARCHAR(128),
  relationType VARCHAR(32) NOT NULL DEFAULT 'guardian', -- mother | father | guardian
  status VARCHAR(32) NOT NULL DEFAULT 'pending', -- pending | active | revoked
  kvkkConsent JSONB NOT NULL DEFAULT '{}', -- {accepted, acceptedAt, policyVersion}
  permissions JSONB NOT NULL DEFAULT '{}', -- {canViewExams, canViewPrograms, canViewPsychologyReports, canViewTurnstileLogs, canManagePayments}
  studentSnapshot JSONB NOT NULL DEFAULT '{}',
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE,
  deletedAt TIMESTAMPTZ,
  deletedBy VARCHAR(128)
);

CREATE TABLE user_devices (
  id VARCHAR(128) PRIMARY KEY,
  userId VARCHAR(128) NOT NULL,
  fcmToken TEXT NOT NULL,
  platform VARCHAR(32), -- web | android | ios
  deviceName VARCHAR(128),
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  updatedAt TIMESTAMPTZ NOT NULL
);

-- ============================================================================
-- 2. MERKEZİ MÜFREDAT AĞACI
-- ============================================================================

CREATE TABLE curriculum_levels (
  id VARCHAR(128) PRIMARY KEY,
  name VARCHAR(128) NOT NULL,
  shortName VARCHAR(32) NOT NULL,
  description TEXT,
  color VARCHAR(32),
  sortOrder INTEGER NOT NULL DEFAULT 0,
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE curriculum_subjects (
  id VARCHAR(128) PRIMARY KEY,
  name VARCHAR(128) NOT NULL,
  color VARCHAR(32),
  sortOrder INTEGER NOT NULL DEFAULT 0,
  levelIds JSONB NOT NULL DEFAULT '[]',
  taskTypeIds JSONB NOT NULL DEFAULT '[]',
  branchCodesByLevel JSONB NOT NULL DEFAULT '{}',
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE curriculum_topics (
  id VARCHAR(128) PRIMARY KEY,
  levelId VARCHAR(128) NOT NULL,
  subjectId VARCHAR(128) NOT NULL,
  name VARCHAR(255) NOT NULL,
  subtopics JSONB NOT NULL DEFAULT '[]',
  outcomes JSONB NOT NULL DEFAULT '[]',
  yearlyQuestionDistribution JSONB NOT NULL DEFAULT '{}',
  importanceWeight INTEGER DEFAULT 1,
  sortOrder INTEGER NOT NULL DEFAULT 0,
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE curriculum_task_types (
  id VARCHAR(128) PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  description TEXT,
  metricType VARCHAR(32) NOT NULL, -- question | minute | page | video | exam
  color VARCHAR(32),
  sortOrder INTEGER NOT NULL DEFAULT 0,
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  updatedAt TIMESTAMPTZ NOT NULL
);

-- ============================================================================
-- 3. PLANLAMA, GÖREV, KURS & ZAMAN TAKİBİ
-- ============================================================================

CREATE TABLE daily_programs (
  id VARCHAR(256) PRIMARY KEY, -- Deterministik ID: {studentId}_{YYYY-MM-DD}
  studentId VARCHAR(128) NOT NULL,
  programDate DATE NOT NULL,
  participantProviderIds JSONB NOT NULL DEFAULT '[]', -- Koç + tüm özel ders hocaları UID'leri
  participantOrgIds JSONB NOT NULL DEFAULT '[]',
  providerNotes JSONB NOT NULL DEFAULT '{}', -- {<providerId>: {role, note, draftNote}}
  studentNote TEXT,
  tasks JSONB NOT NULL DEFAULT '[]', -- [{id, linkId, orgId, assignedById, assignedByRole, type, subjectId, topicId, resourceId, targetCount, completedCount, isDone}]
  draftTasks JSONB NOT NULL DEFAULT '[]',
  hasDraft BOOLEAN NOT NULL DEFAULT FALSE,
  isPublished BOOLEAN NOT NULL DEFAULT FALSE,
  publishedAt TIMESTAMPTZ,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE program_templates (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  ownerUserId VARCHAR(128) NOT NULL,
  ownerRoleId VARCHAR(64) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  levelId VARCHAR(128),
  trackId VARCHAR(64),
  dayOffsetBlocks JSONB NOT NULL DEFAULT '[]', -- [{dayOffset: 0..6, tasks: [...]}] (herhangi bir başlangıç gününe uygulanabilir)
  isSharedInOrg BOOLEAN NOT NULL DEFAULT FALSE,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE monthly_goals (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  studentId VARCHAR(128) NOT NULL,
  createdByProviderId VARCHAR(128),
  monthKey VARCHAR(7) NOT NULL, -- YYYY-MM
  coachNote TEXT,
  bookGoals JSONB NOT NULL DEFAULT '[]',
  topicGoals JSONB NOT NULL DEFAULT '[]',
  questionTarget INTEGER DEFAULT 0,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE study_sessions (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  studentId VARCHAR(128) NOT NULL,
  subjectId VARCHAR(128),
  topicId VARCHAR(128),
  toolType VARCHAR(32) NOT NULL, -- pomodoro | stopwatch | exam_metronome
  sessionDate DATE NOT NULL,
  durationSeconds INTEGER NOT NULL,
  focusScore NUMERIC(5,2),
  metadata JSONB NOT NULL DEFAULT '{}',
  createdAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE courses (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128), -- Bağımsız eğitmen kursu için NULL
  contextType VARCHAR(24) NOT NULL DEFAULT 'organization', -- independent | organization
  instructorId VARCHAR(128) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  thumbnailUrl TEXT,
  levelId VARCHAR(128),
  subjectId VARCHAR(128),
  courseType VARCHAR(32) NOT NULL, -- recorded | live | hybrid
  price NUMERIC(12,2) NOT NULL DEFAULT 0,
  totalLessons INTEGER NOT NULL DEFAULT 0,
  totalDurationMinutes INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'draft',
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

-- Firestore Subcollection: courses/{courseId}/lessons/{lessonId}
CREATE TABLE courses__lessons (
  id VARCHAR(128) PRIMARY KEY,
  courseId VARCHAR(128) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  videoUrl TEXT,
  liveMeetingUrl TEXT,
  attachments JSONB NOT NULL DEFAULT '[]',
  durationSeconds INTEGER NOT NULL DEFAULT 0,
  sortOrder INTEGER NOT NULL DEFAULT 0,
  isFreePreview BOOLEAN NOT NULL DEFAULT FALSE,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE course_enrollments (
  id VARCHAR(256) PRIMARY KEY, -- Deterministik ID: {courseId}_{studentId}
  courseId VARCHAR(128) NOT NULL,
  studentId VARCHAR(128) NOT NULL,
  orgId VARCHAR(128),
  completedLessonIds JSONB NOT NULL DEFAULT '[]',
  progressPercent NUMERIC(5,2) NOT NULL DEFAULT 0,
  lastLessonId VARCHAR(128),
  enrolledAt TIMESTAMPTZ NOT NULL,
  completedAt TIMESTAMPTZ,
  updatedAt TIMESTAMPTZ NOT NULL
);

-- ============================================================================
-- 4. DENEME, PSİKOMETRİ (PDR) & RAPORLAR
-- ============================================================================

CREATE TABLE exam_results (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  studentId VARCHAR(128) NOT NULL,
  resourceId VARCHAR(128),
  examName VARCHAR(255) NOT NULL,
  examType VARCHAR(64) NOT NULL, -- tyt_genel | ayt_genel | tyt_brans | lgs | ydt
  examDate DATE NOT NULL,
  scores JSONB NOT NULL DEFAULT '{}',
  totalNet NUMERIC(6,2) NOT NULL DEFAULT 0,
  rankPosition INTEGER,
  percentile NUMERIC(5,2),
  participantCount INTEGER,
  isAnalyzed BOOLEAN NOT NULL DEFAULT FALSE,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE exam_analyses (
  id VARCHAR(128) PRIMARY KEY,
  examResultId VARCHAR(128) NOT NULL,
  studentId VARCHAR(128) NOT NULL,
  orgId VARCHAR(128),
  errorItems JSONB NOT NULL DEFAULT '{}',
  aiSummary TEXT,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE assessment_templates (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  code VARCHAR(64) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  category VARCHAR(64) NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  scoringMode VARCHAR(32) NOT NULL,
  questions JSONB NOT NULL DEFAULT '[]',
  resultRules JSONB NOT NULL DEFAULT '[]',
  aiPromptTemplate TEXT,
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  createdBy VARCHAR(128) NOT NULL,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE assessment_responses (
  id VARCHAR(128) PRIMARY KEY,
  templateId VARCHAR(128) NOT NULL,
  templateVersion INTEGER NOT NULL,
  studentId VARCHAR(128) NOT NULL,
  orgId VARCHAR(128),
  answers JSONB NOT NULL DEFAULT '{}',
  dimensionScores JSONB NOT NULL DEFAULT '{}',
  totalScore NUMERIC(8,2),
  resultLabel VARCHAR(128),
  aiInsight TEXT,
  coachEvaluation TEXT,
  completedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE periodic_reports (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  studentId VARCHAR(128) NOT NULL,
  coachId VARCHAR(128),
  periodType VARCHAR(16) NOT NULL DEFAULT 'weekly',
  periodStart DATE NOT NULL,
  periodEnd DATE NOT NULL,
  metricsSnapshot JSONB NOT NULL DEFAULT '{}',
  coachEvaluation TEXT,
  aiAnalysisText TEXT,
  pdfStoragePath TEXT, -- Base64 yasak; yalnızca Cloud Storage yolu
  pdfDownloadUrl TEXT,
  sentToParentAt TIMESTAMPTZ,
  createdAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE guidance_departments (
  id VARCHAR(128) PRIMARY KEY,
  programCode VARCHAR(32),
  universityName VARCHAR(255) NOT NULL,
  universityType VARCHAR(32) NOT NULL DEFAULT 'devlet', -- devlet | vakif | kktc | yurtdisi | other
  city VARCHAR(80) NOT NULL,
  citySlug VARCHAR(80) NOT NULL,
  facultyName VARCHAR(255),
  departmentName VARCHAR(255) NOT NULL,
  departmentSlug VARCHAR(160) NOT NULL,
  scoreType VARCHAR(16) NOT NULL, -- SAY | EA | SOZ | DIL | TYT | OTHER
  scholarshipType VARCHAR(80),
  educationType VARCHAR(80),
  durationYears INTEGER,
  year INTEGER,
  quota INTEGER,
  minScore NUMERIC(8,3),
  minRank INTEGER,
  searchTokens JSONB NOT NULL DEFAULT '[]',
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  contentHash VARCHAR(64) NOT NULL,
  createdAt TIMESTAMPTZ,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

-- ============================================================================
-- 5. KAYNAK KATALOG, KÜTÜPHANE & SALON
-- ============================================================================

CREATE TABLE resources_catalog (
  id VARCHAR(128) PRIMARY KEY,
  publisherOrgId VARCHAR(128),
  isbn VARCHAR(32),
  title VARCHAR(255) NOT NULL,
  resourceType VARCHAR(32) NOT NULL, -- question_bank | topic_book | mock_exam | video_playlist | ebook_pdf | past_exam
  levelId VARCHAR(128),
  subjectId VARCHAR(128),
  difficulty VARCHAR(32),
  coveredTopicIds JSONB NOT NULL DEFAULT '[]',
  topicQuestionCounts JSONB NOT NULL DEFAULT '{}',
  videos JSONB NOT NULL DEFAULT '[]',
  digitalFileUrl TEXT,
  coverImageUrl TEXT,
  verificationStatus VARCHAR(32) NOT NULL DEFAULT 'verified',
  isDefault BOOLEAN NOT NULL DEFAULT FALSE,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE student_books (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  studentId VARCHAR(128) NOT NULL,
  assignedByProviderId VARCHAR(128),
  resourceId VARCHAR(128) NOT NULL,
  completedTopicIds JSONB NOT NULL DEFAULT '[]',
  solvedCountsByTopic JSONB NOT NULL DEFAULT '{}',
  watchedVideoIds JSONB NOT NULL DEFAULT '[]',
  completionPercentage NUMERIC(5,2) NOT NULL DEFAULT 0,
  sortOrder INTEGER NOT NULL DEFAULT 0,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE library_seats (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128) NOT NULL,
  branchId VARCHAR(128),
  city VARCHAR(64) NOT NULL,
  district VARCHAR(64),
  zoneName VARCHAR(64) NOT NULL,
  seatCode VARCHAR(32) NOT NULL,
  features JSONB NOT NULL DEFAULT '[]',
  hourlyPrice NUMERIC(10,2) NOT NULL DEFAULT 0,
  dailyPrice NUMERIC(10,2) NOT NULL DEFAULT 0,
  currentStatus VARCHAR(32) NOT NULL DEFAULT 'available',
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE library_reservations (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128) NOT NULL,
  seatId VARCHAR(128) NOT NULL,
  studentId VARCHAR(128) NOT NULL,
  reservationDate DATE NOT NULL,
  startTime VARCHAR(8) NOT NULL,
  endTime VARCHAR(8) NOT NULL,
  qrToken VARCHAR(128) NOT NULL UNIQUE,
  status VARCHAR(32) NOT NULL DEFAULT 'confirmed',
  paymentStatus VARCHAR(32) NOT NULL DEFAULT 'paid',
  totalAmount NUMERIC(10,2) NOT NULL DEFAULT 0,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE library_borrows (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128) NOT NULL,
  resourceId VARCHAR(128) NOT NULL,
  barcode VARCHAR(64) NOT NULL,
  studentId VARCHAR(128) NOT NULL,
  issuedByUserId VARCHAR(128) NOT NULL,
  borrowedAt TIMESTAMPTZ NOT NULL,
  dueDate DATE NOT NULL,
  returnedAt TIMESTAMPTZ,
  lateFeeAmount NUMERIC(10,2) NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'borrowed',
  updatedAt TIMESTAMPTZ NOT NULL
);

-- ============================================================================
-- 6. RANDEVU, İLETİŞİM, ETKİNLİK & TOPLULUK
-- ============================================================================

CREATE TABLE services (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  contextType VARCHAR(24) NOT NULL DEFAULT 'independent', -- independent | organization
  ownerProviderId VARCHAR(128),
  title VARCHAR(255) NOT NULL,
  description TEXT,
  serviceType VARCHAR(32) NOT NULL,
  providerRole VARCHAR(32) NOT NULL,
  subjectId VARCHAR(128),
  durationMinutes INTEGER NOT NULL,
  bufferMinutes INTEGER NOT NULL DEFAULT 0,
  basePrice NUMERIC(12,2) NOT NULL DEFAULT 0,
  pricingVariations JSONB NOT NULL DEFAULT '[]',
  isOnlineAvailable BOOLEAN NOT NULL DEFAULT TRUE,
  assignedProviderIds JSONB NOT NULL DEFAULT '[]',
  maxParticipants INTEGER NOT NULL DEFAULT 1,
  cancellationPolicy TEXT,
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE provider_schedules (
  id VARCHAR(256) PRIMARY KEY, -- Deterministik ID: {orgId_or_independent}_{providerId}
  orgId VARCHAR(128),
  contextType VARCHAR(24) NOT NULL DEFAULT 'independent',
  providerId VARCHAR(128) NOT NULL,
  providerRole VARCHAR(32) NOT NULL,
  weeklyHours JSONB NOT NULL DEFAULT '{}',
  blockedDates JSONB NOT NULL DEFAULT '[]',
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE appointments (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  contextType VARCHAR(24) NOT NULL DEFAULT 'independent',
  linkId VARCHAR(256),
  serviceId VARCHAR(128) NOT NULL,
  studentId VARCHAR(128) NOT NULL,
  providerId VARCHAR(128) NOT NULL, -- Müsaitlik çakışma kontrolü her zaman providerId bazlı (tek insan = tek takvim) yapılır
  providerRole VARCHAR(32) NOT NULL,
  requesterId VARCHAR(128) NOT NULL,
  appointmentDate DATE NOT NULL,
  startTime VARCHAR(8) NOT NULL,
  endTime VARCHAR(8) NOT NULL,
  isOnline BOOLEAN NOT NULL DEFAULT TRUE,
  meetingUrl TEXT,
  roomId VARCHAR(128),
  sessionNotes TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  paymentStatus VARCHAR(32) NOT NULL DEFAULT 'unpaid',
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE conversations (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  conversationType VARCHAR(32) NOT NULL DEFAULT 'direct', -- direct | discovery_pre_link | parent_teacher
  participantIds JSONB NOT NULL DEFAULT '[]',
  participantMeta JSONB NOT NULL DEFAULT '{}',
  unreadCounts JSONB NOT NULL DEFAULT '{}',
  contactMaskingEnabled BOOLEAN NOT NULL DEFAULT FALSE, -- Keşif ön sohbetinde telefon/IBAN paylaşım koruması
  lastMessageText TEXT,
  lastMessageAt TIMESTAMPTZ,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

-- Firestore Subcollection: conversations/{conversationId}/messages/{messageId}
CREATE TABLE conversations__messages (
  id VARCHAR(128) PRIMARY KEY,
  conversationId VARCHAR(128) NOT NULL,
  senderId VARCHAR(128) NOT NULL,
  messageText TEXT,
  attachmentUrl TEXT,
  attachmentType VARCHAR(32),
  readBy JSONB NOT NULL DEFAULT '[]',
  createdAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE academy_events (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  organizerId VARCHAR(128) NOT NULL,
  city VARCHAR(64),
  title VARCHAR(255) NOT NULL,
  description TEXT,
  category VARCHAR(64) NOT NULL,
  targetAudience JSONB NOT NULL DEFAULT '[]',
  isOnline BOOLEAN NOT NULL DEFAULT TRUE,
  locationText TEXT,
  meetingUrl TEXT,
  bannerUrl TEXT,
  startsAt TIMESTAMPTZ NOT NULL,
  endsAt TIMESTAMPTZ NOT NULL,
  capacity INTEGER,
  registeredCount INTEGER NOT NULL DEFAULT 0,
  ticketPrice NUMERIC(12,2) NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'published',
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE event_registrations (
  id VARCHAR(256) PRIMARY KEY, -- Deterministik ID: {eventId}_{userId}
  eventId VARCHAR(128) NOT NULL,
  userId VARCHAR(128) NOT NULL,
  orgId VARCHAR(128),
  rsvpStatus VARCHAR(32) NOT NULL DEFAULT 'registered', -- registered | checked_in | attended | cancelled
  ticketCode VARCHAR(64) UNIQUE, -- Turnike / Danışma QR doğrulama kodu
  checkedInAt TIMESTAMPTZ,
  paidAmount NUMERIC(12,2) NOT NULL DEFAULT 0,
  registeredAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE academic_calendar (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  title VARCHAR(255) NOT NULL,
  description TEXT,
  category VARCHAR(64) NOT NULL,
  targetAudience JSONB NOT NULL DEFAULT '[]',
  startDate DATE NOT NULL,
  endDate DATE NOT NULL,
  createdAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE announcements (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  authorId VARCHAR(128) NOT NULL,
  title VARCHAR(255) NOT NULL,
  summary TEXT,
  content TEXT NOT NULL,
  category VARCHAR(64),
  priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  targetAudience JSONB NOT NULL DEFAULT '[]',
  isPinned BOOLEAN NOT NULL DEFAULT FALSE,
  bannerUrl TEXT,
  actionUrl TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'published',
  viewsCount INTEGER NOT NULL DEFAULT 0,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE community_posts (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  authorId VARCHAR(128) NOT NULL,
  postType VARCHAR(32) NOT NULL DEFAULT 'discussion',
  title VARCHAR(255),
  body TEXT NOT NULL,
  mediaUrls JSONB NOT NULL DEFAULT '[]',
  tags JSONB NOT NULL DEFAULT '[]',
  likesCount INTEGER NOT NULL DEFAULT 0,
  commentsCount INTEGER NOT NULL DEFAULT 0,
  moderationStatus VARCHAR(32) NOT NULL DEFAULT 'approved',
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

-- Firestore Subcollection: community_posts/{postId}/comments/{commentId}
CREATE TABLE community_posts__comments (
  id VARCHAR(128) PRIMARY KEY,
  postId VARCHAR(128) NOT NULL,
  authorId VARCHAR(128) NOT NULL,
  body TEXT NOT NULL,
  likesCount INTEGER NOT NULL DEFAULT 0,
  createdAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

-- ============================================================================
-- 7. KURUMSAL ŞUBE, SINIF & EVRENSEL TURNİKE / BİLET GEÇİŞ MOTORU
-- ============================================================================

CREATE TABLE organization_branches (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128) NOT NULL,
  name VARCHAR(255) NOT NULL,
  city VARCHAR(64) NOT NULL,
  district VARCHAR(64),
  address TEXT,
  phone VARCHAR(32),
  rooms JSONB NOT NULL DEFAULT '[]',
  managerUserId VARCHAR(128),
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE organization_classes (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128) NOT NULL,
  branchId VARCHAR(128) NOT NULL,
  name VARCHAR(128) NOT NULL,
  gradeId VARCHAR(64),
  branchCode VARCHAR(32),
  advisorCoachId VARCHAR(128),
  studentCount INTEGER NOT NULL DEFAULT 0,
  academicYear VARCHAR(16) NOT NULL,
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE organization_feedbacks (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128) NOT NULL,
  branchId VARCHAR(128),
  submittedByUserId VARCHAR(128) NOT NULL,
  submitterRole VARCHAR(32) NOT NULL,
  targetCoachId VARCHAR(128),
  rating INTEGER,
  category VARCHAR(64),
  comment TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'open',
  createdAt TIMESTAMPTZ NOT NULL
);

-- Evrensel Fiziksel Geçiş & Bilet Doğrulama (Kurum Yoklama + Kütüphane Masa + Mağaza/Koç Etkinlik Bileti + Ziyaretçi)
CREATE TABLE turnstile_logs (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128), -- Bağımsız koç/eğitmen etkinliğinde NULL olabilir
  branchId VARCHAR(128),
  gateId VARCHAR(64) NOT NULL,
  entryCategory VARCHAR(32) NOT NULL, -- institution_attendance | library_seat_checkin | event_ticket_checkin | visitor_pass
  referenceType VARCHAR(32) NOT NULL DEFAULT 'none', -- none | membership | library_reservation | event_registration
  referenceId VARCHAR(256), -- İlgili rezervasyon veya etkinlik bilet kayıt ID'si
  qrTokenUsed VARCHAR(128),
  userId VARCHAR(128),
  visitorName VARCHAR(128),
  direction VARCHAR(8) NOT NULL, -- in | out
  accessMethod VARCHAR(16) NOT NULL, -- qr | card | manual
  scannedByUserId VARCHAR(128),
  isLate BOOLEAN NOT NULL DEFAULT FALSE,
  parentNotified BOOLEAN NOT NULL DEFAULT FALSE,
  occurredAt TIMESTAMPTZ NOT NULL,
  expiresAt TIMESTAMPTZ -- TTL
);

-- ============================================================================
-- 8. YAYINCI & SORU BANKASI ÜRETİMİ
-- ============================================================================

CREATE TABLE publisher_questions (
  id VARCHAR(128) PRIMARY KEY,
  publisherOrgId VARCHAR(128) NOT NULL,
  authorUserId VARCHAR(128) NOT NULL,
  draftId VARCHAR(128),
  levelId VARCHAR(128) NOT NULL,
  subjectId VARCHAR(128) NOT NULL,
  topicId VARCHAR(128) NOT NULL,
  difficulty VARCHAR(16) NOT NULL,
  questionText TEXT,
  questionImageUrl TEXT,
  options JSONB NOT NULL DEFAULT '[]',
  correctAnswer VARCHAR(16) NOT NULL,
  solutionText TEXT,
  solutionVideoUrl TEXT,
  royaltyAmount NUMERIC(10,2) NOT NULL DEFAULT 0,
  reviewStatus VARCHAR(32) NOT NULL DEFAULT 'draft',
  reviewedBy VARCHAR(128),
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE publisher_drafts (
  id VARCHAR(128) PRIMARY KEY,
  publisherOrgId VARCHAR(128) NOT NULL,
  title VARCHAR(255) NOT NULL,
  draftType VARCHAR(32) NOT NULL,
  levelId VARCHAR(128),
  subjectId VARCHAR(128),
  questionIds JSONB NOT NULL DEFAULT '[]',
  targetResourceId VARCHAR(128),
  status VARCHAR(32) NOT NULL DEFAULT 'editing',
  createdBy VARCHAR(128) NOT NULL,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

-- ============================================================================
-- 9. MAĞAZA, KOTA SAAS FİNANS, ÖN ÖDEMELİ CÜZDAN & KİŞİSEL CARİ DEFTER
-- ============================================================================

CREATE TABLE store_products (
  id VARCHAR(128) PRIMARY KEY,
  sellerOrgId VARCHAR(128) NOT NULL,
  sellerCity VARCHAR(64) NOT NULL,
  sellerDistrict VARCHAR(64),
  shipsNationwide BOOLEAN NOT NULL DEFAULT FALSE,
  resourceId VARCHAR(128),
  title VARCHAR(255) NOT NULL,
  description TEXT,
  category VARCHAR(64) NOT NULL, -- book | stationery | digital_product | coaching_package
  sku VARCHAR(64),
  price NUMERIC(12,2) NOT NULL,
  compareAtPrice NUMERIC(12,2),
  stockQuantity INTEGER NOT NULL DEFAULT 0,
  criticalStockThreshold INTEGER NOT NULL DEFAULT 5,
  imageUrls JSONB NOT NULL DEFAULT '[]',
  isCampaignFeatured BOOLEAN NOT NULL DEFAULT FALSE,
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE store_orders (
  id VARCHAR(128) PRIMARY KEY,
  orderNumber VARCHAR(64) NOT NULL UNIQUE,
  buyerUserId VARCHAR(128) NOT NULL, -- Satın alan (öğrenci, veli, koç veya kurum yetkilisi)
  beneficiaryStudentId VARCHAR(128), -- Kitabın otomatik student_books takibine ekleneceği öğrenci UID'si
  autoSyncToStudentBooks BOOLEAN NOT NULL DEFAULT TRUE,
  sellerOrgId VARCHAR(128) NOT NULL,
  items JSONB NOT NULL DEFAULT '[]',
  subtotalAmount NUMERIC(12,2) NOT NULL,
  discountAmount NUMERIC(12,2) NOT NULL DEFAULT 0,
  shippingAmount NUMERIC(12,2) NOT NULL DEFAULT 0,
  totalAmount NUMERIC(12,2) NOT NULL,
  commissionAmount NUMERIC(12,2) NOT NULL DEFAULT 0,
  couponCode VARCHAR(64),
  deliveryMethod VARCHAR(24) NOT NULL DEFAULT 'store_pickup', -- store_pickup | cargo | digital
  shippingAddress JSONB,
  cargoCompany VARCHAR(64),
  cargoTrackingCode VARCHAR(128),
  paymentProvider VARCHAR(32),
  paymentStatus VARCHAR(32) NOT NULL DEFAULT 'pending',
  orderStatus VARCHAR(32) NOT NULL DEFAULT 'created',
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE order_returns (
  id VARCHAR(128) PRIMARY KEY,
  orderId VARCHAR(128) NOT NULL,
  buyerUserId VARCHAR(128) NOT NULL,
  sellerOrgId VARCHAR(128) NOT NULL,
  returnType VARCHAR(16) NOT NULL,
  items JSONB NOT NULL DEFAULT '[]',
  reason TEXT NOT NULL,
  refundAmount NUMERIC(12,2) NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'requested',
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

-- Kota Paketleri (Özel Ders Hocası, Kurum, Kırtasiye, Kütüphane) & Sponsorlu Öğrenci AI Hakları
CREATE TABLE subscriptions (
  id VARCHAR(128) PRIMARY KEY,
  subscriberType VARCHAR(24) NOT NULL, -- private_tutor | organization | coach | student_entitlement
  billingType VARCHAR(32) NOT NULL, -- monthly_quota | prepaid_per_student_28d | sponsored_free
  userId VARCHAR(128),
  orgId VARCHAR(128),
  planCode VARCHAR(64) NOT NULL, -- tutor_10 | tutor_25 | store_standard | library_pro | institution_100 | student_free
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  activeStudentQuota INTEGER NOT NULL DEFAULT 0, -- Özel ders hocası / kurum aktif öğrenci kotası
  productQuota INTEGER NOT NULL DEFAULT 0, -- Kırtasiye/mağaza ilan kotası
  seatQuota INTEGER NOT NULL DEFAULT 0, -- Kütüphane masa veya kurum koltuk kotası
  aiQuestionQuota INTEGER NOT NULL DEFAULT 20, -- Ücretsiz öğrenci temel hakkı veya sponsorlu yüksek hak
  aiQuestionUsed INTEGER NOT NULL DEFAULT 0,
  autoRenew BOOLEAN NOT NULL DEFAULT FALSE,
  startsAt TIMESTAMPTZ NOT NULL,
  endsAt TIMESTAMPTZ NOT NULL,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

-- Sistem Ön Ödemeli Cüzdanı (Koçun 28 günlük kesintileri & Kurum/Eğitmen sistem kredisi — Yalnızca Sunucu Yazar)
CREATE TABLE wallets (
  id VARCHAR(128) PRIMARY KEY, -- userId veya orgId
  ownerType VARCHAR(16) NOT NULL, -- user | organization
  ownerUserId VARCHAR(128),
  ownerOrgId VARCHAR(128),
  cashBalance NUMERIC(12,2) NOT NULL DEFAULT 0, -- Ön ödemeli gerçek sistem bakiyesi
  bonusBalance NUMERIC(12,2) NOT NULL DEFAULT 0, -- Hoş geldin hediyesi / referans / çikolata bankası
  currency VARCHAR(8) NOT NULL DEFAULT 'TRY',
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE wallet_transactions (
  id VARCHAR(128) PRIMARY KEY,
  walletId VARCHAR(128) NOT NULL,
  transactionType VARCHAR(32) NOT NULL, -- deposit | coach_28d_activation | quota_plan_payment | referral_reward | chocolate_reward | refund
  balanceBucket VARCHAR(16) NOT NULL DEFAULT 'cash',
  amount NUMERIC(12,2) NOT NULL,
  balanceAfter NUMERIC(12,2) NOT NULL,
  referenceType VARCHAR(32), -- student_provider_link | subscription | order | referral
  referenceId VARCHAR(256),
  description TEXT,
  createdAt TIMESTAMPTZ NOT NULL
);

-- Platform Hakedişleri (Yayıncı yazar telifleri, kurum/mağaza hakedişleri)
CREATE TABLE payout_accruals (
  id VARCHAR(128) PRIMARY KEY,
  payeeType VARCHAR(32) NOT NULL, -- coach | private_tutor | bookstore | publisher_author
  payeeUserId VARCHAR(128),
  payeeOrgId VARCHAR(128),
  sourceType VARCHAR(32) NOT NULL,
  sourceId VARCHAR(128) NOT NULL,
  grossAmount NUMERIC(12,2) NOT NULL,
  platformCommission NUMERIC(12,2) NOT NULL DEFAULT 0,
  netPayableAmount NUMERIC(12,2) NOT NULL,
  payoutStatus VARCHAR(32) NOT NULL DEFAULT 'accrued',
  paidAt TIMESTAMPTZ,
  createdAt TIMESTAMPTZ NOT NULL
);

-- Eğitimcinin Kişisel Cari / Tahsilat Defteri (Veli/Öğrenci -> Koç/Hoca özel anlaşmaları; Sistem muhasebesinden BAĞIMSIZ)
CREATE TABLE provider_client_ledgers (
  id VARCHAR(128) PRIMARY KEY,
  providerId VARCHAR(128) NOT NULL,
  studentId VARCHAR(128) NOT NULL,
  linkId VARCHAR(256) NOT NULL,
  orgId VARCHAR(128), -- Bağımsız defter ise NULL
  title VARCHAR(255) NOT NULL, -- ör. "Aralık Koçluk Ücreti" veya "8 Ders Matematik Paketi"
  billingCycleDays INTEGER NOT NULL DEFAULT 30, -- Koçun veliyle anlaştığı özel periyot (28/30/seans)
  agreedAmount NUMERIC(12,2) NOT NULL,
  paidAmount NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency VARCHAR(8) NOT NULL DEFAULT 'TRY',
  dueDate DATE NOT NULL,
  paidAt TIMESTAMPTZ,
  paymentMethod VARCHAR(32), -- iban | cash | card_external | other
  status VARCHAR(24) NOT NULL DEFAULT 'upcoming', -- upcoming | partial | paid | overdue | cancelled
  reminderSentAt TIMESTAMPTZ,
  notes TEXT,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE coupons (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  discountType VARCHAR(16) NOT NULL,
  discountValue NUMERIC(10,2) NOT NULL,
  applicableTo VARCHAR(32) NOT NULL DEFAULT 'all',
  maxUsage INTEGER,
  currentUsage INTEGER NOT NULL DEFAULT 0,
  startsAt TIMESTAMPTZ,
  endsAt TIMESTAMPTZ,
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  createdAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE referrals (
  id VARCHAR(128) PRIMARY KEY,
  referrerUserId VARCHAR(128) NOT NULL,
  refereeUserId VARCHAR(128) NOT NULL,
  referralCode VARCHAR(64) NOT NULL,
  rewardType VARCHAR(32) NOT NULL,
  rewardAmount NUMERIC(10,2) NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'completed',
  createdAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE abandoned_carts (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  userId VARCHAR(128) NOT NULL,
  contactEmail VARCHAR(255),
  contactPhone VARCHAR(32),
  items JSONB NOT NULL DEFAULT '[]',
  subtotalAmount NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency VARCHAR(8) NOT NULL DEFAULT 'TRY',
  recoveryCouponId VARCHAR(128),
  reminderCount INTEGER NOT NULL DEFAULT 0,
  lastReminderSentAt TIMESTAMPTZ,
  reminderChannelsUsed JSONB NOT NULL DEFAULT '[]',
  status VARCHAR(32) NOT NULL DEFAULT 'abandoned',
  recoveredOrderId VARCHAR(128),
  abandonedAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  expiresAt TIMESTAMPTZ -- TTL
);

-- ============================================================================
-- 10. YAPAY ZEKÂ & ROL BAZLI ÖN FİLTRELİ RAG (PRE-FILTERED RBAC RAG)
-- ============================================================================

CREATE TABLE ai_chats (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  userId VARCHAR(128) NOT NULL,
  userRoleId VARCHAR(64) NOT NULL,
  targetStudentId VARCHAR(128),
  assistantType VARCHAR(32) NOT NULL, -- student_assistant | parent_assistant | coach_on_assistant | org_assistant | admin_assistant
  title VARCHAR(255),
  messageCount INTEGER NOT NULL DEFAULT 0,
  lastCoachViewedCount INTEGER NOT NULL DEFAULT 0,
  lastMessageAt TIMESTAMPTZ,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

-- Firestore Subcollection: ai_chats/{chatId}/messages/{messageId}
CREATE TABLE ai_chats__messages (
  id VARCHAR(128) PRIMARY KEY,
  chatId VARCHAR(128) NOT NULL,
  senderRole VARCHAR(16) NOT NULL,
  content TEXT,
  retrievedChunkIds JSONB NOT NULL DEFAULT '[]',
  toolCallsSummary JSONB,
  tokenUsage JSONB,
  isError BOOLEAN NOT NULL DEFAULT FALSE,
  createdAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE question_vault (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  studentId VARCHAR(128) NOT NULL,
  assignedTutorId VARCHAR(128),
  linkId VARCHAR(256),
  sourceType VARCHAR(32) NOT NULL,
  examResultId VARCHAR(128),
  subjectId VARCHAR(128),
  topicId VARCHAR(128),
  questionText TEXT,
  questionImageUrl TEXT,
  learningStyleUsed VARCHAR(32),
  aiSolutionText TEXT,
  aiDiagramSvg TEXT,
  aiAudioUrl TEXT,
  tutorNotes TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'ai_solved',
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE ai_knowledge_index (
  id VARCHAR(128) PRIMARY KEY,
  sourceCollection VARCHAR(64) NOT NULL,
  sourceDocId VARCHAR(128) NOT NULL,
  entityType VARCHAR(40) NOT NULL, -- student_summary | exam_insight | assessment_insight | org_summary | local_directory | blueprint_doc | solved_question
  entityId VARCHAR(128) NOT NULL,
  visibilityScope VARCHAR(32) NOT NULL, -- system_shared | city_local | org_scoped | provider_student | family_shared | private_user
  allowedRoles JSONB NOT NULL DEFAULT '[]',
  allowedUserIds JSONB NOT NULL DEFAULT '[]',
  orgId VARCHAR(128),
  studentId VARCHAR(128),
  subjectId VARCHAR(128),
  city VARCHAR(64),
  chunkIndex INTEGER NOT NULL DEFAULT 0,
  structuredSummary TEXT NOT NULL,
  tokenCount INTEGER NOT NULL DEFAULT 0,
  contentHash VARCHAR(64) NOT NULL, -- Değişmeyen veride tekrar embedding maliyetini önleyen SHA-256
  embeddingModel VARCHAR(64),
  vectorRefId VARCHAR(128),
  lastIndexedAt TIMESTAMPTZ NOT NULL,
  expiresAt TIMESTAMPTZ -- TTL
);

CREATE TABLE ai_sync_queue (
  id VARCHAR(128) PRIMARY KEY,
  eventType VARCHAR(64) NOT NULL,
  sourceCollection VARCHAR(64) NOT NULL,
  sourceDocId VARCHAR(128) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}',
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  retryCount INTEGER NOT NULL DEFAULT 0,
  createdAt TIMESTAMPTZ NOT NULL,
  processedAt TIMESTAMPTZ,
  expiresAt TIMESTAMPTZ -- TTL
);

-- ============================================================================
-- 11. PANEL MEDYA, ÇOKLU DİL (i18n) & PAZARLAMA STÜDYOSU
-- ============================================================================

CREATE TABLE media_assets (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  uploadedBy VARCHAR(128) NOT NULL,
  fileName VARCHAR(255) NOT NULL,
  mimeType VARCHAR(128) NOT NULL,
  sizeBytes BIGINT NOT NULL,
  storagePath TEXT NOT NULL,
  publicUrl TEXT,
  folder VARCHAR(64),
  createdAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE i18n_translations (
  id VARCHAR(128) PRIMARY KEY,
  locale VARCHAR(10) NOT NULL,
  namespace VARCHAR(64) NOT NULL,
  entries JSONB NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE marketing_assets (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  assetType VARCHAR(32) NOT NULL,
  title VARCHAR(255) NOT NULL,
  copyPack JSONB NOT NULL DEFAULT '{}',
  imageRecipes JSONB NOT NULL DEFAULT '[]',
  storyboardScenes JSONB NOT NULL DEFAULT '[]',
  createdBy VARCHAR(128) NOT NULL,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

-- ============================================================================
-- 12. PANEL İÇİ CRM & İK BAŞVURU YÖNETİMİ
-- ============================================================================

CREATE TABLE crm_pipelines (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  name VARCHAR(128) NOT NULL,
  pipelineType VARCHAR(32) NOT NULL DEFAULT 'sales',
  stages JSONB NOT NULL DEFAULT '[]',
  automationRules JSONB NOT NULL DEFAULT '[]',
  isDefault BOOLEAN NOT NULL DEFAULT FALSE,
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  createdBy VARCHAR(128) NOT NULL,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE,
  deletedAt TIMESTAMPTZ,
  deletedBy VARCHAR(128)
);

CREATE TABLE crm_forms (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  title VARCHAR(255) NOT NULL,
  description TEXT,
  formType VARCHAR(32) NOT NULL DEFAULT 'panel_intake',
  targetPipelineId VARCHAR(128),
  defaultStageId VARCHAR(64),
  fields JSONB NOT NULL DEFAULT '[]',
  successMessage TEXT,
  autoAssignUserId VARCHAR(128),
  submissionCount INTEGER NOT NULL DEFAULT 0,
  isActive BOOLEAN NOT NULL DEFAULT TRUE,
  createdBy VARCHAR(128) NOT NULL,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

-- Firestore Subcollection: crm_forms/{formId}/submissions/{submissionId}
CREATE TABLE crm_forms__submissions (
  id VARCHAR(128) PRIMARY KEY,
  formId VARCHAR(128) NOT NULL,
  leadId VARCHAR(128),
  submittedByUserId VARCHAR(128),
  answers JSONB NOT NULL DEFAULT '{}',
  submittedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE crm_leads (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  pipelineId VARCHAR(128),
  stageId VARCHAR(64),
  sourceFormId VARCHAR(128),
  convertedUserId VARCHAR(128),
  assignedToUserId VARCHAR(128),
  leadType VARCHAR(32) NOT NULL DEFAULT 'student',
  firstName VARCHAR(100) NOT NULL,
  lastName VARCHAR(100),
  email VARCHAR(255),
  phone VARCHAR(32),
  city VARCHAR(64),
  gradeOrOrgInfo VARCHAR(128),
  sourceChannel VARCHAR(32) NOT NULL DEFAULT 'whatsapp',
  estimatedValue NUMERIC(12,2) NOT NULL DEFAULT 0,
  leadScore INTEGER NOT NULL DEFAULT 0,
  tags JSONB NOT NULL DEFAULT '[]',
  customFields JSONB NOT NULL DEFAULT '{}',
  nextFollowUpAt TIMESTAMPTZ,
  lastContactedAt TIMESTAMPTZ,
  meetings JSONB NOT NULL DEFAULT '[]',
  status VARCHAR(32) NOT NULL DEFAULT 'open',
  lostReason TEXT,
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE,
  deletedAt TIMESTAMPTZ,
  deletedBy VARCHAR(128)
);

CREATE TABLE hr_applications (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  applicantUserId VARCHAR(128),
  applicationType VARCHAR(32) NOT NULL,
  firstName VARCHAR(100) NOT NULL,
  lastName VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  city VARCHAR(64),
  university VARCHAR(150),
  department VARCHAR(150),
  graduationYear INTEGER,
  experienceYears INTEGER NOT NULL DEFAULT 0,
  subjects JSONB NOT NULL DEFAULT '[]',
  cvStorageUrl TEXT,
  certificateUrls JSONB NOT NULL DEFAULT '[]',
  introVideoUrl TEXT,
  coverLetter TEXT,
  interviewScore NUMERIC(5,2),
  reviewerNotes TEXT,
  reviewedBy VARCHAR(128),
  reviewedAt TIMESTAMPTZ,
  status VARCHAR(32) NOT NULL DEFAULT 'submitted',
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

-- ============================================================================
-- 13. DURUM DEĞERLENDİRMESİ, SİSTEM & DEVOPS
-- ============================================================================

CREATE TABLE analytics_rollups (
  id VARCHAR(256) PRIMARY KEY, -- Deterministik ID: {scopeType}_{scopeId}_{periodKey}
  scopeType VARCHAR(16) NOT NULL, -- global | org | branch | class | coach | private_tutor
  scopeId VARCHAR(128) NOT NULL,
  orgId VARCHAR(128),
  periodType VARCHAR(16) NOT NULL,
  periodKey VARCHAR(16) NOT NULL,
  academic JSONB NOT NULL DEFAULT '{}',
  finance JSONB NOT NULL DEFAULT '{}',
  operations JSONB NOT NULL DEFAULT '{}',
  lastCalculatedAt TIMESTAMPTZ NOT NULL,
  schemaVersion INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE risk_alerts (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  branchId VARCHAR(128),
  classId VARCHAR(128),
  targetType VARCHAR(32) NOT NULL,
  targetId VARCHAR(128) NOT NULL,
  targetName VARCHAR(255) NOT NULL,
  assignedCoachId VARCHAR(128),
  category VARCHAR(64) NOT NULL,
  severity VARCHAR(16) NOT NULL,
  title VARCHAR(255) NOT NULL,
  summary TEXT NOT NULL,
  metricsSnapshot JSONB NOT NULL DEFAULT '{}',
  aiRecommendation TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'open',
  handledBy VARCHAR(128),
  resolutionNote TEXT,
  detectedAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL,
  resolvedAt TIMESTAMPTZ,
  expiresAt TIMESTAMPTZ, -- TTL
  isDeleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE system_settings (
  id VARCHAR(64) PRIMARY KEY, -- system | financial | referral | notifications | security | curriculum_rules
  config JSONB NOT NULL DEFAULT '{}',
  updatedAt TIMESTAMPTZ NOT NULL,
  updatedBy VARCHAR(128)
);

CREATE TABLE system_site_blueprint (
  id VARCHAR(128) PRIMARY KEY,
  panelKey VARCHAR(64) NOT NULL,
  pageKey VARCHAR(64) NOT NULL,
  routePath VARCHAR(255) NOT NULL,
  connectedCollections JSONB NOT NULL DEFAULT '[]',
  dataBindings JSONB NOT NULL DEFAULT '{}',
  requiredPermissions JSONB NOT NULL DEFAULT '[]',
  ragSummary TEXT,
  updatedAt TIMESTAMPTZ NOT NULL,
  updatedBy VARCHAR(128)
);

CREATE TABLE admin_dev_notes (
  id VARCHAR(128) PRIMARY KEY,
  authorId VARCHAR(128) NOT NULL,
  routePath VARCHAR(255),
  title VARCHAR(255) NOT NULL,
  noteBody TEXT NOT NULL,
  priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  status VARCHAR(16) NOT NULL DEFAULT 'open',
  createdAt TIMESTAMPTZ NOT NULL,
  updatedAt TIMESTAMPTZ NOT NULL
);

CREATE TABLE notifications (
  id VARCHAR(128) PRIMARY KEY,
  userId VARCHAR(128) NOT NULL,
  orgId VARCHAR(128),
  notifType VARCHAR(64) NOT NULL,
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  actionLink TEXT,
  isRead BOOLEAN NOT NULL DEFAULT FALSE,
  createdAt TIMESTAMPTZ NOT NULL,
  expiresAt TIMESTAMPTZ -- TTL
);

CREATE TABLE communication_logs (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  userId VARCHAR(128),
  channel VARCHAR(16) NOT NULL,
  direction VARCHAR(16) NOT NULL,
  recipient VARCHAR(255) NOT NULL,
  templateName VARCHAR(128),
  providerMessageId VARCHAR(128),
  deliveryStatus VARCHAR(32) NOT NULL,
  payloadSummary JSONB NOT NULL DEFAULT '{}',
  createdAt TIMESTAMPTZ NOT NULL,
  expiresAt TIMESTAMPTZ -- TTL
);

CREATE TABLE audit_logs (
  id VARCHAR(128) PRIMARY KEY,
  orgId VARCHAR(128),
  performedBy VARCHAR(128) NOT NULL,
  actionType VARCHAR(32) NOT NULL,
  targetCollection VARCHAR(64) NOT NULL,
  targetDocId VARCHAR(128) NOT NULL,
  changesDiff JSONB,
  createdAt TIMESTAMPTZ NOT NULL,
  expiresAt TIMESTAMPTZ -- TTL
);

CREATE TABLE error_logs (
  id VARCHAR(128) PRIMARY KEY,
  userId VARCHAR(128),
  source VARCHAR(32) NOT NULL,
  severity VARCHAR(16) NOT NULL,
  errorCode VARCHAR(64),
  errorMessage TEXT NOT NULL,
  errorStack TEXT,
  routePath VARCHAR(255),
  metadata JSONB NOT NULL DEFAULT '{}',
  status VARCHAR(16) NOT NULL DEFAULT 'open',
  createdAt TIMESTAMPTZ NOT NULL,
  expiresAt TIMESTAMPTZ -- TTL
);

-- ============================================================================
-- TÜM İLİŞKİLER VE YABANCI ANAHTARLAR (ALTER TABLE)
-- ============================================================================

-- Kategori 1
ALTER TABLE users ADD CONSTRAINT fk_users_default_org FOREIGN KEY (defaultOrgId) REFERENCES organizations(id);
ALTER TABLE users ADD CONSTRAINT fk_users_active_course_org FOREIGN KEY (activeCourseOrgId) REFERENCES organizations(id);
ALTER TABLE users ADD CONSTRAINT fk_users_active_coach FOREIGN KEY (activeCoachId) REFERENCES users(uid);
ALTER TABLE users ADD CONSTRAINT fk_users_active_coach_org FOREIGN KEY (activeCoachOrgId) REFERENCES organizations(id);
ALTER TABLE users ADD CONSTRAINT fk_users_active_coach_link FOREIGN KEY (activeCoachLinkId) REFERENCES student_provider_links(id);
ALTER TABLE organizations ADD CONSTRAINT fk_orgs_owner FOREIGN KEY (ownerUserId) REFERENCES users(uid);
ALTER TABLE organizations ADD CONSTRAINT fk_orgs_parent FOREIGN KEY (parentOrgId) REFERENCES organizations(id);
ALTER TABLE memberships ADD CONSTRAINT fk_memberships_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE memberships ADD CONSTRAINT fk_memberships_user FOREIGN KEY (userId) REFERENCES users(uid);
ALTER TABLE memberships ADD CONSTRAINT fk_memberships_role FOREIGN KEY (roleId) REFERENCES rbac_roles(id);
ALTER TABLE memberships ADD CONSTRAINT fk_memberships_branch FOREIGN KEY (branchId) REFERENCES organization_branches(id);
ALTER TABLE memberships ADD CONSTRAINT fk_memberships_class FOREIGN KEY (classId) REFERENCES organization_classes(id);
ALTER TABLE provider_profiles ADD CONSTRAINT fk_prov_profile_user FOREIGN KEY (userId) REFERENCES users(uid);
ALTER TABLE student_provider_links ADD CONSTRAINT fk_spl_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE student_provider_links ADD CONSTRAINT fk_spl_provider FOREIGN KEY (providerId) REFERENCES users(uid);
ALTER TABLE student_provider_links ADD CONSTRAINT fk_spl_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE student_provider_links ADD CONSTRAINT fk_spl_last_tx FOREIGN KEY (lastPrepaidDeductionTxId) REFERENCES wallet_transactions(id);
ALTER TABLE family_links ADD CONSTRAINT fk_family_parent FOREIGN KEY (parentUserId) REFERENCES users(uid);
ALTER TABLE family_links ADD CONSTRAINT fk_family_student FOREIGN KEY (studentUserId) REFERENCES users(uid);
ALTER TABLE family_links ADD CONSTRAINT fk_family_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE user_devices ADD CONSTRAINT fk_devices_user FOREIGN KEY (userId) REFERENCES users(uid);

-- Kategori 2
ALTER TABLE curriculum_topics ADD CONSTRAINT fk_topics_level FOREIGN KEY (levelId) REFERENCES curriculum_levels(id);
ALTER TABLE curriculum_topics ADD CONSTRAINT fk_topics_subject FOREIGN KEY (subjectId) REFERENCES curriculum_subjects(id);

-- Kategori 3
ALTER TABLE daily_programs ADD CONSTRAINT fk_daily_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE program_templates ADD CONSTRAINT fk_prog_tpl_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE program_templates ADD CONSTRAINT fk_prog_tpl_owner FOREIGN KEY (ownerUserId) REFERENCES users(uid);
ALTER TABLE monthly_goals ADD CONSTRAINT fk_goals_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE monthly_goals ADD CONSTRAINT fk_goals_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE monthly_goals ADD CONSTRAINT fk_goals_provider FOREIGN KEY (createdByProviderId) REFERENCES users(uid);
ALTER TABLE study_sessions ADD CONSTRAINT fk_sessions_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE study_sessions ADD CONSTRAINT fk_sessions_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE study_sessions ADD CONSTRAINT fk_sessions_subject FOREIGN KEY (subjectId) REFERENCES curriculum_subjects(id);
ALTER TABLE study_sessions ADD CONSTRAINT fk_sessions_topic FOREIGN KEY (topicId) REFERENCES curriculum_topics(id);
ALTER TABLE courses ADD CONSTRAINT fk_courses_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE courses ADD CONSTRAINT fk_courses_instructor FOREIGN KEY (instructorId) REFERENCES users(uid);
ALTER TABLE courses__lessons ADD CONSTRAINT fk_lessons_course FOREIGN KEY (courseId) REFERENCES courses(id) ON DELETE CASCADE;
ALTER TABLE course_enrollments ADD CONSTRAINT fk_enroll_course FOREIGN KEY (courseId) REFERENCES courses(id);
ALTER TABLE course_enrollments ADD CONSTRAINT fk_enroll_student FOREIGN KEY (studentId) REFERENCES users(uid);

-- Kategori 4
ALTER TABLE exam_results ADD CONSTRAINT fk_exam_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE exam_results ADD CONSTRAINT fk_exam_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE exam_results ADD CONSTRAINT fk_exam_resource FOREIGN KEY (resourceId) REFERENCES resources_catalog(id);
ALTER TABLE exam_analyses ADD CONSTRAINT fk_analysis_exam FOREIGN KEY (examResultId) REFERENCES exam_results(id) ON DELETE CASCADE;
ALTER TABLE exam_analyses ADD CONSTRAINT fk_analysis_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE assessment_templates ADD CONSTRAINT fk_assess_tpl_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE assessment_responses ADD CONSTRAINT fk_assess_resp_tpl FOREIGN KEY (templateId) REFERENCES assessment_templates(id);
ALTER TABLE assessment_responses ADD CONSTRAINT fk_assess_resp_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE periodic_reports ADD CONSTRAINT fk_reports_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE periodic_reports ADD CONSTRAINT fk_reports_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE periodic_reports ADD CONSTRAINT fk_reports_coach FOREIGN KEY (coachId) REFERENCES users(uid);

-- Kategori 5
ALTER TABLE resources_catalog ADD CONSTRAINT fk_resources_publisher FOREIGN KEY (publisherOrgId) REFERENCES organizations(id);
ALTER TABLE resources_catalog ADD CONSTRAINT fk_resources_subject FOREIGN KEY (subjectId) REFERENCES curriculum_subjects(id);
ALTER TABLE student_books ADD CONSTRAINT fk_student_books_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE student_books ADD CONSTRAINT fk_student_books_provider FOREIGN KEY (assignedByProviderId) REFERENCES users(uid);
ALTER TABLE student_books ADD CONSTRAINT fk_student_books_resource FOREIGN KEY (resourceId) REFERENCES resources_catalog(id);
ALTER TABLE library_seats ADD CONSTRAINT fk_seats_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE library_seats ADD CONSTRAINT fk_seats_branch FOREIGN KEY (branchId) REFERENCES organization_branches(id);
ALTER TABLE library_reservations ADD CONSTRAINT fk_res_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE library_reservations ADD CONSTRAINT fk_res_seat FOREIGN KEY (seatId) REFERENCES library_seats(id);
ALTER TABLE library_reservations ADD CONSTRAINT fk_res_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE library_borrows ADD CONSTRAINT fk_borrows_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE library_borrows ADD CONSTRAINT fk_borrows_resource FOREIGN KEY (resourceId) REFERENCES resources_catalog(id);
ALTER TABLE library_borrows ADD CONSTRAINT fk_borrows_student FOREIGN KEY (studentId) REFERENCES users(uid);

-- Kategori 6
ALTER TABLE services ADD CONSTRAINT fk_services_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE services ADD CONSTRAINT fk_services_owner FOREIGN KEY (ownerProviderId) REFERENCES users(uid);
ALTER TABLE services ADD CONSTRAINT fk_services_subject FOREIGN KEY (subjectId) REFERENCES curriculum_subjects(id);
ALTER TABLE provider_schedules ADD CONSTRAINT fk_sched_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE provider_schedules ADD CONSTRAINT fk_sched_provider FOREIGN KEY (providerId) REFERENCES users(uid);
ALTER TABLE appointments ADD CONSTRAINT fk_appt_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE appointments ADD CONSTRAINT fk_appt_link FOREIGN KEY (linkId) REFERENCES student_provider_links(id);
ALTER TABLE appointments ADD CONSTRAINT fk_appt_service FOREIGN KEY (serviceId) REFERENCES services(id);
ALTER TABLE appointments ADD CONSTRAINT fk_appt_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE appointments ADD CONSTRAINT fk_appt_provider FOREIGN KEY (providerId) REFERENCES users(uid);
ALTER TABLE conversations__messages ADD CONSTRAINT fk_conv_msg_conv FOREIGN KEY (conversationId) REFERENCES conversations(id) ON DELETE CASCADE;
ALTER TABLE conversations__messages ADD CONSTRAINT fk_conv_msg_sender FOREIGN KEY (senderId) REFERENCES users(uid);
ALTER TABLE academy_events ADD CONSTRAINT fk_events_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE academy_events ADD CONSTRAINT fk_events_organizer FOREIGN KEY (organizerId) REFERENCES users(uid);
ALTER TABLE event_registrations ADD CONSTRAINT fk_evt_reg_event FOREIGN KEY (eventId) REFERENCES academy_events(id) ON DELETE CASCADE;
ALTER TABLE event_registrations ADD CONSTRAINT fk_evt_reg_user FOREIGN KEY (userId) REFERENCES users(uid);
ALTER TABLE academic_calendar ADD CONSTRAINT fk_cal_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE announcements ADD CONSTRAINT fk_ann_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE community_posts ADD CONSTRAINT fk_posts_author FOREIGN KEY (authorId) REFERENCES users(uid);
ALTER TABLE community_posts__comments ADD CONSTRAINT fk_comments_post FOREIGN KEY (postId) REFERENCES community_posts(id) ON DELETE CASCADE;
ALTER TABLE community_posts__comments ADD CONSTRAINT fk_comments_author FOREIGN KEY (authorId) REFERENCES users(uid);

-- Kategori 7
ALTER TABLE organization_branches ADD CONSTRAINT fk_branches_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE organization_classes ADD CONSTRAINT fk_classes_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE organization_classes ADD CONSTRAINT fk_classes_branch FOREIGN KEY (branchId) REFERENCES organization_branches(id);
ALTER TABLE organization_classes ADD CONSTRAINT fk_classes_coach FOREIGN KEY (advisorCoachId) REFERENCES users(uid);
ALTER TABLE organization_feedbacks ADD CONSTRAINT fk_feedback_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE organization_feedbacks ADD CONSTRAINT fk_feedback_user FOREIGN KEY (submittedByUserId) REFERENCES users(uid);
ALTER TABLE turnstile_logs ADD CONSTRAINT fk_turnstile_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE turnstile_logs ADD CONSTRAINT fk_turnstile_user FOREIGN KEY (userId) REFERENCES users(uid);

-- Kategori 8
ALTER TABLE publisher_questions ADD CONSTRAINT fk_pub_q_org FOREIGN KEY (publisherOrgId) REFERENCES organizations(id);
ALTER TABLE publisher_questions ADD CONSTRAINT fk_pub_q_author FOREIGN KEY (authorUserId) REFERENCES users(uid);
ALTER TABLE publisher_questions ADD CONSTRAINT fk_pub_q_draft FOREIGN KEY (draftId) REFERENCES publisher_drafts(id);
ALTER TABLE publisher_questions ADD CONSTRAINT fk_pub_q_topic FOREIGN KEY (topicId) REFERENCES curriculum_topics(id);
ALTER TABLE publisher_drafts ADD CONSTRAINT fk_pub_draft_org FOREIGN KEY (publisherOrgId) REFERENCES organizations(id);
ALTER TABLE publisher_drafts ADD CONSTRAINT fk_pub_draft_resource FOREIGN KEY (targetResourceId) REFERENCES resources_catalog(id);

-- Kategori 9
ALTER TABLE store_products ADD CONSTRAINT fk_prod_seller FOREIGN KEY (sellerOrgId) REFERENCES organizations(id);
ALTER TABLE store_products ADD CONSTRAINT fk_prod_resource FOREIGN KEY (resourceId) REFERENCES resources_catalog(id);
ALTER TABLE store_orders ADD CONSTRAINT fk_orders_buyer FOREIGN KEY (buyerUserId) REFERENCES users(uid);
ALTER TABLE store_orders ADD CONSTRAINT fk_orders_beneficiary FOREIGN KEY (beneficiaryStudentId) REFERENCES users(uid);
ALTER TABLE store_orders ADD CONSTRAINT fk_orders_seller FOREIGN KEY (sellerOrgId) REFERENCES organizations(id);
ALTER TABLE order_returns ADD CONSTRAINT fk_returns_order FOREIGN KEY (orderId) REFERENCES store_orders(id);
ALTER TABLE subscriptions ADD CONSTRAINT fk_subs_user FOREIGN KEY (userId) REFERENCES users(uid);
ALTER TABLE subscriptions ADD CONSTRAINT fk_subs_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE wallets ADD CONSTRAINT fk_wallets_user FOREIGN KEY (ownerUserId) REFERENCES users(uid);
ALTER TABLE wallets ADD CONSTRAINT fk_wallets_org FOREIGN KEY (ownerOrgId) REFERENCES organizations(id);
ALTER TABLE wallet_transactions ADD CONSTRAINT fk_wtx_wallet FOREIGN KEY (walletId) REFERENCES wallets(id);
ALTER TABLE payout_accruals ADD CONSTRAINT fk_payout_user FOREIGN KEY (payeeUserId) REFERENCES users(uid);
ALTER TABLE payout_accruals ADD CONSTRAINT fk_payout_org FOREIGN KEY (payeeOrgId) REFERENCES organizations(id);
ALTER TABLE provider_client_ledgers ADD CONSTRAINT fk_ledger_provider FOREIGN KEY (providerId) REFERENCES users(uid);
ALTER TABLE provider_client_ledgers ADD CONSTRAINT fk_ledger_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE provider_client_ledgers ADD CONSTRAINT fk_ledger_link FOREIGN KEY (linkId) REFERENCES student_provider_links(id);
ALTER TABLE provider_client_ledgers ADD CONSTRAINT fk_ledger_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE coupons ADD CONSTRAINT fk_coupons_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE referrals ADD CONSTRAINT fk_ref_referrer FOREIGN KEY (referrerUserId) REFERENCES users(uid);
ALTER TABLE referrals ADD CONSTRAINT fk_ref_referee FOREIGN KEY (refereeUserId) REFERENCES users(uid);
ALTER TABLE abandoned_carts ADD CONSTRAINT fk_abcart_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE abandoned_carts ADD CONSTRAINT fk_abcart_user FOREIGN KEY (userId) REFERENCES users(uid);
ALTER TABLE abandoned_carts ADD CONSTRAINT fk_abcart_coupon FOREIGN KEY (recoveryCouponId) REFERENCES coupons(id);
ALTER TABLE abandoned_carts ADD CONSTRAINT fk_abcart_order FOREIGN KEY (recoveredOrderId) REFERENCES store_orders(id);

-- Kategori 10
ALTER TABLE ai_chats ADD CONSTRAINT fk_aichat_user FOREIGN KEY (userId) REFERENCES users(uid);
ALTER TABLE ai_chats ADD CONSTRAINT fk_aichat_role FOREIGN KEY (userRoleId) REFERENCES rbac_roles(id);
ALTER TABLE ai_chats ADD CONSTRAINT fk_aichat_student FOREIGN KEY (targetStudentId) REFERENCES users(uid);
ALTER TABLE ai_chats__messages ADD CONSTRAINT fk_aimsg_chat FOREIGN KEY (chatId) REFERENCES ai_chats(id) ON DELETE CASCADE;
ALTER TABLE question_vault ADD CONSTRAINT fk_qvault_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE question_vault ADD CONSTRAINT fk_qvault_tutor FOREIGN KEY (assignedTutorId) REFERENCES users(uid);
ALTER TABLE question_vault ADD CONSTRAINT fk_qvault_link FOREIGN KEY (linkId) REFERENCES student_provider_links(id);
ALTER TABLE question_vault ADD CONSTRAINT fk_qvault_exam FOREIGN KEY (examResultId) REFERENCES exam_results(id);
ALTER TABLE question_vault ADD CONSTRAINT fk_qvault_topic FOREIGN KEY (topicId) REFERENCES curriculum_topics(id);
ALTER TABLE ai_knowledge_index ADD CONSTRAINT fk_rag_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE ai_knowledge_index ADD CONSTRAINT fk_rag_student FOREIGN KEY (studentId) REFERENCES users(uid);
ALTER TABLE ai_knowledge_index ADD CONSTRAINT fk_rag_subject FOREIGN KEY (subjectId) REFERENCES curriculum_subjects(id);

-- Kategori 11
ALTER TABLE media_assets ADD CONSTRAINT fk_media_uploader FOREIGN KEY (uploadedBy) REFERENCES users(uid);
ALTER TABLE marketing_assets ADD CONSTRAINT fk_marketing_org FOREIGN KEY (orgId) REFERENCES organizations(id);

-- Kategori 12
ALTER TABLE crm_pipelines ADD CONSTRAINT fk_crm_pipe_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE crm_pipelines ADD CONSTRAINT fk_crm_pipe_creator FOREIGN KEY (createdBy) REFERENCES users(uid);
ALTER TABLE crm_forms ADD CONSTRAINT fk_crm_form_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE crm_forms ADD CONSTRAINT fk_crm_form_pipe FOREIGN KEY (targetPipelineId) REFERENCES crm_pipelines(id);
ALTER TABLE crm_forms ADD CONSTRAINT fk_crm_form_assignee FOREIGN KEY (autoAssignUserId) REFERENCES users(uid);
ALTER TABLE crm_forms ADD CONSTRAINT fk_crm_form_creator FOREIGN KEY (createdBy) REFERENCES users(uid);
ALTER TABLE crm_forms__submissions ADD CONSTRAINT fk_crm_sub_form FOREIGN KEY (formId) REFERENCES crm_forms(id) ON DELETE CASCADE;
ALTER TABLE crm_forms__submissions ADD CONSTRAINT fk_crm_sub_lead FOREIGN KEY (leadId) REFERENCES crm_leads(id);
ALTER TABLE crm_leads ADD CONSTRAINT fk_crm_lead_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE crm_leads ADD CONSTRAINT fk_crm_lead_pipe FOREIGN KEY (pipelineId) REFERENCES crm_pipelines(id);
ALTER TABLE crm_leads ADD CONSTRAINT fk_crm_lead_form FOREIGN KEY (sourceFormId) REFERENCES crm_forms(id);
ALTER TABLE crm_leads ADD CONSTRAINT fk_crm_lead_user FOREIGN KEY (convertedUserId) REFERENCES users(uid);
ALTER TABLE crm_leads ADD CONSTRAINT fk_crm_lead_assignee FOREIGN KEY (assignedToUserId) REFERENCES users(uid);
ALTER TABLE hr_applications ADD CONSTRAINT fk_hr_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE hr_applications ADD CONSTRAINT fk_hr_applicant FOREIGN KEY (applicantUserId) REFERENCES users(uid);
ALTER TABLE hr_applications ADD CONSTRAINT fk_hr_reviewer FOREIGN KEY (reviewedBy) REFERENCES users(uid);

-- Kategori 13
ALTER TABLE analytics_rollups ADD CONSTRAINT fk_rollups_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE risk_alerts ADD CONSTRAINT fk_risk_org FOREIGN KEY (orgId) REFERENCES organizations(id);
ALTER TABLE risk_alerts ADD CONSTRAINT fk_risk_coach FOREIGN KEY (assignedCoachId) REFERENCES users(uid);
ALTER TABLE admin_dev_notes ADD CONSTRAINT fk_devnotes_author FOREIGN KEY (authorId) REFERENCES users(uid);
ALTER TABLE notifications ADD CONSTRAINT fk_notif_user FOREIGN KEY (userId) REFERENCES users(uid);
ALTER TABLE communication_logs ADD CONSTRAINT fk_commlog_user FOREIGN KEY (userId) REFERENCES users(uid);
ALTER TABLE audit_logs ADD CONSTRAINT fk_audit_actor FOREIGN KEY (performedBy) REFERENCES users(uid);
ALTER TABLE error_logs ADD CONSTRAINT fk_error_user FOREIGN KEY (userId) REFERENCES users(uid);