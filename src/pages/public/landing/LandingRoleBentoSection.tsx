// FILE: src/pages/public/landing/LandingRoleBentoSection.tsx
import { useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Building2,
  Check,
  GraduationCap,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import coachingEditorialImg from '@/assets/images/landing_bento_coaching_1797026808010.jpg';
import libraryEditorialImg from '@/assets/images/landing_bento_library_1797026807752.jpg';

type AudienceKey = 'student_parent' | 'coach_tutor' | 'institution_library' | 'publisher_store';

interface AudienceSpec {
  key: AudienceKey;
  tabLabelKey: string;
  eyebrow: string;
  headline: string;
  description: string;
  ctaLabel: string;
  ctaPath: string;
  secondaryLabel: string;
  secondaryPath: string;
  highlights: ReadonlyArray<string>;
  panelRows: ReadonlyArray<{
    panel: string;
    scope: string;
    detail: string;
  }>;
}

const AUDIENCE_SPECS: ReadonlyArray<AudienceSpec> = [
  {
    key: 'student_parent',
    tabLabelKey: 'publicLanding.tabStudentParent',
    eyebrow: 'ÖĞRENCİ VE VELİ DENEYİMİ',
    headline: 'Sınav hazırlığında ölçülebilir disiplin, veli için tam şeffaflık.',
    description:
      'Öğrenci; haftalık çalışma planını, deneme net analizlerini, kitap ilerlemesini, masa rezervasyonlarını ve fotoğraflı soru kasasını tek panelde yürütür. Veli ise 6698 KVKK açık rıza kilidiyle yalnızca onaylı verileri gerçek zamanlı takip eder.',
    ctaLabel: 'Öğrenci veya Veli Hesabı Oluştur',
    ctaPath: '/kayit',
    secondaryLabel: 'KVKK Aydınlatma Metnini İncele',
    secondaryPath: '/kvkk',
    highlights: [
      'LGS, TYT, AYT ve KPSS için konu bazlı deneme analizi ve eksik haritası',
      'ON Asistan ile fotoğraflı soru çözümü ve kişisel yanlış soru kasası',
      'Şehirdeki anlaşmalı çalışma kütüphanelerinden çakışmasız masa rezervasyonu',
      'Veliye anlık turnike giriş-çıkış, devamsızlık ve gelişim özeti akışı',
    ],
    panelRows: [
      {
        panel: 'Öğrenci Paneli',
        scope: 'Plan · Deneme · ON Asistan · Kütüphane · Mağaza',
        detail: 'B2C + Kurumsal',
      },
      {
        panel: 'Veli Paneli',
        scope: 'KVKK Onaylı Gelişim · Turnike Yoklama · PDF Raporlar',
        detail: 'Salt-Okunur İzolasyon',
      },
      {
        panel: 'Online Eğitimler & Mağaza',
        scope: 'Dijital Kurslar · Master Kitap Kataloğu · PayTR / iyzico',
        detail: 'Zero-Trust Ödeme',
      },
    ],
  },
  {
    key: 'coach_tutor',
    tabLabelKey: 'publicLanding.tabCoachTutor',
    eyebrow: 'BAĞIMSIZ KOÇLAR VE ÖZEL DERS HOCALARI',
    headline: '28 günlük ön ödemeli sistem ve tek takvimle profesyonel portföy yönetimi.',
    description:
      'Bağımsız koçlar ve branş öğretmenleri; dağınık tablolar ve manuel tahsilat takibi yerine çakışmasız randevu takvimi, kişisel cari defter ve insan onaylı ON Asistan Copilot ile her öğrenciye yüksek kaliteli rehberlik sunar.',
    ctaLabel: 'Eğitmen Olarak Kayıt Ol',
    ctaPath: '/kayit',
    secondaryLabel: 'Kariyer ve Eğitimci Başvurusu',
    secondaryPath: '/kariyer',
    highlights: [
      '28 günlük ön ödemeli koçluk cüzdanı ve otomatik yenileme hatırlatmaları',
      'Tek İnsan = Tek Takvim kuralıyla çakışmasız birebir seans planlama',
      'Koç ON Asistan Copilot ile insan onaylı haftalık çalışma planı taslakları',
      'Maskeli ön sohbet, kişisel cari defter ve tek tıkla PDF öğrenci karnesi',
    ],
    panelRows: [
      {
        panel: 'Eğitim Koçu Paneli',
        scope: 'Öğrenci Portföyü · 28 Günlük Cüzdan · Copilot · Raporlar',
        detail: 'Bağımsız & Kurumsal',
      },
      {
        panel: 'Özel Ders Hocası Paneli',
        scope: 'Sınırsız Portföy · Branş Dersleri · Video Kurs · Cari Defter',
        detail: 'Anti-Poaching Uyumlu',
      },
      {
        panel: 'Çok Kanallı Otomasyon',
        scope: 'WhatsApp · E-posta · Web Push Seans ve Süre Hatırlatma',
        detail: 'Opt-In Korumalı',
      },
    ],
  },
  {
    key: 'institution_library',
    tabLabelKey: 'publicLanding.tabInstitutionLibrary',
    eyebrow: 'DERSHANE, KOLEJ VE ÇALIŞMA KÜTÜPHANELERİ',
    headline: 'Çok kiracılı kurum yönetimi, canlı turnike ve akıllı masa operasyonları.',
    description:
      'Her kurum kendi şube, sınıf, kadro, öğrenci kotası, toplu deneme girişi ve fiziksel giriş-çıkış terminalini katı kiracı izolasyonu içinde yönetir. Anti-poaching kalkanı kurumsal eğitimci ve öğrenci portföyünüzü korur.',
    ctaLabel: 'Kurumsal Demo Başvurusu Yap',
    ctaPath: '/kurumsal-basvuru',
    secondaryLabel: 'Gizlilik ve Veri İzolasyonu',
    secondaryPath: '/gizlilik-politikasi',
    highlights: [
      'Şube, sınıf ve öğrenci kayıtlarında otomatik kota ve tek aktif kurum koruması',
      'Kurumsal kadro için anti-poaching ve kurumsal koç atama iş akışı',
      'Kütüphane salon/masa haritası, toplu masa üretici ve bakım kilidi',
      'USB RFID/NFC kart ve tarayıcı kamera QR destekli canlı danışma terminali',
    ],
    panelRows: [
      {
        panel: 'Kurum (Dershane / Kolej)',
        scope: 'Şube · Kadro · Toplu Deneme · Sponsorlu AI Kota Havuzu',
        detail: 'Katı orgId İzolasyonu',
      },
      {
        panel: 'Çalışma Kütüphanesi',
        scope: 'Salon & Kabinler · Çakışmasız Rezervasyon · Anlık Doluluk',
        detail: 'RES Kodlu Giriş',
      },
      {
        panel: 'Turnike / Danışma Terminali',
        scope: 'QR & RFID/NFC Geçiş · Etkinlik Bileti · Veli Bildirimi',
        detail: 'Canlı Kiosk',
      },
    ],
  },
  {
    key: 'publisher_store',
    tabLabelKey: 'publicLanding.tabPublisherStore',
    eyebrow: 'YAYINEVLERİ VE KIRTASİYE MAĞAZALARI',
    headline: 'Master kaynak kataloğu, anonim benimsenme analitiği ve güvenli ticaret.',
    description:
      'Yayınevleri kitaplarını tüm Türkiye genelindeki öğrenci ve koçların kullandığı Master Kataloga önerir; kırtasiye ve mağazalar ise yerel stoklarını, kargo/teslimat süreçlerini ve hak edişlerini tek merkezden yönetir.',
    ctaLabel: 'Yayınevi veya Mağaza Başvurusu',
    ctaPath: '/kurumsal-basvuru',
    secondaryLabel: 'Kullanım Koşullarını İncele',
    secondaryPath: '/kullanim-kosullari',
    highlights: [
      'Merkezi onay havuzuna bağlı ISBN/konu etiketli Master Kitap Kataloğu',
      'Kişisel veri içermeyen anonimleştirilmiş kitap benimsenme ve tamamlama verileri',
      'Çok şubeli kırtasiye stok yönetimi, sipariş hazırlama ve teslimat takibi',
      'PayTR ve iyzico webhook doğrulamalı sunucu tarafı komisyon ve hak ediş defteri',
    ],
    panelRows: [
      {
        panel: 'Yayıncı Paneli',
        scope: 'Master Katalog Önerileri · Anonim Benimsenme Analitiği',
        detail: 'PII Maskeli Rapor',
      },
      {
        panel: 'Kırtasiye / Mağaza Paneli',
        scope: 'Stok & Fiyat · Sipariş Kuyruğu · Komisyon & Hak Ediş',
        detail: 'Atomic Stok İşlemi',
      },
      {
        panel: 'Genel Merkez Ticaret',
        scope: 'Ödeme Ağ Geçidi · İade & Mutabakat · Denetim İzi',
        detail: 'HMAC Doğrulamalı',
      },
    ],
  },
];

export interface LandingRoleBentoSectionProps {
  onNavigate: (path: string) => void;
}

export function LandingRoleBentoSection({
  onNavigate,
}: LandingRoleBentoSectionProps) {
  const { t } = useI18nStore();
  const [activeAudience, setActiveAudience] =
    useState<AudienceKey>('student_parent');
  const [coachingImgError, setCoachingImgError] = useState(false);
  const [libraryImgError, setLibraryImgError] = useState(false);

  const selected =
    AUDIENCE_SPECS.find((item) => item.key === activeAudience) ??
    AUDIENCE_SPECS[0];

  return (
    <>
      {/* BÖLÜM 1: EKOSİSTEM VE ROL DEĞİŞTİRİCİ */}
      <section
        id="ekosistem"
        aria-labelledby="ekosistem-baslik"
        className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"
      >
        <div className="max-w-2xl">
          <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.14em] text-[var(--accent-primary)]">
            {t('publicLanding.ecosystemEyebrow')}
          </p>
          <h2
            id="ekosistem-baslik"
            className="mt-3 text-[clamp(1.65rem,3vw,2.35rem)] font-bold tracking-tight text-[var(--text-primary)] [text-wrap:balance]"
          >
            {t('publicLanding.ecosystemTitle')}
          </h2>
          <p className="mt-3 text-[length:var(--text-base)] leading-relaxed text-[var(--text-secondary)]">
            {t('publicLanding.ecosystemSubtitle')}
          </p>
        </div>

        {/* Çizgili Sekme Çubuğu (Hap / Pill Yok) */}
        <div
          role="tablist"
          aria-label={t('publicLanding.ecosystemTablistLabel')}
          className="mt-8 flex flex-wrap gap-x-6 gap-y-2 border-b border-[var(--border-subtle)]"
        >
          {AUDIENCE_SPECS.map((spec) => {
            const isSelected = spec.key === activeAudience;
            return (
              <button
                key={spec.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`audience-panel-${spec.key}`}
                id={`audience-tab-${spec.key}`}
                onClick={() => setActiveAudience(spec.key)}
                className={`-mb-px border-b-2 pb-3.5 pt-1 text-[length:var(--text-sm)] font-semibold transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t(spec.tabLabelKey)}
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id={`audience-panel-${selected.key}`}
          aria-labelledby={`audience-tab-${selected.key}`}
          className="mt-8 grid grid-cols-1 gap-8 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8 lg:grid-cols-12 lg:p-10"
        >
          <div className="lg:col-span-7 flex flex-col justify-between gap-6">
            <div>
              <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.12em] text-[var(--accent-primary)]">
                {selected.eyebrow}
              </p>
              <h3 className="mt-2.5 text-[clamp(1.3rem,2.3vw,1.75rem)] font-bold tracking-tight text-[var(--text-primary)] [text-wrap:balance]">
                {selected.headline}
              </h3>
              <p className="mt-3 text-[length:var(--text-sm)] sm:text-[length:var(--text-base)] leading-relaxed text-[var(--text-secondary)]">
                {selected.description}
              </p>

              <ul className="mt-6 grid grid-cols-1 gap-3">
                {selected.highlights.map((bullet) => (
                  <li
                    key={bullet}
                    className="flex items-start gap-2.5 text-[length:var(--text-sm)] text-[var(--text-primary)]"
                  >
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Button
                type="button"
                variant="primary"
                onClick={() => onNavigate(selected.ctaPath)}
              >
                {selected.ctaLabel}
              </Button>
              <button
                type="button"
                onClick={() => onNavigate(selected.secondaryPath)}
                className="inline-flex items-center gap-1.5 text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--accent-primary)] cursor-pointer"
              >
                <span>{selected.secondaryLabel}</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-center rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-5 sm:p-6">
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
              {t('publicLanding.activePanelsHeading')}
            </p>
            <div className="mt-4 divide-y divide-[var(--border-subtle)]">
              {selected.panelRows.map((row) => (
                <div key={row.panel} className="py-4 first:pt-1 last:pb-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                      {row.panel}
                    </h4>
                    <span className="shrink-0 text-[length:var(--text-xs)] font-medium text-[var(--accent-primary)]">
                      {row.detail}
                    </span>
                  </div>
                  <p className="mt-1 text-[length:var(--text-xs)] leading-relaxed text-[var(--text-muted)]">
                    {row.scope}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* BÖLÜM 2: ASİMETRİK BENTO MİMARİ YETENEKLER */}
      <section
        id="moduller"
        aria-labelledby="moduller-baslik"
        className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/45"
      >
        <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="max-w-2xl">
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.14em] text-[var(--accent-primary)]">
              {t('publicLanding.modulesEyebrow')}
            </p>
            <h2
              id="moduller-baslik"
              className="mt-3 text-[clamp(1.65rem,3vw,2.35rem)] font-bold tracking-tight text-[var(--text-primary)] [text-wrap:balance]"
            >
              {t('publicLanding.modulesTitle')}
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Kart 01 (7 sütun) — Görselli Koçluk & ON Asistan */}
            <article className="lg:col-span-7 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col">
              <div className="relative h-60 sm:h-72 w-full overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                {coachingImgError ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
                    <GraduationCap
                      className="h-10 w-10 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)]">
                      {t('publicLanding.bento1Title')}
                    </p>
                  </div>
                ) : (
                  <img
                    src={coachingEditorialImg}
                    alt={t('publicLanding.bento1ImageAlt')}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => setCoachingImgError(true)}
                    className="h-full w-full object-cover object-center"
                  />
                )}
              </div>
              <div className="flex flex-1 flex-col justify-between gap-4 p-6 sm:p-7">
                <div>
                  <p className="text-[length:var(--text-xs)] font-semibold tracking-wider text-[var(--text-muted)] tabular-nums">
                    01. · {t('publicLanding.bento1Meta')}
                  </p>
                  <h3 className="mt-2 text-[length:var(--text-xl)] font-bold tracking-tight text-[var(--text-primary)]">
                    {t('publicLanding.bento1Title')}
                  </h3>
                  <p className="mt-2 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]">
                    {t('publicLanding.bento1Desc')}
                  </p>
                </div>
              </div>
            </article>

            {/* Kart 02 (5 sütun) — Tipografik KVKK & Çok Kanallı İletişim */}
            <article className="lg:col-span-5 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[length:var(--text-xs)] font-semibold tracking-wider text-[var(--text-muted)] tabular-nums">
                    02. · {t('publicLanding.bento2Meta')}
                  </p>
                  <ShieldCheck
                    className="h-5 w-5 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                </div>
                <h3 className="mt-3 text-[length:var(--text-xl)] font-bold tracking-tight text-[var(--text-primary)]">
                  {t('publicLanding.bento2Title')}
                </h3>
                <p className="mt-2.5 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]">
                  {t('publicLanding.bento2Desc')}
                </p>
              </div>

              <dl className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                <div className="flex items-center justify-between py-3 text-[length:var(--text-xs)]">
                  <dt className="text-[var(--text-muted)]">Açık Rıza & KVKK</dt>
                  <dd className="font-semibold text-[var(--text-primary)]">
                    Zorunlu Veli Kilidi
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3 text-[length:var(--text-xs)]">
                  <dt className="text-[var(--text-muted)]">İletişim Kanalları</dt>
                  <dd className="font-semibold text-[var(--text-primary)]">
                    WhatsApp · E-posta · Push
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3 text-[length:var(--text-xs)]">
                  <dt className="text-[var(--text-muted)]">Sessiz Saat Koruması</dt>
                  <dd className="font-semibold text-[var(--text-primary)] tabular-nums">
                    22:00 – 08:00
                  </dd>
                </div>
              </dl>
            </article>

            {/* Kart 03 (5 sütun) — Tipografik B2B İzolasyon & Ticaret */}
            <article className="lg:col-span-5 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[length:var(--text-xs)] font-semibold tracking-wider text-[var(--text-muted)] tabular-nums">
                    03. · {t('publicLanding.bento3Meta')}
                  </p>
                  <Building2
                    className="h-5 w-5 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                </div>
                <h3 className="mt-3 text-[length:var(--text-xl)] font-bold tracking-tight text-[var(--text-primary)]">
                  {t('publicLanding.bento3Title')}
                </h3>
                <p className="mt-2.5 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]">
                  {t('publicLanding.bento3Desc')}
                </p>
              </div>

              <dl className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                <div className="flex items-center justify-between py-3 text-[length:var(--text-xs)]">
                  <dt className="text-[var(--text-muted)]">Veri İzolasyonu</dt>
                  <dd className="font-semibold text-[var(--text-primary)]">
                    Kurum Bazlı (orgId)
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3 text-[length:var(--text-xs)]">
                  <dt className="text-[var(--text-muted)]">Ödeme Altyapısı</dt>
                  <dd className="font-semibold text-[var(--text-primary)]">
                    PayTR & iyzico Webhook
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3 text-[length:var(--text-xs)]">
                  <dt className="text-[var(--text-muted)]">Kadro Koruması</dt>
                  <dd className="font-semibold text-[var(--text-primary)]">
                    Anti-Poaching Aktif
                  </dd>
                </div>
              </dl>
            </article>

            {/* Kart 04 (7 sütun) — Görselli Kütüphane & Turnike */}
            <article className="lg:col-span-7 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col">
              <div className="relative h-60 sm:h-72 w-full overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                {libraryImgError ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
                    <BookOpen
                      className="h-10 w-10 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)]">
                      {t('publicLanding.bento4Title')}
                    </p>
                  </div>
                ) : (
                  <img
                    src={libraryEditorialImg}
                    alt={t('publicLanding.bento4ImageAlt')}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => setLibraryImgError(true)}
                    className="h-full w-full object-cover object-center"
                  />
                )}
              </div>
              <div className="flex flex-1 flex-col justify-between gap-4 p-6 sm:p-7">
                <div>
                  <p className="text-[length:var(--text-xs)] font-semibold tracking-wider text-[var(--text-muted)] tabular-nums">
                    04. · {t('publicLanding.bento4Meta')}
                  </p>
                  <h3 className="mt-2 text-[length:var(--text-xl)] font-bold tracking-tight text-[var(--text-primary)]">
                    {t('publicLanding.bento4Title')}
                  </h3>
                  <p className="mt-2 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]">
                    {t('publicLanding.bento4Desc')}
                  </p>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>
    </>
  );
}
