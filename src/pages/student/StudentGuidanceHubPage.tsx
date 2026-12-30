// FILE: src/pages/student/StudentGuidanceHubPage.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Calculator,
  Compass,
  ExternalLink,
  GraduationCap,
  RefreshCw,
  Youtube,
} from 'lucide-react';
import {
  Button,
  Card,
  DataStateBoundary,
  LockedState,
  Tabs,
  type TabItem,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  getDynamicCurriculumLevels,
  getDynamicCurriculumSubjects,
  listDynamicYoutubeResources,
} from '@/lib/services/dynamic-catalog.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  NormalizedCurriculumLevel,
  NormalizedCurriculumSubject,
} from '@/lib/utils/legacy-curriculum-normalizer';
import type { NormalizedCuratedYoutubeResource } from '@/lib/utils/legacy-youtube-tercih-normalizer';
import { CareerGuideTab } from './guidance/CareerGuideTab';
import { ChannelsResourcesTab } from './guidance/ChannelsResourcesTab';
import { ScoreCalculatorTab } from './guidance/ScoreCalculatorTab';
import { TercihRobotTab, type TercihTransferFilter } from './guidance/TercihRobotTab';
import { TopicsDistributionTab } from './guidance/TopicsDistributionTab';

type GuidanceTabKey =
  | 'tercih'
  | 'calculator'
  | 'channels'
  | 'topics'
  | 'careers'
  | 'platforms';

const OFFICIAL_PLATFORMS = [
  {
    id: 'yok_atlas',
    titleKey: 'studentGuidance.platform.yokAtlasTitle',
    descKey: 'studentGuidance.platform.yokAtlasDesc',
    url: 'https://yokatlas.yok.gov.tr',
  },
  {
    id: 'osym_ais',
    titleKey: 'studentGuidance.platform.osymAisTitle',
    descKey: 'studentGuidance.platform.osymAisDesc',
    url: 'https://ais.osym.gov.tr',
  },
  {
    id: 'ogm_materyal',
    titleKey: 'studentGuidance.platform.ogmTitle',
    descKey: 'studentGuidance.platform.ogmDesc',
    url: 'https://ogmmateryal.eba.gov.tr',
  },
  {
    id: 'mebi',
    titleKey: 'studentGuidance.platform.mebiTitle',
    descKey: 'studentGuidance.platform.mebiDesc',
    url: 'https://mebi.eba.gov.tr',
  },
  {
    id: 'eba',
    titleKey: 'studentGuidance.platform.ebaTitle',
    descKey: 'studentGuidance.platform.ebaDesc',
    url: 'https://www.eba.gov.tr',
  },
  {
    id: 'meb_mufredat',
    titleKey: 'studentGuidance.platform.mufredatTitle',
    descKey: 'studentGuidance.platform.mufredatDesc',
    url: 'https://mufredat.meb.gov.tr',
  },
  {
    id: 'kyk_yurt',
    titleKey: 'studentGuidance.platform.kykTitle',
    descKey: 'studentGuidance.platform.kykDesc',
    url: 'https://kygm.gsb.gov.tr',
  },
] as const;

export const StudentGuidanceHubPage: React.FC<PageComponentProps> = ({
  onNavigate,
}) => {
  const { t } = useI18nStore();
  const { firebaseUser } = useAuthStore();
  const { activeOrgId } = useContextStore();

  const [activeTab, setActiveTab] = useState<GuidanceTabKey>('tercih');
  const [tercihBadgeCount, setTercihBadgeCount] = useState<number>(0);
  const [tercihTransfer, setTercihTransfer] = useState<TercihTransferFilter | null>(null);

  const [youtubeItems, setYoutubeItems] = useState<NormalizedCuratedYoutubeResource[]>([]);
  const [levels, setLevels] = useState<NormalizedCurriculumLevel[]>([]);
  const [subjects, setSubjects] = useState<NormalizedCurriculumSubject[]>([]);
  const [selectedLevelId, setSelectedLevelId] = useState<string>('');

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown | null>(null);

  const loadSharedCatalog = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [yt, lvls] = await Promise.all([
        listDynamicYoutubeResources({ limit: 80 }),
        getDynamicCurriculumLevels(),
      ]);
      setYoutubeItems(yt);
      setLevels(lvls);
      const initialLevel = lvls[0]?.id ?? '';
      if (initialLevel) {
        setSelectedLevelId((prev) => prev || initialLevel);
        const subs = await getDynamicCurriculumSubjects(initialLevel);
        setSubjects(subs);
      }
    } catch (err) {
      setLoadError(err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!firebaseUser?.uid) return;
    void loadSharedCatalog();
  }, [firebaseUser?.uid, loadSharedCatalog]);

  const handleLevelChange = async (nextLevelId: string) => {
    setSelectedLevelId(nextLevelId);
    try {
      const subs = await getDynamicCurriculumSubjects(nextLevelId);
      setSubjects(subs);
    } catch {
      setSubjects([]);
    }
  };

  const handleTransferToTercih = useCallback((filter: TercihTransferFilter) => {
    setTercihTransfer({ ...filter });
    setActiveTab('tercih');
  }, []);

  if (!firebaseUser?.uid) {
    return (
      <LockedState
        decision={{ allowed: false, reason: 'unauthenticated' }}
        onAction={() => onNavigate('/')}
      />
    );
  }

  const tabItems: TabItem<GuidanceTabKey>[] = [
    {
      key: 'tercih',
      label: t('studentGuidance.tab.tercih'),
      icon: <GraduationCap className="h-4 w-4" />,
      badgeCount: tercihBadgeCount > 0 ? tercihBadgeCount : undefined,
    },
    {
      key: 'calculator',
      label: t('studentGuidance.tab.calculator'),
      icon: <Calculator className="h-4 w-4" />,
    },
    {
      key: 'channels',
      label: t('studentGuidance.tab.channels'),
      icon: <Youtube className="h-4 w-4" />,
      badgeCount: youtubeItems.length > 0 ? youtubeItems.length : undefined,
    },
    {
      key: 'topics',
      label: t('studentGuidance.tab.topics'),
      icon: <BookOpen className="h-4 w-4" />,
    },
    {
      key: 'careers',
      label: t('studentGuidance.tab.careers'),
      icon: <Briefcase className="h-4 w-4" />,
    },
    {
      key: 'platforms',
      label: t('studentGuidance.tab.platforms'),
      icon: <Compass className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div className="space-y-1">
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {t('studentGuidance.title')}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] max-w-3xl">
            {t('studentGuidance.subtitle')}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<RefreshCw className="h-4 w-4" />}
          loading={isLoading}
          onClick={() => void loadSharedCatalog()}
        >
          {t('common.refresh')}
        </Button>
      </header>

      <div className="print:hidden">
        <Tabs<GuidanceTabKey>
          items={tabItems}
          activeKey={activeTab}
          onChange={setActiveTab}
          ariaLabel={t('studentGuidance.tabsAria')}
        />
      </div>

      <DataStateBoundary
        loading={isLoading && activeTab !== 'tercih'}
        error={loadError}
        onRetry={() => void loadSharedCatalog()}
        isEmpty={false}
      >
        {activeTab === 'tercih' && (
          <TercihRobotTab
            studentUid={firebaseUser.uid}
            orgId={activeOrgId ?? null}
            initialFilter={tercihTransfer}
            onResultCountChange={setTercihBadgeCount}
          />
        )}

        {activeTab === 'calculator' && (
          <ScoreCalculatorTab
            studentUid={firebaseUser.uid}
            onTransferToTercih={handleTransferToTercih}
          />
        )}

        {activeTab === 'channels' && <ChannelsResourcesTab items={youtubeItems} />}

        {activeTab === 'topics' && (
          <TopicsDistributionTab
            levels={levels}
            subjects={subjects}
            selectedLevelId={selectedLevelId}
            onLevelChange={(lvlId) => void handleLevelChange(lvlId)}
          />
        )}

        {activeTab === 'careers' && (
          <CareerGuideTab
            onExploreDepartments={handleTransferToTercih}
            onGoToPersonality={() => onNavigate('/ogrenci/kisilik-analizleri')}
          />
        )}

        {activeTab === 'platforms' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {OFFICIAL_PLATFORMS.map((plat) => (
              <Card key={plat.id} padding="md">
                <h3 className="text-[length:var(--text-base)] font-bold text-[var(--text-primary)]">
                  {t(plat.titleKey)}
                </h3>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-1.5 leading-relaxed">
                  {t(plat.descKey)}
                </p>
                <div className="mt-4">
                  <a
                    href={plat.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] hover:underline"
                  >
                    {t('studentGuidance.openOfficialPlatform')}
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </div>
              </Card>
            ))}
          </div>
        )}
      </DataStateBoundary>
    </div>
  );
};

export default StudentGuidanceHubPage;
