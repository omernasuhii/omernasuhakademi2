// FILE: src/components/layout/PanelMobileBottomBar.tsx
import { useMemo, type MouseEvent } from 'react';
import { Menu } from 'lucide-react';
import {
  findPanelNavItemByPath,
  type PanelContextKey,
  type ResolvedPanelNavItem,
} from '@/lib/config/panel-navigation.config';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { PanelNavIcon } from './PanelNavIcon';

export interface PanelMobileBottomBarProps {
  contextKey: PanelContextKey;
  items: readonly ResolvedPanelNavItem[];
  activePathname: string;
  onOpenMenu: () => void;
  onNavigate?: (routePath: string) => void;
  selectedStudentUid?: string | null;
}

function resolveTargetPath(rawPath: string, studentUid?: string | null): string {
  if (!studentUid || !rawPath.includes(':studentId')) return rawPath;
  return rawPath.replace(':studentId', encodeURIComponent(studentUid));
}

function normalizeLookupPath(contextKey: PanelContextKey, pathname: string): string {
  if (contextKey !== 'coach_student_context') return pathname;
  const clean = pathname.split('?')[0] ?? pathname;
  return clean.replace(/^(\/koc\/ogrenciler\/)([^/]+)/, '$1:studentId');
}

export function PanelMobileBottomBar({
  contextKey,
  items,
  activePathname,
  onOpenMenu,
  onNavigate,
  selectedStudentUid,
}: PanelMobileBottomBarProps) {
  const { t } = useI18nStore();

  const visibleItems = useMemo(() => items.slice(0, 4), [items]);
  const activeItem = useMemo(
    () => findPanelNavItemByPath(contextKey, normalizeLookupPath(contextKey, activePathname)),
    [contextKey, activePathname]
  );

  const handleLinkClick = (event: MouseEvent<HTMLAnchorElement>, targetPath: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    if (onNavigate) {
      onNavigate(targetPath);
    } else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', targetPath);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <nav
      aria-label={t('panelShell.mobileBar.ariaLabel')}
      className="lg:hidden fixed bottom-0 left-0 right-0 z-[var(--z-topbar,30)] bg-[var(--bg-glass)] backdrop-blur-[16px] border-t border-[var(--border-subtle)] pb-[env(safe-area-inset-bottom,0px)]"
    >
      <div className="grid grid-flow-col auto-cols-fr items-stretch px-1">
        {visibleItems.map((item) => {
          const isActive = activeItem?.id === item.id;
          const label = t(item.labelKey);
          const targetPath = resolveTargetPath(item.path, selectedStudentUid);

          return (
            <a
              key={item.id}
              href={targetPath}
              data-tour-id={item.tourId}
              aria-current={isActive ? 'page' : undefined}
              onClick={(event) => handleLinkClick(event, targetPath)}
              className={`relative min-w-0 min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-1 text-center transition-colors ${
                isActive
                  ? 'text-[var(--accent-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2.5px] rounded-b-full bg-[var(--accent-primary)]"
                />
              )}
              <PanelNavIcon name={item.iconName} size={18} strokeWidth={2} />
              <span className="text-[11px] leading-none truncate max-w-full">{label}</span>
            </a>
          );
        })}

        <button
          type="button"
          onClick={onOpenMenu}
          aria-label={t('panelShell.topbar.openMenu')}
          className="min-w-0 min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-1 text-center text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <Menu size={18} aria-hidden={true} />
          <span className="text-[11px] leading-none truncate max-w-full">
            {t('panelShell.mobileBar.more')}
          </span>
        </button>
      </div>
    </nav>
  );
}
