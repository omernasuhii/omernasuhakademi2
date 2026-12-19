// FILE: src/pages/public/LandingPage.tsx
import { useMemo } from 'react';
import { PublicSiteLayout } from '@/components/public/PublicSiteLayout';
import { SeoHead } from '@/components/seo/SeoHead';
import { PUBLIC_FAQ_ITEMS } from '@/lib/config/public-showcase';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  buildFaqPageJsonLd,
  buildOrganizationJsonLd,
  buildSoftwareApplicationJsonLd,
  buildWebSiteJsonLd,
} from '@/lib/utils/seo-schema';
import { LandingCorePillarsSection } from './landing/LandingCorePillarsSection';
import { LandingEcosystemRolesSection } from './landing/LandingEcosystemRolesSection';
import { LandingFaqCtaSection } from './landing/LandingFaqCtaSection';
import { LandingHeroSection } from './landing/LandingHeroSection';
import { LandingModelsPricingSection } from './landing/LandingModelsPricingSection';

export interface LandingPageProps {
  onNavigate: (path: string) => void;
}

export function LandingPage({ onNavigate }: LandingPageProps) {
  const { t } = useI18nStore();

  const jsonLdBlocks = useMemo(
    () => [
      buildOrganizationJsonLd(),
      buildWebSiteJsonLd(),
      buildSoftwareApplicationJsonLd(),
      buildFaqPageJsonLd(PUBLIC_FAQ_ITEMS),
    ],
    []
  );

  return (
    <PublicSiteLayout currentPath="/" onNavigate={onNavigate}>
      <SeoHead
        title={t('publicLanding.seoTitle')}
        description={t('publicLanding.seoDescription')}
        pathname="/"
        ogType="website"
        jsonLd={jsonLdBlocks}
      />

      <LandingHeroSection onNavigate={onNavigate} />
      <LandingEcosystemRolesSection onNavigate={onNavigate} />
      <LandingCorePillarsSection />
      <LandingModelsPricingSection onNavigate={onNavigate} />
      <LandingFaqCtaSection onNavigate={onNavigate} />
    </PublicSiteLayout>
  );
}

export default LandingPage;
