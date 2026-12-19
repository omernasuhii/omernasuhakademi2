// FILE: src/pages/student/discovery/DiscoveryFilterBar.tsx
import { Button, Card, CitySelect, Input, Select, Switch, Tabs } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { DELIVERY_MODES, type DeliveryMode } from '@/lib/types/constants';
import type { CurriculumLevelDoc } from '@/lib/types/domains/academic';

export type DiscoveryTabKey = 'coaches' | 'tutors' | 'organizations';

export interface DiscoveryFilterBarProps {
  activeTab: DiscoveryTabKey;
  onTabChange: (tab: DiscoveryTabKey) => void;
  city: string;
  onCityChange: (value: string) => void;
  district: string;
  onDistrictChange: (value: string) => void;
  deliveryMode: DeliveryMode | 'all';
  onDeliveryModeChange: (value: DeliveryMode | 'all') => void;
  levelId: string;
  onLevelIdChange: (value: string) => void;
  verifiedOnly: boolean;
  onVerifiedOnlyChange: (value: boolean) => void;
  searchText: string;
  onSearchTextChange: (value: string) => void;
  levels: CurriculumLevelDoc[];
  onApply: () => void;
}

export function DiscoveryFilterBar({
  activeTab,
  onTabChange,
  city,
  onCityChange,
  district,
  onDistrictChange,
  deliveryMode,
  onDeliveryModeChange,
  levelId,
  onLevelIdChange,
  verifiedOnly,
  onVerifiedOnlyChange,
  searchText,
  onSearchTextChange,
  levels,
  onApply,
}: DiscoveryFilterBarProps) {
  const { t } = useI18nStore();

  return (
    <Card className="p-4 space-y-4">
      <Tabs
        activeKey={activeTab}
        onChange={(k) => onTabChange(k as DiscoveryTabKey)}
        items={[
          { key: 'coaches', label: t('studentDiscovery.tabCoaches') },
          { key: 'tutors', label: t('studentDiscovery.tabTutors') },
          { key: 'organizations', label: t('studentDiscovery.tabOrganizations') },
        ]}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
        <CitySelect
          filterMode
          label={t('studentDiscovery.filterCityLabel')}
          value={city}
          onChange={(e) => onCityChange(e.target.value)}
        />
        <Input
          label={t('studentDiscovery.filterDistrictLabel')}
          value={district}
          onChange={(e) => onDistrictChange(e.target.value)}
          placeholder={t('studentDiscovery.filterDistrictPlaceholder')}
        />
        {activeTab !== 'organizations' && (
          <>
            <Select
              label={t('studentDiscovery.filterDeliveryLabel')}
              value={deliveryMode}
              onChange={(e) =>
                onDeliveryModeChange(e.target.value as DeliveryMode | 'all')
              }
              options={[
                { value: 'all', label: t('studentDiscovery.allModesOption') },
                {
                  value: DELIVERY_MODES.IN_PERSON,
                  label: t('studentDiscovery.modeInPerson'),
                },
                {
                  value: DELIVERY_MODES.ONLINE,
                  label: t('studentDiscovery.modeOnline'),
                },
              ]}
            />
            <Select
              label={t('studentDiscovery.filterLevelLabel')}
              value={levelId}
              onChange={(e) => onLevelIdChange(e.target.value)}
              options={[
                { value: 'all', label: t('studentDiscovery.allLevelsOption') },
                ...levels.map((lvl) => ({
                  value: lvl.id,
                  label: lvl.shortName || lvl.name,
                })),
              ]}
            />
          </>
        )}
        <Input
          label={t('studentDiscovery.filterSearchLabel')}
          value={searchText}
          onChange={(e) => onSearchTextChange(e.target.value)}
          placeholder={t('studentDiscovery.filterSearchPlaceholder')}
        />
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
        {activeTab !== 'organizations' ? (
          <Switch
            checked={verifiedOnly}
            onChange={onVerifiedOnlyChange}
            label={t('studentDiscovery.verifiedOnlySwitch')}
          />
        ) : (
          <span className="text-xs text-[var(--text-muted)]">
            {t('studentDiscovery.orgDiscoveryHint')}
          </span>
        )}
        <Button variant="primary" size="sm" onClick={onApply}>
          {t('studentDiscovery.applyFiltersCta')}
        </Button>
      </div>
    </Card>
  );
}
