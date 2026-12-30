// FILE: src/components/layout/ContextSwitcher.tsx
import { Check, Layers, ShieldCheck } from 'lucide-react';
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
  variant?: 'select' | 'list';
  onSelectComplete?: () => void;
}

export function ContextSwitcher({
  onNavigate,
  className = '',
  variant = 'select',
  onSelectComplete,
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
      onSelectComplete?.();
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

    onSelectComplete?.();
    const panelDef = getPanelByKey(targetCtx.panelKey);
    if (panelDef) {
      onNavigate(panelDef.defaultRoute);
    }
  };

  const selectValue = activeContext?.isImpersonationPreview
    ? `super_panel::${activePanelKey}`
    : (activeContext?.contextKey ?? `super_panel::${activePanelKey}`);

  if (variant === 'list') {
    const hasWorkspaces = userWorkspaces.length > 0;
    if (!hasWorkspaces && !isSuperAdmin) {
      return null;
    }

    return (
      <div
        aria-label={t('common.switchContext')}
        className={`max-h-64 overflow-y-auto py-1.5 space-y-2 ${className}`}
      >
        {hasWorkspaces && (
          <div className="space-y-0.5">
            <p className="px-3.5 pt-0.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
              <Layers className="h-3 w-3 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
              <span className="truncate">{t('shell.userWorkspacesGroup')}</span>
            </p>
            {userWorkspaces.map((ctx) => {
              const isSelected = selectValue === ctx.contextKey;
              const panelTitle = t(`panels.${ctx.panelKey}`);
              const subLabel =
                ctx.contextType === CONTEXT_TYPES.ORGANIZATION && ctx.orgName
                  ? ctx.orgName
                  : t('common.independentContext');

              return (
                <button
                  key={ctx.contextKey}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  onClick={() => void handleContextSelect(ctx.contextKey)}
                  className={`w-full px-3.5 py-1.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[length:var(--text-xs)] truncate">
                      {panelTitle}
                    </span>
                    <span className="block text-[10px] text-[var(--text-muted)] truncate">
                      {subLabel}
                    </span>
                  </span>
                  {isSelected && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {isSuperAdmin && (
          <div className={hasWorkspaces ? 'pt-1.5 border-t border-[var(--border-subtle)] space-y-0.5' : 'space-y-0.5'}>
            <p className="px-3.5 pt-0.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
              <ShieldCheck className="h-3 w-3 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
              <span className="truncate">{t('shell.superAdminPanelSwitcher')}</span>
            </p>
            {PANEL_DEFINITIONS.map((panel) => {
              const optionValue = `super_panel::${panel.key}`;
              const isSelected = selectValue === optionValue;
              return (
                <button
                  key={optionValue}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  onClick={() => void handleContextSelect(optionValue)}
                  className={`w-full px-3.5 py-1.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <span className="min-w-0 flex-1 flex items-center justify-between gap-2">
                    <span className="text-[length:var(--text-xs)] truncate">
                      {t(panel.titleKey)}
                    </span>
                    <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                      {panel.basePath}
                    </span>
                  </span>
                  {isSelected && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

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
