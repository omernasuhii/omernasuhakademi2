// FILE: src/pages/student/discovery/OrganizationDiscoveryGrid.tsx
import { Building2, MapPin, ShieldCheck } from 'lucide-react';
import { Badge, Button, Card, EmptyState } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ORG_TYPES } from '@/lib/types/constants';
import type { OrganizationDoc } from '@/lib/types/domains/identity';

export interface OrganizationDiscoveryGridProps {
  organizations: OrganizationDoc[];
  hasMore: boolean;
  isLoadingMore: boolean;
  onLoadMore: () => void;
  onNavigate: (routePath: string) => void;
}

export function OrganizationDiscoveryGrid({
  organizations,
  hasMore,
  isLoadingMore,
  onLoadMore,
  onNavigate,
}: OrganizationDiscoveryGridProps) {
  const { t } = useI18nStore();

  if (organizations.length === 0) {
    return (
      <EmptyState
        title={t('studentDiscovery.emptyOrgsTitle')}
        description={t('studentDiscovery.emptyOrgsDesc')}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {organizations.map((org) => {
          const isLibrary = org.orgType === ORG_TYPES.LIBRARY;
          const isBookstore = org.orgType === ORG_TYPES.BOOKSTORE;
          const targetRoute = isLibrary
            ? '/ogrenci/masa-rezervasyonu'
            : isBookstore
              ? '/ogrenci/magaza'
              : null;

          return (
            <Card
              key={org.id}
              className="p-5 flex flex-col justify-between gap-4 border border-[var(--border-subtle)]"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                      <Building2 className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {org.name}
                      </h3>
                      <p className="text-xs text-[var(--text-muted)] flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {org.city}
                          {org.district ? ` / ${org.district}` : ''}
                        </span>
                      </p>
                    </div>
                  </div>

                  <Badge tone="neutral">
                    {t(`studentDiscovery.orgType_${org.orgType}`, {
                      defaultValue: org.orgType,
                    })}
                  </Badge>
                </div>

                <div className="text-xs text-[var(--text-muted)] space-y-1">
                  {org.contact.address && (
                    <div className="truncate">{org.contact.address}</div>
                  )}
                  {org.shipsNationwide && (
                    <div className="flex items-center gap-1 text-[var(--status-success)]">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('studentDiscovery.shipsNationwideLabel')}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-muted)]">
                  {org.antiPoachingEnabled
                    ? t('studentDiscovery.antiPoachingEnabledOrg')
                    : t('studentDiscovery.openDiscoveryOrg')}
                </span>
                {targetRoute && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onNavigate(targetRoute)}
                  >
                    {isLibrary
                      ? t('studentDiscovery.reserveSeatCta')
                      : t('studentDiscovery.openStoreCta')}
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {hasMore && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            size="sm"
            isSubmitting={isLoadingMore}
            onClick={onLoadMore}
          >
            {t('studentDiscovery.loadMoreCta')}
          </Button>
        </div>
      )}
    </div>
  );
}
