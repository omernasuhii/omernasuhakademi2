// FILE: src/lib/config/page-registry.ts
import type { ComponentType } from 'react';
import type { BlueprintPageEntry } from './blueprint/types';

export interface PageComponentProps {
  page: BlueprintPageEntry;
  params: Record<string, string>;
  onNavigate: (routePath: string) => void;
}

export type PageComponent = ComponentType<PageComponentProps>;

export type PageComponentLoader = () => Promise<{
  default: PageComponent;
}>;

/**
 * Faz 1 ve sonrasında gerçek ekranlar yazıldıkça yalnızca bu kayıt defterine
 * `routePath -> () => import(...)` şeklinde eklenecektir.
 * Faz 0.7'de tüm 126 rota standart olarak `PageShellPlaceholder` üzerinden çalışır.
 */
export const PAGE_COMPONENT_REGISTRY: Partial<
  Record<string, PageComponentLoader>
> = {
  '/yonetici/ozet': () => import('@/pages/admin/AdminOverviewPage'),
  '/yonetici/site-plani-notlar': () =>
    import('@/pages/admin/AdminBlueprintNotesPage'),
  '/yonetici/rbac-yetkiler': () =>
    import('@/pages/admin/AdminRbacMatrixPage'),
  '/yonetici/sistem-ayarlari': () =>
    import('@/pages/admin/AdminSystemSettingsPage'),
  '/yonetici/mufredat-katalog': () =>
    import('@/pages/admin/AdminCurriculumCatalogPage'),
  '/yonetici/dinamik-test-motoru': () =>
    import('@/pages/admin/AdminAssessmentEnginePage'),
  '/yonetici/kullanicilar': () => import('@/pages/admin/AdminUsersPage'),
  '/yonetici/gelen-kutusu': () => import('@/pages/admin/AdminInboxCommsPage'),
  '/genel-merkez/ozet': () => import('@/pages/admin/AdminOverviewPage'),
  '/genel-merkez/kurumlar': () => import('@/pages/hq/HqOrganizationsPage'),
  '/genel-merkez/finans-merkezi': () =>
    import('@/pages/hq/HqFinanceCenterPage'),
  '/genel-merkez/abonelik-ai-maliyet': () =>
    import('@/pages/admin/AdminAiRagPage'),
  '/genel-merkez/risk-buyume': () => import('@/pages/admin/AdminCrmPage'),
  '/yonetici/medya-i18n-pazarlama': () =>
    import('@/pages/admin/AdminMediaI18nMarketingPage'),
  '/yonetici/denetim-hata-loglari': () =>
    import('@/pages/admin/AdminAuditErrorLogsPage'),
  '/yonetici/yapay-zeka': () => import('@/pages/admin/AdminAiPromptsPage'),
  '/yonetici/ai-rag-yonetimi': () => import('@/pages/admin/AdminAiRagPage'),
  '/demo/baslat': () => import('@/pages/demo/DemoStartPage'),
  '/demo/paket-gecis': () => import('@/pages/demo/DemoUpgradePage'),
  '/ogrenci/profilim': () => import('@/pages/student/StudentProfilePage'),
  '/ogrenci/ayarlar': () => import('@/pages/student/StudentSettingsPage'),
  '/ogrenci/abonelikler': () =>
    import('@/pages/student/StudentEntitlementsPage'),
  '/koc/profil-ayarlari': () =>
    import('@/pages/coach/CoachProfileSettingsPage'),
  '/ogrenci/kesif': () => import('@/pages/student/StudentDiscoveryPage'),
  '/koc/talepler': () => import('@/pages/coach/CoachRequestsPage'),
  '/koc/cuzdan-kazanc': () =>
    import('@/pages/coach/CoachWalletFinancePage'),
  '/koc/ogrenciler/:studentId/cuzdan': () =>
    import('@/pages/coach/student/CoachStudentWalletPage'),
  '/ogrenci/ozet': () => import('@/pages/student/StudentOverviewPage'),
  '/koc/ozet': () => import('@/pages/coach/CoachOverviewPage'),
  '/koc/ogrencilerim': () => import('@/pages/coach/CoachStudentsListPage'),
  '/koc/ogrenciler/:studentId/ozet': () =>
    import('@/pages/coach/student/CoachStudentOverviewPage'),
  '/koc/ogrenciler/:studentId/profil': () =>
    import('@/pages/coach/student/CoachStudentProfilePage'),
  '/ogrenci/kocluk': () => import('@/pages/student/StudentCoachingHubPage'),
  '/koc/ogrenciler/:studentId/haftalik-program': () =>
    import('@/pages/coach/student/CoachStudentWeeklyProgramPage'),
  '/koc/ogrenciler/:studentId/kitap-takibi': () =>
    import('@/pages/coach/student/CoachStudentBooksPage'),
  '/koc/ogrenciler/:studentId/hedefler': () =>
    import('@/pages/coach/student/CoachStudentGoalsPage'),
  '/ogrenci/denemeler': () => import('@/pages/student/StudentExamsPage'),
  '/koc/ogrenciler/:studentId/sinav-sonuclari': () =>
    import('@/pages/coach/student/CoachStudentExamResultsPage'),
  '/koc/ogrenciler/:studentId/sinav-analizleri': () =>
    import('@/pages/coach/student/CoachStudentExamAnalysesPage'),
  '/koc/ogrenciler/:studentId/derin-analiz': () =>
    import('@/pages/coach/student/CoachStudentDeepAnalysisPage'),
  '/ogrenci/zaman-yonetimi': () =>
    import('@/pages/student/StudentTimeManagementPage'),
  '/ogrenci/kisilik-analizleri': () =>
    import('@/pages/student/StudentPersonalityAssessmentsPage'),
  '/ogrenci/rehberlik': () =>
    import('@/pages/student/StudentGuidanceHubPage'),
  '/koc/ogrenciler/:studentId/kisilik-analizi': () =>
    import('@/pages/coach/student/CoachStudentPersonalityPage'),
  '/ogrenci/randevular': () =>
    import('@/pages/student/StudentAppointmentsPage'),
  '/koc/randevular': () => import('@/pages/coach/CoachAppointmentsPage'),
  '/koc/ogrenciler/:studentId/randevular': () =>
    import('@/pages/coach/student/CoachStudentAppointmentsPage'),
  '/ogrenci/etkinlikler': () => import('@/pages/student/StudentEventsPage'),
  '/koc/etkinlikler': () => import('@/pages/coach/CoachEventsPage'),
  '/koc/genel-degerlendirme': () =>
    import('@/pages/coach/CoachOverallAssessmentPage'),
  '/koc/raporlar': () => import('@/pages/coach/CoachPeriodicReportsPage'),
  '/ogrenci/topluluk': () => import('@/pages/student/StudentCommunityPage'),
  '/ogrenci/yapay-zeka-asistan': () =>
    import('@/pages/student/StudentAiAssistantPage'),
  '/koc/on-asistan': () => import('@/pages/coach/CoachOnAsistanPage'),
  '/koc/ogrenciler/:studentId/ai-sohbetleri': () =>
    import('@/pages/coach/student/CoachStudentAiChatsPage'),
  '/veli/genel-bakis': () => import('@/pages/parent/ParentOverviewPage'),
  '/veli/randevular': () => import('@/pages/parent/ParentAppointmentsPage'),
  '/veli/calisma-programlari': () =>
    import('@/pages/parent/ParentStudyProgramsPage'),
  '/veli/hedefler-ilerleme': () =>
    import('@/pages/parent/ParentGoalsProgressPage'),
  '/veli/deneme-sonuclari': () => import('@/pages/parent/ParentExamsPage'),
  '/veli/kisilik-analizi': () => import('@/pages/parent/ParentPersonalityPage'),
  '/veli/ogrenci-raporlari': () => import('@/pages/parent/ParentReportsPage'),
  '/veli/devam-turnike': () =>
    import('@/pages/parent/ParentTurnstileAttendancePage'),
  '/veli/akademik-takvim': () =>
    import('@/pages/parent/ParentAcademicCalendarPage'),
  '/veli/abonelikler': () =>
    import('@/pages/parent/ParentSubscriptionsLinksPage'),
  '/veli/cuzdan-odemeler': () =>
    import('@/pages/parent/ParentOrdersPaymentsPage'),
  '/veli/veli-asistani': () => import('@/pages/parent/ParentAssistantPage'),
  '/veli/profil-ayarlar': () => import('@/pages/parent/ParentProfileKvkkPage'),
  // Faz 5.1 — Kurum (Dershane / Kolej) Paneli (13 Sayfa)
  '/kurum/ozet': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionOverviewPage,
    })),
  '/kurum/kampus-karnesi': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionCampusReportPage,
    })),
  '/kurum/subeler-siniflar': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionBranchesClassesPage,
    })),
  '/kurum/ogrenci-havuzu': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionStudentPoolPage,
    })),
  '/kurum/etkinlik-yonetimi': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionEventsPage,
    })),
  '/kurum/koc-eslesmeleri': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionCoachAssignmentsPage,
    })),
  '/kurum/rehberlik-seans-takibi': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionGuidanceSessionsPage,
    })),
  '/kurum/risk-havuzu': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionRiskPoolPage,
    })),
  '/kurum/toplu-deneme-karneleri': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionBulkMockExamsPage,
    })),
  '/kurum/ai-basari-tahminleri': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionAiPredictionsPage,
    })),
  '/kurum/lisans-koltuklar': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionLicenseSeatsPage,
    })),
  '/kurum/memnuniyet': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionSatisfactionPage,
    })),
  '/kurum/profil-ayarlari': () =>
    import('@/pages/institution/InstitutionPages').then((m) => ({
      default: m.InstitutionProfileSettingsPage,
    })),
  // Faz 5.2 — Online Eğitimler (/ogrenci/online-egitimler) & Özel Ders Hocası Paneli (9 Sayfa)
  '/ogrenci/online-egitimler': () =>
    import('@/pages/student/StudentOnlineCoursesPage'),
  '/ogretmen/ozet': () =>
    import('@/pages/tutor/TutorPages').then((m) => ({
      default: m.TutorOverviewPage,
    })),
  '/ogretmen/ders-takvimi': () =>
    import('@/pages/tutor/TutorPages').then((m) => ({
      default: m.TutorSchedulePage,
    })),
  '/ogretmen/ogrenciler': () =>
    import('@/pages/tutor/TutorPages').then((m) => ({
      default: m.TutorStudentsPage,
    })),
  '/ogretmen/soru-havuzu': () =>
    import('@/pages/tutor/TutorPages').then((m) => ({
      default: m.TutorQuestionVaultPage,
    })),
  '/ogretmen/odev-takibi': () =>
    import('@/pages/tutor/TutorPages').then((m) => ({
      default: m.TutorHomeworkPage,
    })),
  '/ogretmen/deneme-sonuclari': () =>
    import('@/pages/tutor/TutorPages').then((m) => ({
      default: m.TutorExamsPage,
    })),
  '/ogretmen/veli-iletisimi': () =>
    import('@/pages/tutor/TutorPages').then((m) => ({
      default: m.TutorParentChatPage,
    })),
  '/ogretmen/kazanc-takibi': () =>
    import('@/pages/tutor/TutorPages').then((m) => ({
      default: m.TutorEarningsPage,
    })),
  '/ogretmen/profil-ayarlari': () =>
    import('@/pages/tutor/TutorPages').then((m) => ({
      default: m.TutorProfileSettingsPage,
    })),
  // Faz 5.3 — Kütüphane Paneli (11 Sayfa) & Öğrenci Masa Rezervasyonu
  '/ogrenci/masa-rezervasyonu': () =>
    import('@/pages/student/StudentLibraryBookingPage'),
  '/kutuphane/katalog-envanter': () =>
    import('@/pages/library/LibraryPages').then((m) => ({
      default: m.LibraryCatalogInventoryPage,
    })),
  '/kutuphane/salon-koltuk-durumu': () =>
    import('@/pages/library/LibraryPages').then((m) => ({
      default: m.LibrarySeatsStatusPage,
    })),
  '/kutuphane/rezervasyonlar': () =>
    import('@/pages/library/LibraryPages').then((m) => ({
      default: m.LibraryReservationsPage,
    })),
  '/kutuphane/odunc-kitaplar': () =>
    import('@/pages/library/LibraryPages').then((m) => ({
      default: m.LibraryBorrowsPage,
    })),
  '/kutuphane/uyeler': () =>
    import('@/pages/library/LibraryPages').then((m) => ({
      default: m.LibraryMembersPage,
    })),
  '/kutuphane/dijital-arsiv': () =>
    import('@/pages/library/LibraryPages').then((m) => ({
      default: m.LibraryDigitalArchivePage,
    })),
  '/kutuphane/gecmis-sinav-arsivi': () =>
    import('@/pages/library/LibraryPages').then((m) => ({
      default: m.LibraryPastExamsArchivePage,
    })),
  '/kutuphane/istatistikler': () =>
    import('@/pages/library/LibraryPages').then((m) => ({
      default: m.LibraryStatsPage,
    })),
  '/kutuphane/geciken-kitaplar': () =>
    import('@/pages/library/LibraryPages').then((m) => ({
      default: m.LibraryOverdueBooksPage,
    })),
  '/kutuphane/barkod-yonetimi': () =>
    import('@/pages/library/LibraryPages').then((m) => ({
      default: m.LibraryBarcodeManagementPage,
    })),
  '/kutuphane/profil-ayarlari': () =>
    import('@/pages/library/LibraryPages').then((m) => ({
      default: m.LibraryProfileSettingsPage,
    })),
  // Faz 5.4 — Turnike / Danışma Paneli (5 Sayfa)
  '/danisma/canli-gecis': () =>
    import('@/pages/turnstile/TurnstilePages').then((m) => ({
      default: m.TurnstileLiveTerminalPage,
    })),
  '/danisma/yoklama-gecikme': () =>
    import('@/pages/turnstile/TurnstilePages').then((m) => ({
      default: m.TurnstileAttendancePage,
    })),
  '/danisma/rezervasyon-kontrol': () =>
    import('@/pages/turnstile/TurnstilePages').then((m) => ({
      default: m.TurnstileReservationsControlPage,
    })),
  '/danisma/etkinlik-bilet': () =>
    import('@/pages/turnstile/TurnstilePages').then((m) => ({
      default: m.TurnstileEventsTicketPage,
    })),
  '/danisma/ziyaretci-defteri': () =>
    import('@/pages/turnstile/TurnstilePages').then((m) => ({
      default: m.TurnstileVisitorBookPage,
    })),
  // Faz 5.5 — Yayıncı Paneli (6 Sayfa), Kırtasiye/Mağaza Paneli (11 Sayfa) & Öğrenci Mağazası
  '/ogrenci/magaza': () => import('@/pages/student/StudentStorePage'),
  '/yayinci/ozet': () =>
    import('@/pages/publisher/PublisherPages').then((m) => ({
      default: m.PublisherOverviewPage,
    })),
  '/yayinci/soru-studyosu': () =>
    import('@/pages/publisher/PublisherPages').then((m) => ({
      default: m.PublisherQuestionStudioPage,
    })),
  '/yayinci/taslaklar': () =>
    import('@/pages/publisher/PublisherPages').then((m) => ({
      default: m.PublisherDraftsPage,
    })),
  '/yayinci/redaksiyon-onay': () =>
    import('@/pages/publisher/PublisherPages').then((m) => ({
      default: m.PublisherEditorialPoolPage,
    })),
  '/yayinci/hakedis-telif': () =>
    import('@/pages/publisher/PublisherPages').then((m) => ({
      default: m.PublisherRoyaltiesPage,
    })),
  '/yayinci/profil-ayarlari': () =>
    import('@/pages/publisher/PublisherPages').then((m) => ({
      default: m.PublisherProfileSettingsPage,
    })),
  '/magaza/urunler-envanter': () =>
    import('@/pages/store/StorePages').then((m) => ({
      default: m.StoreInventoryPage,
    })),
  '/magaza/katalog-ekle': () =>
    import('@/pages/store/StorePages').then((m) => ({
      default: m.StoreCatalogProposalPage,
    })),
  '/magaza/satis-analitigi': () =>
    import('@/pages/store/StorePages').then((m) => ({
      default: m.StoreAnalyticsPage,
    })),
  '/magaza/siparisler': () =>
    import('@/pages/store/StorePages').then((m) => ({
      default: m.StoreOrdersPage,
    })),
  '/magaza/kargo-takibi': () =>
    import('@/pages/store/StorePages').then((m) => ({
      default: m.StoreShippingPage,
    })),
  '/magaza/iade-degisim': () =>
    import('@/pages/store/StorePages').then((m) => ({
      default: m.StoreReturnsPage,
    })),
  '/magaza/kuponlar': () =>
    import('@/pages/store/StorePages').then((m) => ({
      default: m.StoreCouponsPage,
    })),
  '/magaza/kampanyalar': () =>
    import('@/pages/store/StorePages').then((m) => ({
      default: m.StoreCampaignsPage,
    })),
  '/magaza/hakedis-odemeler': () =>
    import('@/pages/store/StorePages').then((m) => ({
      default: m.StorePayoutsPage,
    })),
  '/magaza/kritik-stok': () =>
    import('@/pages/store/StorePages').then((m) => ({
      default: m.StoreCriticalStockPage,
    })),
  '/magaza/profil-ayarlari': () =>
    import('@/pages/store/StorePages').then((m) => ({
      default: m.StoreProfileSettingsPage,
    })),
  // Faz 5.6 — Yönetici Ticaret, Ödeme Ağ Geçidi & Finans Konsolu
  '/yonetici/ticaret-finans': () =>
    import('@/pages/admin/AdminCommerceFinancePage'),
  // Faz 6.1 — Yönetici CRM & İK Kariyer Başvuru Konsolları
  '/yonetici/crm': () => import('@/pages/admin/AdminCrmPage'),
  '/yonetici/ik-basvurular': () =>
    import('@/pages/admin/AdminHrApplicationsPage'),
  // Kaynak Takibi (Kitaplar & YouTube Kanalları/Oynatma Listeleri)
  '/yonetici/kaynak-takibi': () =>
    import('@/pages/admin/AdminResourcesTrackingPage'),
};

function normalizeRouteKey(routePath: string): string {
  const withoutQuery = routePath.split('?')[0]?.split('#')[0] ?? '/';
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || '/';
}

export function hasImplementedPage(routePath: string): boolean {
  const key = normalizeRouteKey(routePath);
  return typeof PAGE_COMPONENT_REGISTRY[key] === 'function';
}

export function resolvePageLoader(
  routePath: string
): PageComponentLoader | null {
  const key = normalizeRouteKey(routePath);
  return PAGE_COMPONENT_REGISTRY[key] ?? null;
}
