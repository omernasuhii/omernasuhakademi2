// FILE: src/components/layout/ContextSwitcher.tsx
import { Layers, ShieldCheck } from 'lucide-react';
import {
  getPanelByKey,
  PANEL_DEFINITIONS,
  type PanelKey,
} from '@/lib/config/blueprint';
import { CONTEXT_TYPES } from '@/lib/types/constants';
import { useAuthStore } from '@/lib/stores/auth.store';
import {
  contextStore,
  useContextStore,
  type AvailableContext,
} from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface ContextSwitcherProps {
  onNavigate: (routePath: string) => void;
  className?: string;
}

export function ContextSwitcher({
  onNavigate,
  className = '',
}: ContextSwitcherProps) {
  const { claims } = useAuthStore();
  const { availableContexts, activePanelKey, activeOrgId, activeRoleId } =
    useContextStore();
  const { t } = useI18nStore();

  const isSuperAdmin = Boolean(claims.isSuperAdmin);

  const userWorkspaces = availableContexts.filter(
    (ctx) => !ctx.isImpersonationPreview
  );

  const activeContext =
    availableContexts.find(
      (ctx) =>
        ctx.panelKey === activePanelKey &&
        ctx.orgId === activeOrgId &&
        ctx.roleId === activeRoleId
    ) ?? availableContexts[0];

  const formatWorkspaceOption = (ctx: AvailableContext): string => {
    const panelTitle = t(`panels.${ctx.panelKey}`);
    if (ctx.contextType === CONTEXT_TYPES.ORGANIZATION && ctx.orgName) {
      return `${panelTitle} — ${ctx.orgName}`;
    }
    return `${panelTitle} (${t('common.independentContext')})`;
  };

  const handleContextSelect = async (selectedValue: string) => {
    if (selectedValue.startsWith('super_panel::')) {
      const targetPanelKey = selectedValue.replace(
        'super_panel::',
        ''
      ) as PanelKey;
      const panelDef = getPanelByKey(targetPanelKey);
      contextStore.impersonatePanelAsSuperAdmin(targetPanelKey);
      if (panelDef) {
        onNavigate(panelDef.defaultRoute);
      }
      return;
    }

    const targetCtx = availableContexts.find(
      (c) => c.contextKey === selectedValue
    );
    if (!targetCtx) {
      return;
    }

    await contextStore.switchContext({
      panelKey: targetCtx.panelKey,
      orgId: targetCtx.orgId,
      roleId: targetCtx.roleId,
    });

    const panelDef = getPanelByKey(targetCtx.panelKey);
    if (panelDef) {
      onNavigate(panelDef.defaultRoute);
    }
  };

  const selectValue = activeContext?.isImpersonationPreview
    ? `super_panel::${activePanelKey}`
    : (activeContext?.contextKey ?? `super_panel::${activePanelKey}`);

  return (
    <div className={`inline-flex items-center gap-2 ${className}`}>
      <div className="relative flex items-center">
        <span className="pointer-events-none absolute left-3 text-[var(--accent-primary)] flex items-center">
          {isSuperAdmin ? (
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Layers className="h-4 w-4" aria-hidden="true" />
          )}
        </span>
        <select
          aria-label={t('common.switchContext')}
          value={selectValue}
          onChange={(e) => void handleContextSelect(e.target.value)}
          className="min-h-[38px] pl-9 pr-8 py-1.5 rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[length:var(--text-xs)] font-medium text-[var(--text-primary)] cursor-pointer transition-colors max-w-[240px] sm:max-w-[310px] truncate"
        >
          {userWorkspaces.length > 0 && (
            <optgroup label={t('shell.userWorkspacesGroup')}>
              {userWorkspaces.map((ctx) => (
                <option key={ctx.contextKey} value={ctx.contextKey}>
                  {formatWorkspaceOption(ctx)}
                </option>
              ))}
            </optgroup>
          )}

          {isSuperAdmin && (
            <optgroup label={t('shell.superAdminPanelSwitcher')}>
              {PANEL_DEFINITIONS.map((panel) => (
                <option
                  key={`super_panel::${panel.key}`}
                  value={`super_panel::${panel.key}`}
                >
                  {t(panel.titleKey)} ({panel.basePath})
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
    </div>
  );
}
