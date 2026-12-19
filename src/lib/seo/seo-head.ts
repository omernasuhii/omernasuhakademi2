// FILE: src/lib/seo/seo-head.ts
import { useEffect } from 'react';

export interface RouteSeoMetadata {
  title: string;
  description: string;
  robots: 'index, follow' | 'noindex, follow' | 'noindex, nofollow';
  ogType?: 'website' | 'article';
  jsonLd?: Record<string, unknown>;
}

export interface LandingFaqItem {
  id: string;
  question: string;
  answer: string;
}

export const LANDING_FAQ_ITEMS: ReadonlyArray<LandingFaqItem> = [
  {
    id: 'kvkk-parent',
    question: 'Veli takibi ve 18 yaş altı öğrenci verileri KVKK kapsamında nasıl korunur?',
    answer:
      'Her veli-öğrenci bağlantısı açık onay ve 6698 sayılı KVKK aydınlatma kaydı olmadan aktif edilmez. Psikometrik envanterler ve yapay zekâ sohbetleri rol bazlı ön filtreleme ile izole edilir; iletişim loglarında telefon ve e-posta verileri maskelenir.',
  },
  {
    id: 'prepaid-coaching',
    question: 'Bağımsız koçlukta 28 günlük ön ödemeli sistem nasıl çalışır?',
    answer:
      'Bağımsız koçlar öğrencileriyle 28 günlük dönemler üzerinden çalışır. Dönem bitimine 3 gün kala çok kanallı hatırlatma gider; ek süre (grace period) sonunda yenileme yapılmazsa veriler silinmez, yalnızca koçluk modülleri salt-okunur kilitlenir.',
  },
  {
    id: 'multi-tenant-b2b',
    question: 'Dershane, kolej ve çalışma kütüphanelerinin verileri birbirinden izole midir?',
    answer:
      'Evet. Çok kiracılı (multi-tenant) mimaride her kurum kendi şube, sınıf, kadro, turnike ve masa verilerini katı organizasyon sınırı (orgId) içinde yönetir. Kurum içi eğitimciler için anti-poaching koruması varsayılan olarak aktiftir.',
  },
  {
    id: 'turnstile-library',
    question: 'Kütüphane masa rezervasyonu ve turnike QR/RFID geçişi birlikte çalışır mı?',
    answer:
      'Öğrenciler şehirlerindeki çalışma kütüphanelerinden çakışmasız masa rezervasyonu oluşturur ve dijital geçiş kodunu alır. Danışma terminali QR veya USB RFID/NFC kart okutulduğunda yoklamayı işler ve KVKK onaylı veliye anlık bildirim gönderir.',
  },
  {
    id: 'ai-assistant',
    question: 'ON Asistan öğrenci ve koçlar için nasıl güvenli yanıt üretir?',
    answer:
      'ON Asistan tüm çağrıları sunucu proxy katmanında, rol ve kurum ön filtreli RAG havuzuyla yürütür. Öğrenciler fotoğraflı soru çözümü ve soru kasasından yararlanırken, koçlar insan onaylı (Human-in-the-Loop) haftalık plan ve rapor taslakları oluşturur.',
  },
];

function buildLandingJsonLd(canonicalUrl: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'EducationalOrganization',
        name: 'Ömer Nasuh Akademi',
        url: canonicalUrl,
        description:
          'LGS, TYT, AYT ve KPSS için bireysel eğitim koçluğu, çok kiracılı kurum yönetimi, çalışma kütüphanesi ve yayıncı ekosistemi.',
      },
      {
        '@type': 'SoftwareApplication',
        name: 'Ömer Nasuh Akademi',
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Web',
        url: canonicalUrl,
        inLanguage: 'tr-TR',
        description:
          '12 rol paneli, 28 günlük ön ödemeli koçluk cüzdanı, KVKK korumalı veli şeffaflığı, yapay zekâ soru kasası ve turnike/kütüphane yönetimi.',
      },
      {
        '@type': 'FAQPage',
        mainEntity: LANDING_FAQ_ITEMS.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      },
    ],
  };
}

function normalizeSeoPath(pathname: string): string {
  const clean = pathname.split('?')[0]?.split('#')[0] ?? '/';
  if (clean.length > 1 && clean.endsWith('/')) {
    return clean.slice(0, -1);
  }
  return clean || '/';
}

export function resolveRouteSeo(
  pathname: string,
  origin: string
): RouteSeoMetadata {
  const cleanPath = normalizeSeoPath(pathname);
  const canonicalUrl = `${origin}${cleanPath === '/' ? '/' : cleanPath}`;

  if (cleanPath === '/') {
    return {
      title: 'Ömer Nasuh Akademi — Koçluk, Kurum ve Sınav Ekosistemi',
      description:
        'LGS, TYT, AYT ve KPSS için bireysel eğitim koçluğu, yapay zekâ asistanı, çalışma kütüphanesi, turnike ve kurum yönetimini tek çatı altında toplayın.',
      robots: 'index, follow',
      ogType: 'website',
      jsonLd: buildLandingJsonLd(canonicalUrl),
    };
  }

  if (cleanPath === '/kurumsal-basvuru') {
    return {
      title: 'Kurumsal Başvuru — Ömer Nasuh Akademi',
      description:
        'Dershane, kolej, çalışma kütüphanesi, kırtasiye veya yayınevinizi Ömer Nasuh Akademi çok kiracılı eğitim ekosistemine dahil edin.',
      robots: 'index, follow',
      ogType: 'website',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: 'Kurumsal B2B Başvuru — Ömer Nasuh Akademi',
        url: canonicalUrl,
      },
    };
  }

  if (cleanPath === '/kariyer') {
    return {
      title: 'Kariyer ve Eğitimci Başvurusu — Ömer Nasuh Akademi',
      description:
        'Eğitim koçu, branş özel ders öğretmeni, soru yazarı veya operasyon uzmanı olarak Ömer Nasuh Akademi eğitimci ağına katılın.',
      robots: 'index, follow',
      ogType: 'website',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: 'Kariyer ve Eğitimci Başvurusu — Ömer Nasuh Akademi',
        url: canonicalUrl,
      },
    };
  }

  if (cleanPath === '/kvkk') {
    return {
      title: 'KVKK Aydınlatma Metni — Ömer Nasuh Akademi',
      description:
        '6698 sayılı Kişisel Verilerin Korunması Kanunu kapsamında veri işleme amaçları, veli açık rıza mekanizması, saklama süreleri ve başvuru hakları.',
      robots: 'index, follow',
      ogType: 'article',
    };
  }

  if (cleanPath === '/gizlilik-politikasi') {
    return {
      title: 'Gizlilik ve Veri Güvenliği Politikası — Ömer Nasuh Akademi',
      description:
        'Ömer Nasuh Akademi çok kiracılı veri izolasyonu, şifreleme, iletişim maskeleme ve güvenli ödeme altyapısı ilkeleri.',
      robots: 'index, follow',
      ogType: 'article',
    };
  }

  if (cleanPath === '/kullanim-kosullari') {
    return {
      title: 'Kullanım Koşulları — Ömer Nasuh Akademi',
      description:
        'Öğrenci, veli, koç, eğitmen ve kurumsal hesaplar için platform kullanım şartları, ön ödemeli hizmet çerçevesi ve fikri mülkiyet hakları.',
      robots: 'index, follow',
      ogType: 'article',
    };
  }

  if (cleanPath === '/cerez-politikasi') {
    return {
      title: 'Çerez Politikası — Ömer Nasuh Akademi',
      description:
        'Oturum güvenliği, tema ve dil tercihleri için kullanılan zorunlu çerezler ve yerel depolama ilkeleri.',
      robots: 'index, follow',
      ogType: 'article',
    };
  }

  if (cleanPath === '/giris' || cleanPath === '/kayit') {
    return {
      title:
        cleanPath === '/kayit'
          ? 'Hesap Oluştur — Ömer Nasuh Akademi'
          : 'Giriş Yap — Ömer Nasuh Akademi',
      description:
        'Ömer Nasuh Akademi eğitim ve koçluk platformuna güvenle giriş yapın veya ücretsiz öğrenci/veli/eğitmen hesabınızı oluşturun.',
      robots: 'noindex, follow',
      ogType: 'website',
    };
  }

  // Oturum arkası tüm özel paneller arama motoru indekslemesine kapalıdır
  return {
    title: 'Ömer Nasuh Akademi — Yönetim ve Eğitim Paneli',
    description:
      'Ömer Nasuh Akademi kullanıcı paneli. Kişiselleştirilmiş sınav hazırlığı, koçluk, kurum ve operasyon yönetimi.',
    robots: 'noindex, nofollow',
    ogType: 'website',
  };
}

function upsertMetaTag(
  attr: 'name' | 'property',
  key: string,
  content: string
): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonicalLink(href: string): void {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

const ROUTE_JSONLD_ID = 'ona-route-jsonld';

function upsertRouteJsonLd(jsonLd: Record<string, unknown> | undefined): void {
  const existing = document.getElementById(ROUTE_JSONLD_ID);
  if (!jsonLd) {
    existing?.remove();
    return;
  }

  const scriptEl =
    existing instanceof HTMLScriptElement
      ? existing
      : document.createElement('script');
  scriptEl.id = ROUTE_JSONLD_ID;
  scriptEl.type = 'application/ld+json';
  scriptEl.textContent = JSON.stringify(jsonLd);
  if (!existing) {
    document.head.appendChild(scriptEl);
  }
}

export function useRouteSeo(pathname: string): void {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const origin = window.location.origin;
    const cleanPath = normalizeSeoPath(pathname);
    const canonicalUrl = `${origin}${cleanPath === '/' ? '/' : cleanPath}`;
    const seo = resolveRouteSeo(cleanPath, origin);

    document.title = seo.title;
    upsertMetaTag('name', 'description', seo.description);
    upsertMetaTag('name', 'robots', seo.robots);
    upsertMetaTag('property', 'og:type', seo.ogType ?? 'website');
    upsertMetaTag('property', 'og:title', seo.title);
    upsertMetaTag('property', 'og:description', seo.description);
    upsertMetaTag('property', 'og:url', canonicalUrl);
    upsertMetaTag('name', 'twitter:title', seo.title);
    upsertMetaTag('name', 'twitter:description', seo.description);
    upsertCanonicalLink(canonicalUrl);
    upsertRouteJsonLd(seo.jsonLd);
  }, [pathname]);
}
