// FILE: src/pages/student/StudentDiscoveryPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Compass, ShieldCheck } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  EmptyState,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  discoveryService,
  type DiscoverableProviderItem,
  type StudentDiscoveryContext,
} from '@/lib/services/discovery.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  PROVIDER_ROLES,
  type DeliveryMode,
} from '@/lib/types/constants';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import {
  DiscoveryFilterBar,
  type DiscoveryTabKey,
} from './discovery/DiscoveryFilterBar';
import { OrganizationDiscoveryGrid } from './discovery/OrganizationDiscoveryGrid';
import { ProviderCard } from './discovery/ProviderCard';
import { ProviderDetailDrawer } from './discovery/ProviderDetailDrawer';

export default function StudentDiscoveryPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const activeUid = firebaseUser?.uid ?? profile?.uid ?? 'demo-student-01';

  const [ctx, setCtx] = useState<StudentDiscoveryContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [activeTab, setActiveTab] = useState<DiscoveryTabKey>('coaches');
  const [city, setCity] = useState('Aksaray');
  const [district, setDistrict] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode | 'all'>('all');
  const [levelId, setLevelId] = useState<string>('all');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [searchText, setSearchText] = useState('');

  const [providers, setProviders] = useState<DiscoverableProviderItem[]>([]);
  const [providerCursor, setProviderCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [providerHasMore, setProviderHasMore] = useState(false);

  const [orgs, setOrgs] = useState<OrganizationDoc[]>([]);
  const [orgCursor, setOrgCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [orgHasMore, setOrgHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [selectedProvider, setSelectedProvider] =
    useState<DiscoverableProviderItem | null>(null);

  const loadContextAndInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const loadedCtx = await discoveryService.getStudentDiscoveryContext(activeUid);
      setCtx(loadedCtx);
      const initialCity = loadedCtx.student?.city?.trim() || 'Aksaray';
      setCity(initialCity);

      const [provRes, orgRes] = await Promise.all([
        discoveryService.listDiscoverableProvidersPaginated(
          { city: initialCity, limit: 12 },
          loadedCtx
        ),
        discoveryService.listDiscoverableOrganizationsPaginated({
          city: initialCity,
          limit: 12,
        }),
      ]);
      setProviders(provRes.items);
      setProviderCursor(provRes.lastCursor);
      setProviderHasMore(provRes.hasMore);
      setOrgs(orgRes.items);
      setOrgCursor(orgRes.lastCursor);
      setOrgHasMore(orgRes.hasMore);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [activeUid]);

  useEffect(() => {
    void loadContextAndInitial();
  }, [loadContextAndInitial]);

  const applyFilters = useCallback(
    async (nextTab: DiscoveryTabKey = activeTab) => {
      if (!ctx) return;
      setLoading(true);
      setError(null);
      try {
        if (nextTab === 'organizations') {
          const res = await discoveryService.listDiscoverableOrganizationsPaginated({
            city: city.trim() || undefined,
            searchText,
            limit: 12,
          });
          setOrgs(res.items);
          setOrgCursor(res.lastCursor);
          setOrgHasMore(res.hasMore);
        } else {
          const role =
            nextTab === 'coaches'
              ? PROVIDER_ROLES.COACH
              : PROVIDER_ROLES.PRIVATE_TUTOR;
          const res = await discoveryService.listDiscoverableProvidersPaginated(
            {
              city: city.trim() || undefined,
              district: district.trim() || undefined,
              role,
              deliveryMode,
              levelId,
              verifiedOnly,
              searchText,
              limit: 12,
            },
            ctx
          );
          setProviders(res.items);
          setProviderCursor(res.lastCursor);
          setProviderHasMore(res.hasMore);
        }
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
      }
    },
    [ctx, activeTab, city, district, deliveryMode, levelId, verifiedOnly, searchText]
  );

  const handleLoadMoreProviders = async () => {
    if (!ctx || !providerCursor) return;
    setLoadingMore(true);
    try {
      const role =
        activeTab === 'coaches'
          ? PROVIDER_ROLES.COACH
          : PROVIDER_ROLES.PRIVATE_TUTOR;
      const res = await discoveryService.listDiscoverableProvidersPaginated(
        {
          city: city.trim() || undefined,
          district: district.trim() || undefined,
          role,
          deliveryMode,
          levelId,
          verifiedOnly,
          searchText,
          limit: 12,
          cursor: providerCursor,
        },
        ctx
      );
      setProviders((prev) => [...prev, ...res.items]);
      setProviderCursor(res.lastCursor);
      setProviderHasMore(res.hasMore);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleLoadMoreOrgs = async () => {
    if (!orgCursor) return;
    setLoadingMore(true);
    try {
      const res = await discoveryService.listDiscoverableOrganizationsPaginated({
        city: city.trim() || undefined,
        searchText,
        limit: 12,
        cursor: orgCursor,
      });
      setOrgs((prev) => [...prev, ...res.items]);
      setOrgCursor(res.lastCursor);
      setOrgHasMore(res.hasMore);
    } finally {
      setLoadingMore(false);
    }
  };

  const subjectNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of ctx?.subjects ?? []) {
      map.set(s.id, s.name);
    }
    return map;
  }, [ctx?.subjects]);

  const filteredProviders = useMemo(() => {
    const targetRole =
      activeTab === 'coaches'
        ? PROVIDER_ROLES.COACH
        : PROVIDER_ROLES.PRIVATE_TUTOR;
    return providers.filter((p) => {
      if (!p.profile.providerRoles.includes(targetRole)) return false;
      if (
        deliveryMode !== 'all' &&
        !p.profile.deliveryModes.includes(deliveryMode)
      ) {
        return false;
      }
      if (levelId !== 'all' && !p.profile.levelIds.includes(levelId)) return false;
      if (verifiedOnly && !p.profile.isVerified) return false;
      return true;
    });
  }, [providers, activeTab, deliveryMode, levelId, verifiedOnly]);

  const hasOtherActiveCoach = Boolean(ctx?.activeCoachLink);

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <Compass className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>{t(page.titleKey)}</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {t('studentDiscovery.pageSubtitle')}
          </p>
        </div>

        <Badge tone={hasOtherActiveCoach ? 'success' : 'neutral'}>
          {hasOtherActiveCoach
            ? t('studentDiscovery.activeCoachConnectedBadge')
            : t('studentDiscovery.noActiveCoachBadge')}
        </Badge>
      </header>

      {ctx?.activeCoachLink && (
        <Card className="p-4 border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-sm text-[var(--text-primary)]">
            <span className="font-semibold">{t('studentDiscovery.currentCoachPrefix')}: </span>
            <span>{ctx.activeCoachLink.providerSnapshot?.fullName ?? ctx.activeCoachLink.providerId}</span>
            <span className="ml-2 text-xs text-[var(--text-muted)]">
              ({ctx.activeCoachLink.accessStatus})
            </span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('/ogrenci/abonelikler')}
          >
            {t('studentDiscovery.viewEntitlementsCta')}
          </Button>
        </Card>
      )}

      {ctx?.antiPoachingActive && ctx.activeCourseOrg && (
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 text-xs text-[var(--text-secondary)] flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
          <span>
            {t('studentDiscovery.antiPoachingOrgBanner', {
              orgName: ctx.activeCourseOrg.name,
            })}
          </span>
        </div>
      )}

      <DiscoveryFilterBar
        activeTab={activeTab}
        onTabChange={(next) => {
          setActiveTab(next);
          void applyFilters(next);
        }}
        city={city}
        onCityChange={setCity}
        district={district}
        onDistrictChange={setDistrict}
        deliveryMode={deliveryMode}
        onDeliveryModeChange={setDeliveryMode}
        levelId={levelId}
        onLevelIdChange={setLevelId}
        verifiedOnly={verifiedOnly}
        onVerifiedOnlyChange={setVerifiedOnly}
        searchText={searchText}
        onSearchTextChange={setSearchText}
        levels={ctx?.levels ?? []}
        onApply={() => void applyFilters()}
      />

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={false}
        onRetry={() => void loadContextAndInitial()}
      >
        {activeTab === 'organizations' ? (
          <OrganizationDiscoveryGrid
            organizations={orgs}
            hasMore={orgHasMore}
            isLoadingMore={loadingMore}
            onLoadMore={() => void handleLoadMoreOrgs()}
            onNavigate={onNavigate}
          />
        ) : filteredProviders.length === 0 ? (
          <EmptyState
            title={t('studentDiscovery.emptyProvidersTitle')}
            description={t('studentDiscovery.emptyProvidersDesc')}
            actionLabel={t('studentDiscovery.resetFiltersCta')}
            onAction={() => {
              setDistrict('');
              setDeliveryMode('all');
              setLevelId('all');
              setVerifiedOnly(false);
              setSearchText('');
              void applyFilters();
            }}
          />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredProviders.map((item) => (
                <ProviderCard
                  key={item.profile.id}
                  item={item}
                  subjectNameMap={subjectNameMap}
                  hasOtherActiveCoach={hasOtherActiveCoach}
                  onInspect={setSelectedProvider}
                />
              ))}
            </div>
            {providerHasMore && (
              <div className="flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  isSubmitting={loadingMore}
                  onClick={() => void handleLoadMoreProviders()}
                >
                  {t('studentDiscovery.loadMoreCta')}
                </Button>
              </div>
            )}
          </div>
        )}
      </DataStateBoundary>

      <ProviderDetailDrawer
        open={Boolean(selectedProvider)}
        onClose={() => setSelectedProvider(null)}
        item={selectedProvider}
        studentUid={activeUid}
        hasOtherActiveCoach={hasOtherActiveCoach}
        subjectNameMap={subjectNameMap}
        onLinkCreated={loadContextAndInitial}
      />
    </div>
  );
}
