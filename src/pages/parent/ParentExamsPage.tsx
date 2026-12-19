// FILE: src/pages/parent/ParentExamsPage.tsx
import { ParentObservationGuard } from '@/components/parent';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ParentExamsView } from './academic/ParentExamsView';

export default function ParentExamsPage({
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
          {t('parentExams.pageSubtitle')}
        </p>
      </header>

      <ParentObservationGuard
        requiredPermission="canViewExams"
        onNavigate={onNavigate}
      >
        {({ familyLink }) => (
          <ParentExamsView key={familyLink.id} familyLink={familyLink} />
        )}
      </ParentObservationGuard>
    </div>
  );
}
