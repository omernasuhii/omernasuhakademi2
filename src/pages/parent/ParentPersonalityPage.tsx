// FILE: src/pages/parent/ParentPersonalityPage.tsx
import { ParentObservationGuard } from '@/components/parent';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ParentPersonalitySummariesView } from './reports/ParentPersonalitySummariesView';

export default function ParentPersonalityPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-muted)]">
          {t('parentPersonality.pageSubtitle')}
        </p>
      </header>

      <ParentObservationGuard
        requiredPermission="canViewPsychologyReports"
        onNavigate={onNavigate}
      >
        {({ familyLink, studentName }) => (
          <ParentPersonalitySummariesView
            key={`personality_${familyLink.id}`}
            familyLink={familyLink}
            studentName={studentName}
          />
        )}
      </ParentObservationGuard>
    </div>
  );
}
