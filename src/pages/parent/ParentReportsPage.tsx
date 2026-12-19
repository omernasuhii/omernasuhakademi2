// FILE: src/pages/parent/ParentReportsPage.tsx
import { ParentObservationGuard } from '@/components/parent';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ParentReportsArchiveView } from './reports/ParentReportsArchiveView';

export default function ParentReportsPage({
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
          {t('parentReports.pageSubtitle')}
        </p>
      </header>

      <ParentObservationGuard onNavigate={onNavigate}>
        {({ familyLink, studentName }) => (
          <ParentReportsArchiveView
            key={`reports_${familyLink.id}`}
            familyLink={familyLink}
            studentName={studentName}
          />
        )}
      </ParentObservationGuard>
    </div>
  );
}
