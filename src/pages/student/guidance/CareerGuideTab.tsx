// FILE: src/pages/student/guidance/CareerGuideTab.tsx
import React, { useMemo, useState } from 'react';
import { ArrowRight, Briefcase, BrainCircuit, Search } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Input, Select } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { filterCareerGuide } from '@/lib/utils/guidance-engines';
import type { GuidanceScoreType } from '@/lib/utils/legacy-youtube-tercih-normalizer';
import type { TercihTransferFilter } from './TercihRobotTab';

export interface CareerGuideTabProps {
  onExploreDepartments: (filter: TercihTransferFilter) => void;
  onGoToPersonality: () => void;
}

export const CareerGuideTab: React.FC<CareerGuideTabProps> = ({
  onExploreDepartments,
  onGoToPersonality,
}) => {
  const { t } = useI18nStore();
  const [queryText, setQueryText] = useState('');
  const [scoreType, setScoreType] = useState<GuidanceScoreType | 'ALL'>('ALL');

  const careers = useMemo(
    () => filterCareerGuide({ scoreType, queryText }),
    [scoreType, queryText]
  );

  return (
    <section className="space-y-4">
      <Card padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
            <p className="text-xs text-[var(--text-secondary)]">
              {t('studentGuidance.careers.personalityBridgeHint')}
            </p>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={onGoToPersonality}>
            {t('studentGuidance.goToPersonalityCta')}
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-8">
            <Input
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder={t('studentGuidance.careers.searchPlaceholder')}
              leftAddon={<Search className="h-4 w-4" />}
            />
          </div>
          <div className="md:col-span-4">
            <Select
              value={scoreType}
              onChange={(e) => setScoreType(e.target.value as GuidanceScoreType | 'ALL')}
              options={[
                { value: 'ALL', label: t('studentGuidance.scoreAll') },
                { value: 'SAY', label: 'SAY' },
                { value: 'EA', label: 'EA' },
                { value: 'SOZ', label: 'SÖZ' },
                { value: 'DIL', label: 'DİL' },
              ]}
            />
          </div>
        </div>
      </Card>

      {careers.length === 0 ? (
        <EmptyState
          title={t('studentGuidance.careers.emptyTitle')}
          description={t('studentGuidance.careers.emptyDesc')}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {careers.map((career) => (
            <Card key={career.id} padding="md" className="flex flex-col justify-between gap-3">
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <Briefcase className="h-4 w-4 mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">{career.title}</h3>
                  </div>
                  <Badge tone="accent" size="sm">{career.scoreType}</Badge>
                </div>

                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {career.shortDescription}
                </p>

                <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {t('studentGuidance.careers.typicalRankLabel')}:{' '}
                  <strong className="text-[var(--text-primary)]">{career.typicalRankRange}</strong>
                </p>

                <div className="flex flex-wrap gap-1">
                  {career.workAreas.map((area) => (
                    <Badge key={area} tone="neutral" size="sm">{area}</Badge>
                  ))}
                </div>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                  onClick={() =>
                    onExploreDepartments({
                      scoreType: career.scoreType,
                      queryText: career.searchKeyword,
                    })
                  }
                >
                  {t('studentGuidance.careers.exploreDepartmentsBtn')}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
};

export default CareerGuideTab;
