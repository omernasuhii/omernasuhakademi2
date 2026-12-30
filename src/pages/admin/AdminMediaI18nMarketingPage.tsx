// FILE: src/pages/admin/AdminMediaI18nMarketingPage.tsx
import { useCallback, useEffect, useState } from 'react';
import { Clapperboard, FileText, HardDrive, Image, Languages } from 'lucide-react';
import { Card, Tabs } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  mediaI18nMarketingService,
  type MediaI18nMarketingMetrics,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { AdminCmsModerationTab } from './media/AdminCmsModerationTab';
import { I18nEditorTab } from './media/I18nEditorTab';
import { MarketingStudioTab } from './media/MarketingStudioTab';
import { MediaLibraryTab } from './media/MediaLibraryTab';

type MediaStudioTabKey = 'media' | 'cms' | 'i18n' | 'marketing';

export default function AdminMediaI18nMarketingPage({ page }: PageComponentProps) {
  const { t, locale } = useI18nStore();
  const [activeTab, setActiveTab] = useState<MediaStudioTabKey>('media');
  const [metrics, setMetrics] = useState<MediaI18nMarketingMetrics>({
    totalMediaCount: 0,
    totalStorageUsedMb: 0,
    missingTranslationKeysCount: 0,
    savedCampaignAssetsCount: 0,
  });

  const loadMetrics = useCallback(async () => {
    try {
      const m = await mediaI18nMarketingService.getOverviewMetrics(locale);
      setMetrics(m);
    } catch {
      // Non-fatal; tabs show explicit boundary errors
    }
  }, [locale]);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  return (
    <div className="w-full space-y-6">
      <header className="space-y-1">
        <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
          {page.title}
        </h1>
        {page.ragSummary && (
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {page.ragSummary}
          </p>
        )}
      </header>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('adminMedia.kpiStorageUsed')}
              </span>
              <div className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
                {metrics.totalStorageUsedMb} MB
              </div>
              <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('adminMedia.kpiMediaFilesCount', {
                  count: metrics.totalMediaCount,
                })}
              </div>
            </div>
            <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <HardDrive className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('adminMedia.kpiMissingTranslations')}
              </span>
              <div className="text-[length:var(--text-2xl)] font-bold text-[var(--status-warning)]">
                {metrics.missingTranslationKeysCount}
              </div>
            </div>
            <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center shrink-0">
              <Languages className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('adminMedia.kpiSavedCampaigns')}
              </span>
              <div className="text-[length:var(--text-2xl)] font-bold text-[var(--status-info)]">
                {metrics.savedCampaignAssetsCount}
              </div>
            </div>
            <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-info-soft)] text-[var(--status-info)] flex items-center justify-center shrink-0">
              <Clapperboard className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>
      </div>

      <Tabs<MediaStudioTabKey>
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'media',
            label: t('adminMedia.tabMedia'),
            icon: <Image className="h-4 w-4" aria-hidden="true" />,
            badgeCount: metrics.totalMediaCount,
          },
          {
            key: 'cms',
            label: 'Blog & CMS',
            icon: <FileText className="h-4 w-4" aria-hidden="true" />,
          },
          {
            key: 'i18n',
            label: t('adminMedia.tabI18n'),
            icon: <Languages className="h-4 w-4" aria-hidden="true" />,
            badgeCount: metrics.missingTranslationKeysCount,
          },
          {
            key: 'marketing',
            label: t('adminMedia.tabMarketing'),
            icon: <Clapperboard className="h-4 w-4" aria-hidden="true" />,
            badgeCount: metrics.savedCampaignAssetsCount,
          },
        ]}
      />

      <Card>
        {activeTab === 'media' && <MediaLibraryTab onDataChanged={loadMetrics} />}
        {activeTab === 'cms' && (
          <AdminCmsModerationTab onDataChanged={loadMetrics} />
        )}
        {activeTab === 'i18n' && <I18nEditorTab onDataChanged={loadMetrics} />}
        {activeTab === 'marketing' && (
          <MarketingStudioTab onDataChanged={loadMetrics} />
        )}
      </Card>
    </div>
  );
}
