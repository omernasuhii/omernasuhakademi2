// FILE: src/pages/admin/curriculum/catalog/CatalogFiltersBar.tsx
import { Search } from 'lucide-react';
import { Card, Input, Select, type SelectOption } from '@/components/ui';
import type {
  CatalogDifficulty,
  CatalogVerificationStatus,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ResourceType } from '@/lib/types/constants';

export type CatalogSubtabKey = 'all' | 'pending';

export interface CatalogFiltersBarProps {
  subtab: CatalogSubtabKey;
  searchText: string;
  onSearchTextChange: (value: string) => void;
  typeFilter: ResourceType | 'all';
  onTypeFilterChange: (value: ResourceType | 'all') => void;
  levelFilter: string;
  onLevelFilterChange: (value: string) => void;
  subjectFilter: string;
  onSubjectFilterChange: (value: string) => void;
  statusFilter: CatalogVerificationStatus | 'all';
  onStatusFilterChange: (value: CatalogVerificationStatus | 'all') => void;
  difficultyFilter: CatalogDifficulty | 'all';
  onDifficultyFilterChange: (value: CatalogDifficulty | 'all') => void;
  typeOptions: SelectOption[];
  levelOptions: SelectOption[];
  subjectOptions: SelectOption[];
  statusOptions: SelectOption[];
  difficultyOptions: SelectOption[];
}

export function CatalogFiltersBar({
  subtab,
  searchText,
  onSearchTextChange,
  typeFilter,
  onTypeFilterChange,
  levelFilter,
  onLevelFilterChange,
  subjectFilter,
  onSubjectFilterChange,
  statusFilter,
  onStatusFilterChange,
  difficultyFilter,
  onDifficultyFilterChange,
  typeOptions,
  levelOptions,
  subjectOptions,
  statusOptions,
  difficultyOptions,
}: CatalogFiltersBarProps) {
  const { t } = useI18nStore();

  return (
    <Card padding="md">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <Input
          placeholder={t('adminCatalog.searchPlaceholder')}
          leftAddon={<Search className="h-4 w-4" aria-hidden="true" />}
          value={searchText}
          onChange={(e) => onSearchTextChange(e.target.value)}
          containerClassName="lg:col-span-2"
        />
        <Select
          options={typeOptions}
          value={typeFilter}
          onChange={(e) =>
            onTypeFilterChange(e.target.value as ResourceType | 'all')
          }
        />
        <Select
          options={levelOptions}
          value={levelFilter}
          onChange={(e) => {
            onLevelFilterChange(e.target.value);
            onSubjectFilterChange('all');
          }}
        />
        <Select
          options={subjectOptions}
          value={subjectFilter}
          onChange={(e) => onSubjectFilterChange(e.target.value)}
        />
        {subtab === 'all' ? (
          <Select
            options={statusOptions}
            value={statusFilter}
            onChange={(e) =>
              onStatusFilterChange(
                e.target.value as CatalogVerificationStatus | 'all'
              )
            }
          />
        ) : (
          <Select
            options={difficultyOptions}
            value={difficultyFilter}
            onChange={(e) =>
              onDifficultyFilterChange(
                e.target.value as CatalogDifficulty | 'all'
              )
            }
          />
        )}
      </div>
    </Card>
  );
}
