// FILE: src/pages/student/StudentGuidanceHubPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Calculator,
  Compass,
  ExternalLink,
  GraduationCap,
  RefreshCw,
  Search,
  Youtube,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  EmptyState,
  Input,
  LockedState,
  Select,
  Tabs,
  type TabItem,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  getDynamicCurriculumLevels,
  getDynamicCurriculumSubjects,
  listDynamicYoutubeResources,
  searchDynamicGuidanceDepartments,
} from '@/lib/services/dynamic-catalog.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  NormalizedCurriculumLevel,
  NormalizedCurriculumSubject,
} from '@/lib/utils/legacy-curriculum-normalizer';
import type {
  GuidanceScoreType,
  NormalizedCuratedYoutubeResource,
  NormalizedGuidanceDepartment,
} from '@/lib/utils/legacy-youtube-tercih-normalizer';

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
  const { t, formatNumber } = useI18nStore();
  const { firebaseUser } = useAuthStore();

  const [activeTab, setActiveTab] = useState<GuidanceTabKey>('tercih');
  const [scoreType, setScoreType] = useState<GuidanceScoreType | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [departments, setDepartments] = useState<NormalizedGuidanceDepartment[]>([]);
  const [youtubeItems, setYoutubeItems] = useState<NormalizedCuratedYoutubeResource[]>([]);
  const [levels, setLevels] = useState<NormalizedCurriculumLevel[]>([]);
  const [subjects, setSubjects] = useState<NormalizedCurriculumSubject[]>([]);
  const [selectedLevelId, setSelectedLevelId] = useState<string>('');
  const [obpScore, setObpScore] = useState<string>('85');
  const [netBySubject, setNetBySubject] = useState<Record<string, string>>({});

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown | null>(null);

  const loadInitialCatalog = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [depts, yt, lvls] = await Promise.all([
        searchDynamicGuidanceDepartments({
          scoreType: scoreType === 'ALL' ? null : scoreType,
          queryText: searchQuery || null,
          limit: 60,
        }),
        listDynamicYoutubeResources({ limit: 60 }),
        getDynamicCurriculumLevels(),
      ]);
      setDepartments(depts);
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
  }, [scoreType, searchQuery]);

  useEffect(() => {
    if (!firebaseUser?.uid) return;
    void loadInitialCatalog();
  }, [firebaseUser?.uid, loadInitialCatalog]);

  const handleLevelChange = async (nextLevelId: string) => {
    setSelectedLevelId(nextLevelId);
    try {
      const subs = await getDynamicCurriculumSubjects(nextLevelId);
      setSubjects(subs);
    } catch {
      setSubjects([]);
    }
  };

  const calculatedEstimate = useMemo(() => {
    let totalNet = 0;
    for (const sub of subjects) {
      const val = Number(netBySubject[sub.id] ?? '0');
      if (Number.isFinite(val) && val > 0) {
        totalNet += Math.min(val, sub.questionCount || 120);
      }
    }
    const obp = Math.min(100, Math.max(50, Number(obpScore) || 80));
    const baseScore = 100 + totalNet * 3.3;
    const placementScore = baseScore + obp * 0.6;
    return {
      totalNet: Math.round(totalNet * 100) / 100,
      rawScore: Math.round(baseScore * 100) / 100,
      placementScore: Math.round(placementScore * 100) / 100,
    };
  }, [subjects, netBySubject, obpScore]);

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
      badgeCount: departments.length,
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
      badgeCount: youtubeItems.length,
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
      <header className="flex flex-wrap items-start justify-between gap-4">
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
          onClick={() => void loadInitialCatalog()}
        >
          {t('common.refresh')}
        </Button>
      </header>

      <Tabs<GuidanceTabKey>
        items={tabItems}
        activeKey={activeTab}
        onChange={setActiveTab}
        ariaLabel={t('studentGuidance.tabsAria')}
      />

      <DataStateBoundary
        loading={isLoading}
        error={loadError}
        onRetry={() => void loadInitialCatalog()}
        isEmpty={false}
      >
        {activeTab === 'tercih' && (
          <section className="space-y-4">
            <Card padding="md">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t('studentGuidance.searchPlaceholder')}
                    leftAddon={<Search className="h-4 w-4" />}
                  />
                </div>
                <Select
                  value={scoreType}
                  onChange={(e) =>
                    setScoreType(e.target.value as GuidanceScoreType | 'ALL')
                  }
                  options={[
                    { value: 'ALL', label: t('studentGuidance.scoreAll') },
                    { value: 'SAY', label: 'SAY' },
                    { value: 'EA', label: 'EA' },
                    { value: 'SOZ', label: 'SÖZ' },
                    { value: 'DIL', label: 'DİL' },
                    { value: 'TYT', label: 'TYT' },
                  ]}
                />
              </div>
            </Card>

            {departments.length === 0 ? (
              <EmptyState
                title={t('studentGuidance.emptyTercihTitle')}
                description={t('studentGuidance.emptyTercihDesc')}
                actionLabel={t('common.refresh')}
                onAction={() => void loadInitialCatalog()}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {departments.map((dept) => (
                  <Card key={dept.id} padding="md">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[length:var(--text-sm)] font-bold text-[var(--text-primary)]">
                          {dept.universityName}
                        </p>
                        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
                          {dept.departmentName}
                        </p>
                      </div>
                      <Badge tone="accent" size="sm">
                        {dept.scoreType}
                      </Badge>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                      <span>{dept.city}</span>
                      {dept.minRank !== null && (
                        <span>
                          • {t('studentGuidance.rankLabel')}:{' '}
                          <strong className="text-[var(--text-primary)]">
                            {formatNumber(dept.minRank)}
                          </strong>
                        </span>
                      )}
                      {dept.minScore !== null && (
                        <span>
                          • {t('studentGuidance.scoreLabel')}:{' '}
                          <strong className="text-[var(--text-primary)]">
                            {formatNumber(dept.minScore)}
                          </strong>
                        </span>
                      )}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'calculator' && (
          <Card padding="lg">
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select
                  label={t('studentGuidance.levelLabel')}
                  value={selectedLevelId}
                  onChange={(e) => void handleLevelChange(e.target.value)}
                  options={levels.map((lvl) => ({
                    value: lvl.id,
                    label: lvl.title,
                  }))}
                />
                <Input
                  label={t('studentGuidance.obpLabel')}
                  type="number"
                  min={50}
                  max={100}
                  value={obpScore}
                  onChange={(e) => setObpScore(e.target.value)}
                />
              </div>

              {subjects.length === 0 ? (
                <EmptyState
                  title={t('studentGuidance.emptyCurriculumTitle')}
                  description={t('studentGuidance.emptyCurriculumDesc')}
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {subjects.map((sub) => (
                    <Input
                      key={sub.id}
                      label={`${sub.title} (${sub.questionCount || '—'})`}
                      type="number"
                      min={0}
                      max={sub.questionCount || 120}
                      step="0.25"
                      value={netBySubject[sub.id] ?? ''}
                      onChange={(e) =>
                        setNetBySubject((prev) => ({
                          ...prev,
                          [sub.id]: e.target.value,
                        }))
                      }
                    />
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[var(--border-subtle)]">
                <Card variant="glass" padding="sm">
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('studentGuidance.totalNetLabel')}
                  </p>
                  <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] mt-1">
                    {formatNumber(calculatedEstimate.totalNet)}
                  </p>
                </Card>
                <Card variant="glass" padding="sm">
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('studentGuidance.rawScoreLabel')}
                  </p>
                  <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] mt-1">
                    {formatNumber(calculatedEstimate.rawScore)}
                  </p>
                </Card>
                <Card variant="glass" padding="sm">
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('studentGuidance.placementScoreLabel')}
                  </p>
                  <p className="text-[length:var(--text-xl)] font-bold text-[var(--accent-primary)] mt-1">
                    {formatNumber(calculatedEstimate.placementScore)}
                  </p>
                </Card>
              </div>
            </div>
          </Card>
        )}

        {activeTab === 'channels' && (
          <section>
            {youtubeItems.length === 0 ? (
              <EmptyState
                title={t('studentGuidance.emptyChannelsTitle')}
                description={t('studentGuidance.emptyChannelsDesc')}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {youtubeItems.map((yt) => (
                  <Card key={yt.id} padding="md">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[length:var(--text-sm)] font-bold text-[var(--text-primary)]">
                          {yt.title}
                        </p>
                        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                          {yt.channelName}
                        </p>
                      </div>
                      <Badge tone="neutral" size="sm">
                        {yt.subjectTitle ?? yt.resourceType}
                      </Badge>
                    </div>
                    <div className="mt-3 flex justify-end">
                      <a
                        href={yt.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] hover:underline"
                      >
                        {t('studentGuidance.openResourceLink')}
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'topics' && (
          <Card padding="md">
            <div className="space-y-4">
              <Select
                label={t('studentGuidance.levelLabel')}
                value={selectedLevelId}
                onChange={(e) => void handleLevelChange(e.target.value)}
                options={levels.map((lvl) => ({
                  value: lvl.id,
                  label: lvl.title,
                }))}
              />
              {subjects.length === 0 ? (
                <EmptyState
                  title={t('studentGuidance.emptyCurriculumTitle')}
                  description={t('studentGuidance.emptyCurriculumDesc')}
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {subjects.map((sub) => (
                    <Card key={sub.id} variant="glass" padding="sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                          {sub.title}
                        </span>
                        <Badge tone="accent" size="sm">
                          {sub.questionCount} {t('studentGuidance.questionUnit')}
                        </Badge>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          </Card>
        )}

        {activeTab === 'careers' && (
          <EmptyState
            title={t('studentGuidance.careersReadyTitle')}
            description={t('studentGuidance.careersReadyDesc')}
            actionLabel={t('studentGuidance.goToPersonalityCta')}
            onAction={() => onNavigate('/ogrenci/kisilik-analizleri')}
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
                    <ExternalLink className="h-3.5 w-3.5" />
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
