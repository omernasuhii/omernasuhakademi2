// FILE: src/components/layout/PageTitleUpdater.tsx
import { useEffect, useMemo } from 'react';
import {
  findPanelNavItemByPath,
  PANEL_NAVIGATION_REGISTRY,
  type PanelContextKey,
} from '@/lib/config/panel-navigation.config';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface PageTitleUpdaterProps {
  contextKey: PanelContextKey;
  activePathname: string;
  brandName?: string;
  customPageTitle?: string | null;
  selectedStudentName?: string | null;
  organizationName?: string | null;
}

function normalizeLookupPath(contextKey: PanelContextKey, pathname: string): string {
  if (contextKey !== 'coach_student_context') return pathname;
  const clean = pathname.split('?')[0] ?? pathname;
  return clean.replace(/^(\/koc\/ogrenciler\/)([^/]+)/, '$1:studentId');
}

export function buildPanelDocumentTitle(params: {
  contextKey: PanelContextKey;
  activePathname: string;
  brandName?: string;
  customPageTitle?: string | null;
  selectedStudentName?: string | null;
  organizationName?: string | null;
  translate: (key: string) => string;
}): string {
  const { contextKey, activePathname, brandName, customPageTitle, selectedStudentName, organizationName, translate } =
    params;

  const brand = brandName?.trim() || translate('panelShell.brandName');
  const activeItem = findPanelNavItemByPath(contextKey, normalizeLookupPath(contextKey, activePathname));
  const fallbackTitleKey = PANEL_NAVIGATION_REGISTRY[contextKey]?.titleKey ?? 'panelShell.brandName';
  const pageTitle = customPageTitle?.trim() || (activeItem ? translate(activeItem.labelKey) : translate(fallbackTitleKey));

  const student = selectedStudentName?.trim();
  if (student) return `${pageTitle} • ${student} | ${brand}`;

  const org = organizationName?.trim();
  if (org) return `${pageTitle} • ${org} | ${brand}`;

  return `${pageTitle} | ${brand}`;
}

export function PageTitleUpdater({
  contextKey,
  activePathname,
  brandName,
  customPageTitle,
  selectedStudentName,
  organizationName,
}: PageTitleUpdaterProps) {
  const { t } = useI18nStore();

  const nextTitle = useMemo(
    () =>
      buildPanelDocumentTitle({
        contextKey,
        activePathname,
        brandName,
        customPageTitle,
        selectedStudentName,
        organizationName,
        translate: t,
      }),
    [contextKey, activePathname, brandName, customPageTitle, selectedStudentName, organizationName, t]
  );

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = nextTitle;
    }
  }, [nextTitle]);

  return null;
}
