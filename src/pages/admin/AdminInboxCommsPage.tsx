// FILE: src/pages/admin/AdminInboxCommsPage.tsx
import { useMemo } from 'react';
import { DataStateBoundary } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import { AdminCommsHubSection } from './comms/AdminCommsHubSection';

export default function AdminInboxCommsPage({ page }: PageComponentProps) {
  const { t } = useI18nStore();
  const { checkAccess } = useRbacStore();

  const accessDecision = useMemo(
    () =>
      checkAccess({
        routePath: page.routePath,
        panelKey: page.panelKey,
        requiredPermissions: page.requiredPermissions,
      }),
    [checkAccess, page.panelKey, page.requiredPermissions, page.routePath]
  );

  return (
    <DataStateBoundary
      loading={false}
      error={null}
      accessDecision={accessDecision}
      isEmpty={false}
    >
      <div className="space-y-[var(--space-6)]">
        <div className="space-y-1">
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tracking-tight">
            {t('goLiveReadiness.inboxPageTitle')}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('goLiveReadiness.inboxPageSubtitle')}
          </p>
        </div>

        <AdminCommsHubSection />
      </div>
    </DataStateBoundary>
  );
}
