// FILE: src/components/seo/SeoHead.tsx
import { useEffect } from 'react';
import {
  buildCanonicalUrl,
  isPrivatePanelPath,
  SITE_NAME,
} from '@/lib/utils/seo-schema';

export interface SeoHeadOptions {
  title: string;
  description: string;
  pathname: string;
  noIndex?: boolean;
  robotsOverride?: string;
  ogType?: 'website' | 'article';
  jsonLd?: ReadonlyArray<Record<string, unknown>>;
}

const JSON_LD_SELECTOR = 'script[type="application/ld+json"][data-focuson-seo="true"]';

function upsertMeta(
  attr: 'name' | 'property',
  key: string,
  content: string
): void {
  let metaEl = document.head.querySelector<HTMLMetaElement>(
    `meta[${attr}="${key}"]`
  );
  if (!metaEl) {
    metaEl = document.createElement('meta');
    metaEl.setAttribute(attr, key);
    document.head.appendChild(metaEl);
  }
  metaEl.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  let linkEl = document.head.querySelector<HTMLLinkElement>(
    'link[rel="canonical"]'
  );
  if (!linkEl) {
    linkEl = document.createElement('link');
    linkEl.setAttribute('rel', 'canonical');
    document.head.appendChild(linkEl);
  }
  linkEl.setAttribute('href', href);
}

function clearManagedJsonLd(): void {
  const existingNodes = document.head.querySelectorAll(JSON_LD_SELECTOR);
  existingNodes.forEach((node) => node.remove());
}

function replaceManagedJsonLd(
  schemas: ReadonlyArray<Record<string, unknown>> | undefined
): void {
  clearManagedJsonLd();
  if (!schemas || schemas.length === 0) {
    return;
  }

  for (const schema of schemas) {
    const scriptEl = document.createElement('script');
    scriptEl.type = 'application/ld+json';
    scriptEl.setAttribute('data-focuson-seo', 'true');
    scriptEl.textContent = JSON.stringify(schema);
    document.head.appendChild(scriptEl);
  }
}

/**
 * Sıfır harici bağımlılıklı DOM <head> SEO yöneticisi.
 * Korumalı panel yollarında otomatik `noindex, nofollow` uygular.
 */
export function useSeoHead(options: SeoHeadOptions): void {
  const {
    title,
    description,
    pathname,
    noIndex = false,
    robotsOverride,
    ogType = 'website',
    jsonLd,
  } = options;

  const jsonLdSignature = jsonLd ? JSON.stringify(jsonLd) : '';

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }

    const isProtected = noIndex || isPrivatePanelPath(pathname);
    const robotsDirective =
      robotsOverride ?? (isProtected ? 'noindex, nofollow' : 'index, follow');
    const canonicalUrl = buildCanonicalUrl(pathname);

    document.title = title;
    upsertMeta('name', 'description', description);
    upsertMeta('name', 'robots', robotsDirective);
    upsertCanonical(canonicalUrl);

    upsertMeta('property', 'og:type', ogType);
    upsertMeta('property', 'og:title', title);
    upsertMeta('property', 'og:description', description);
    upsertMeta('property', 'og:url', canonicalUrl);
    upsertMeta('property', 'og:site_name', SITE_NAME);
    upsertMeta('property', 'og:locale', 'tr_TR');

    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', title);
    upsertMeta('name', 'twitter:description', description);

    if (isProtected) {
      clearManagedJsonLd();
    } else {
      replaceManagedJsonLd(jsonLd);
    }

    return () => {
      clearManagedJsonLd();
    };
  }, [
    title,
    description,
    pathname,
    noIndex,
    robotsOverride,
    ogType,
    jsonLdSignature,
  ]);
}

export function SeoHead(props: SeoHeadOptions) {
  useSeoHead(props);
  return null;
}

export default SeoHead;
