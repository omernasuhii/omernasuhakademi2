// FILE: src/lib/utils/seo-schema.ts

export const SITE_NAME = 'FocusON Akademi';
export const DEFAULT_SITE_ORIGIN = 'https://omernasuhakademi.com';

const rawEnvOrigin =
  typeof import.meta !== 'undefined' &&
  import.meta.env &&
  typeof import.meta.env.VITE_PUBLIC_SITE_URL === 'string'
    ? import.meta.env.VITE_PUBLIC_SITE_URL.trim()
    : '';

export const SITE_ORIGIN = (rawEnvOrigin || DEFAULT_SITE_ORIGIN).replace(
  /\/+$/,
  ''
);

export interface FaqSchemaItem {
  question: string;
  answer: string;
}

const PRIVATE_PANEL_PREFIXES: ReadonlyArray<string> = [
  '/ogrenci',
  '/koc',
  '/veli',
  '/yonetici',
  '/genel-merkez',
  '/kurum',
  '/ozel-ders',
  '/kutuphane',
  '/danisma',
  '/yayinci',
  '/magaza',
  '/demo',
];

function stripQueryAndHash(rawPath: string): string {
  const withoutHash = rawPath.split('#')[0] ?? '/';
  const withoutQuery = withoutHash.split('?')[0] ?? '/';
  if (!withoutQuery || withoutQuery === '/') {
    return '/';
  }
  const normalized = withoutQuery.startsWith('/')
    ? withoutQuery
    : `/${withoutQuery}`;
  return normalized.length > 1 && normalized.endsWith('/')
    ? normalized.slice(0, -1)
    : normalized;
}

/**
 * Sorgu parametresi ve hash parçalarını temizleyerek kesin canonical URL üretir.
 */
export function buildCanonicalUrl(pathname: string): string {
  const cleanPath = stripQueryAndHash(pathname);
  return cleanPath === '/' ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${cleanPath}`;
}

/**
 * Oturum gerektiren korumalı panel yollarını tespit eder.
 * Eşleşen tüm rotalar otomatik olarak `noindex, nofollow` kalkanına alınır.
 */
export function isPrivatePanelPath(pathname: string): boolean {
  const cleanPath = stripQueryAndHash(pathname);
  return PRIVATE_PANEL_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
  );
}

/**
 * FocusON Akademi kurumsal kimlik (Organization) JSON-LD şeması.
 */
export function buildOrganizationJsonLd(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: `${SITE_ORIGIN}/`,
    logo: `${SITE_ORIGIN}/favicon.ico`,
    description:
      'LGS, TYT, AYT ve KPSS için bireysel eğitim koçluğu, ON Asistan, çok kiracılı kurum yönetimi, çalışma kütüphanesi ve yayıncı ekosistemi.',
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Aksaray',
      addressCountry: 'TR',
    },
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      availableLanguage: ['Turkish'],
      url: `${SITE_ORIGIN}/kurumsal-basvuru`,
    },
  };
}

/**
 * WebSite JSON-LD şeması.
 */
export function buildWebSiteJsonLd(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: `${SITE_ORIGIN}/`,
    inLanguage: 'tr-TR',
    description:
      '8 panelli bütünleşik eğitim koçluğu, deneme analizi, ON Asistan, kütüphane masa rezervasyonu ve KVKK uyumlu veli şeffaflık platformu.',
  };
}

/**
 * SoftwareApplication JSON-LD şeması (Ücretsiz 0 TL öğrenci başlangıç katmanıyla).
 */
export function buildSoftwareApplicationJsonLd(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE_NAME,
    applicationCategory: 'EducationalApplication',
    operatingSystem: 'Web',
    url: `${SITE_ORIGIN}/`,
    inLanguage: 'tr-TR',
    description:
      'Öğrenciler için temel akademik araçların ücretsiz olduğu; koçluk, kurum yönetimi, çalışma kütüphanesi, QR/RFID turnike ve ON Asistan yapay zekâ destekli eğitim platformu.',
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'TRY',
      description: 'Öğrenciler için temel akademik araçlar %100 ücretsizdir.',
    },
  };
}

/**
 * Sıkça Sorulan Sorular (FAQPage) JSON-LD şeması.
 */
export function buildFaqPageJsonLd(
  faqs: ReadonlyArray<FaqSchemaItem>
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };
}
