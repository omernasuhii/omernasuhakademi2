// FILE: src/components/resilience/ModuleAvailabilityGuard.tsx
import type { ReactNode } from 'react';
import { ArrowLeft, Eye, Wrench } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useModuleFlagsStore } from '@/lib/stores/moduleFlagsStore';
import {
  GLOBAL_MODULE_CATALOG,
  isModuleEnabledForUser,
  resolveModuleKeyForRoute,
} from '@/lib/utils/rbac-policy';

export interface ModuleAvailabilityGuardProps {
  routePath: string;
  fallbackRoute: string;
  onNavigate: (routePath: string) => void;
  children: ReactNode;
}

export function ModuleAvailabilityGuard({
  routePath,
  fallbackRoute,
  onNavigate,
  children,
}: ModuleAvailabilityGuardProps) {
  const { claims } = useAuthStore();
  const { flags } = useModuleFlagsStore();
  const { t } = useI18nStore();

  const moduleKey = resolveModuleKeyForRoute(routePath);
  if (!moduleKey) {
    return <>{children}</>;
  }

  const evaluation = isModuleEnabledForUser(
    moduleKey,
    flags,
    claims.isSuperAdmin
  );

  if (evaluation.enabled && !evaluation.bypassAsAdmin) {
    return <>{children}</>;
  }

  const moduleMeta = GLOBAL_MODULE_CATALOG.find(
    (item) => item.moduleKey === moduleKey
  );
  const moduleLabel = moduleMeta?.label ?? moduleKey;

  if (evaluation.bypassAsAdmin) {
    return (
      <div className="space-y-[var(--space-4)]">
        <div
          role="status"
          className="rounded-[var(--radius-lg)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] px-[var(--space-4)] py-[var(--space-3)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Eye
              className="h-4 w-4 text-[var(--status-warning)] shrink-0"
              aria-hidden="true"
            />
            <p className="text-[length:var(--text-xs)] sm:text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
              {t('moduleFlags.adminPreviewBanner', { module: moduleLabel })}
            </p>
          </div>
          <Badge tone="warning" size="sm">
            {t('moduleFlags.maintenanceBadge')}
          </Badge>
        </div>
        {children}
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto py-[var(--space-6)]">
      <Card variant="glass" padding="lg">
        <div className="flex flex-col items-center text-center gap-[var(--space-4)] py-[var(--space-4)]">
          <div className="h-14 w-14 rounded-[var(--radius-xl)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center">
            <Wrench className="h-7 w-7" aria-hidden="true" />
          </div>

          <Badge tone="warning" size="md" dot>
            {t('moduleFlags.maintenanceBadge')}
          </Badge>

          <div className="space-y-2 max-w-lg">
            <h2 className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
              {t('moduleFlags.maintenanceCardTitle')}
            </h2>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
              {evaluation.maintenanceMessage ??
                t('moduleFlags.maintenanceCardDefaultMessage', {
                  module: moduleLabel,
                })}
            </p>
          </div>

          <div className="pt-2">
            <Button
              variant="primary"
              size="md"
              leftIcon={<ArrowLeft className="h-4 w-4" />}
              onClick={() => onNavigate(fallbackRoute)}
            >
              {t('moduleFlags.backToPanelCta')}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
