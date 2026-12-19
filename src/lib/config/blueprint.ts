// FILE: src/lib/config/blueprint.ts
import { matchRoutePattern } from '@/lib/services/rbac.service';
import { ROLE_IDS } from '@/lib/types/constants';
import { PART1_CORE_PAGES } from './blueprint/panels/part1-core';
import { PART2_EDUCATION_PAGES } from './blueprint/panels/part2-education';
import { PART3_ECOSYSTEM_PAGES } from './blueprint/panels/part3-ecosystem';
import { PART4_GOVERNANCE_PAGES } from './blueprint/panels/part4-governance';
import type {
  BlueprintCollectionName,
  BlueprintPageEntry,
  PanelDefinition,
  PanelKey,
} from './blueprint/types';

export type {
  BlueprintCollectionName,
  BlueprintPageEntry,
  PanelDefinition,
  PanelKey,
};

export const PANEL_DEFINITIONS: ReadonlyArray<PanelDefinition> = [
  {
    key: 'student',
    id: 'student',
    titleKey: 'panels.student',
    defaultRoute: '/ogrenci/ozet',
    basePath: '/ogrenci',
    defaultRoleId: ROLE_IDS.STUDENT,
    iconName: 'GraduationCap',
    isAnchorPanel: true,
  },
  {
    key: 'coach',
    id: 'coach',
    titleKey: 'panels.coach',
    defaultRoute: '/koc/ozet',
    basePath: '/koc',
    defaultRoleId: ROLE_IDS.COACH,
    iconName: 'Compass',
    isAnchorPanel: false,
  },
  {
    key: 'parent',
    id: 'parent',
    titleKey: 'panels.parent',
    defaultRoute: '/veli/genel-bakis',
    basePath: '/veli',
    defaultRoleId: ROLE_IDS.PARENT,
    iconName: 'HeartHandshake',
    isAnchorPanel: false,
  },
  {
    key: 'private_tutor',
    id: 'private_tutor',
    titleKey: 'panels.private_tutor',
    defaultRoute: '/ogretmen/ozet',
    basePath: '/ogretmen',
    defaultRoleId: ROLE_IDS.PRIVATE_TUTOR,
    iconName: 'BookOpen',
    isAnchorPanel: false,
  },
  {
    key: 'institution',
    id: 'institution',
    titleKey: 'panels.institution',
    defaultRoute: '/kurum/ozet',
    basePath: '/kurum',
    defaultRoleId: ROLE_IDS.INSTITUTION_ADMIN,
    iconName: 'Building2',
    isAnchorPanel: false,
  },
  {
    key: 'library',
    id: 'library',
    titleKey: 'panels.library',
    defaultRoute: '/kutuphane/katalog-envanter',
    basePath: '/kutuphane',
    defaultRoleId: ROLE_IDS.LIBRARY_ADMIN,
    iconName: 'Library',
    isAnchorPanel: false,
  },
  {
    key: 'store',
    id: 'store',
    titleKey: 'panels.store',
    defaultRoute: '/magaza/urunler-envanter',
    basePath: '/magaza',
    defaultRoleId: ROLE_IDS.STORE_ADMIN,
    iconName: 'Store',
    isAnchorPanel: false,
  },
  {
    key: 'publisher',
    id: 'publisher',
    titleKey: 'panels.publisher',
    defaultRoute: '/yayinci/ozet',
    basePath: '/yayinci',
    defaultRoleId: ROLE_IDS.PUBLISHER,
    iconName: 'PenTool',
    isAnchorPanel: false,
  },
  {
    key: 'turnstile',
    id: 'turnstile',
    titleKey: 'panels.turnstile',
    defaultRoute: '/danisma/canli-gecis',
    basePath: '/danisma',
    defaultRoleId: ROLE_IDS.TURNSTILE_DESK,
    iconName: 'ScanLine',
    isAnchorPanel: false,
  },
  {
    key: 'hq',
    id: 'hq',
    titleKey: 'panels.hq',
    defaultRoute: '/genel-merkez/ozet',
    basePath: '/genel-merkez',
    defaultRoleId: ROLE_IDS.HQ_ADMIN,
    iconName: 'Globe',
    isAnchorPanel: false,
  },
  {
    key: 'admin',
    id: 'admin',
    titleKey: 'panels.admin',
    defaultRoute: '/yonetici/ozet',
    basePath: '/yonetici',
    defaultRoleId: ROLE_IDS.SUPER_ADMIN,
    iconName: 'ShieldAlert',
    isAnchorPanel: false,
  },
  {
    key: 'demo',
    id: 'demo',
    titleKey: 'panels.demo',
    defaultRoute: '/demo/baslat',
    basePath: '/demo',
    defaultRoleId: ROLE_IDS.DEMO_USER,
    iconName: 'Sparkles',
    isAnchorPanel: false,
  },
];

export const BLUEPRINT_PAGES: ReadonlyArray<BlueprintPageEntry> = [
  ...PART1_CORE_PAGES,
  ...PART2_EDUCATION_PAGES,
  ...PART3_ECOSYSTEM_PAGES,
  ...PART4_GOVERNANCE_PAGES,
];

function normalizePath(path: string): string {
  const withoutQuery = path.split('?')[0]?.split('#')[0] ?? '/';
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || '/';
}

export function getPanelByKey(panelKey: PanelKey): PanelDefinition | undefined {
  return PANEL_DEFINITIONS.find((panel) => panel.key === panelKey);
}

export function getPanelByPath(actualPath: string): PanelDefinition | undefined {
  const clean = normalizePath(actualPath);
  const directBlueprint = findBlueprintByPath(clean);
  if (directBlueprint) {
    return getPanelByKey(directBlueprint.panelKey);
  }
  return PANEL_DEFINITIONS.find(
    (panel) =>
      clean === panel.basePath || clean.startsWith(`${panel.basePath}/`)
  );
}

export function findBlueprintByPath(
  actualPath: string
): BlueprintPageEntry | undefined {
  const clean = normalizePath(actualPath);
  const exact = BLUEPRINT_PAGES.find((page) => page.routePath === clean);
  if (exact) {
    return exact;
  }
  return BLUEPRINT_PAGES.find(
    (page) => page.isParametric && matchRoutePattern(page.routePath, clean)
  );
}

export interface GetPagesOptions {
  includeParametric?: boolean;
}

export function getPagesByPanel(
  panelKey: PanelKey,
  options: GetPagesOptions = {}
): BlueprintPageEntry[] {
  const includeParametric = options.includeParametric ?? true;
  return BLUEPRINT_PAGES.filter(
    (page) =>
      page.panelKey === panelKey &&
      (includeParametric || !page.isParametric)
  );
}

export function extractRouteParam(
  routePattern: string,
  actualPath: string,
  paramName: string
): string | null {
  const patternParts = normalizePath(routePattern).split('/').filter(Boolean);
  const actualParts = normalizePath(actualPath).split('/').filter(Boolean);
  if (patternParts.length !== actualParts.length) {
    return null;
  }
  const targetToken = `:${paramName}`;
  for (let i = 0; i < patternParts.length; i += 1) {
    const p = patternParts[i];
    const a = actualParts[i];
    if (p === targetToken) {
      return a && !a.startsWith(':') ? a : null;
    }
    if (!p?.startsWith(':') && p !== a) {
      return null;
    }
  }
  return null;
}

export function resolveParametricRoute(
  routePattern: string,
  params: Record<string, string>
): string {
  let resolved = routePattern;
  for (const [key, value] of Object.entries(params)) {
    resolved = resolved.replace(`:${key}`, encodeURIComponent(value));
  }
  return resolved;
}

export function getContextualSubPages(
  panelKey: PanelKey,
  parentRoutePrefix: string
): BlueprintPageEntry[] {
  const normalizedPrefix = normalizePath(parentRoutePrefix);
  return BLUEPRINT_PAGES.filter(
    (page) =>
      page.panelKey === panelKey &&
      page.isParametric &&
      (page.routePath.startsWith(normalizedPrefix) ||
        page.parentRoutePath === normalizedPrefix)
  );
}

export interface SidebarSectionGroup {
  section: string;
  pages: BlueprintPageEntry[];
}

export function getGroupedSidebarSections(
  panelKey: PanelKey,
  options: GetPagesOptions = {}
): SidebarSectionGroup[] {
  const pages = getPagesByPanel(panelKey, options);
  const groupMap = new Map<string, BlueprintPageEntry[]>();

  for (const page of pages) {
    const existing = groupMap.get(page.section);
    if (existing) {
      existing.push(page);
    } else {
      groupMap.set(page.section, [page]);
    }
  }

  return Array.from(groupMap.entries()).map(([section, sectionPages]) => ({
    section,
    pages: sectionPages,
  }));
}

export interface BreadcrumbItem {
  label: string;
  labelKey?: string;
  routePath: string | null;
  isCurrent: boolean;
}

export function getBreadcrumbs(actualPath: string): BreadcrumbItem[] {
  const clean = normalizePath(actualPath);
  const page = findBlueprintByPath(clean);
  const panel = page ? getPanelByKey(page.panelKey) : getPanelByPath(clean);

  if (!panel) {
    return [
      {
        label: clean,
        routePath: clean,
        isCurrent: true,
      },
    ];
  }

  const crumbs: BreadcrumbItem[] = [
    {
      label: panel.key,
      labelKey: panel.titleKey,
      routePath: panel.defaultRoute,
      isCurrent: !page,
    },
  ];

  if (!page) {
    return crumbs;
  }

  crumbs.push({
    label: page.section,
    routePath: page.parentRoutePath ?? null,
    isCurrent: false,
  });

  if (page.isParametric && page.parentRoutePath) {
    const parentPage = findBlueprintByPath(page.parentRoutePath);
    if (parentPage) {
      crumbs.push({
        label: parentPage.title,
        labelKey: parentPage.titleKey,
        routePath: parentPage.routePath,
        isCurrent: false,
      });
    }
  }

  crumbs.push({
    label: page.title,
    labelKey: page.titleKey,
    routePath: clean,
    isCurrent: true,
  });

  return crumbs;
}
