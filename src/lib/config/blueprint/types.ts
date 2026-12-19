// FILE: src/lib/config/blueprint/types.ts
import type { RoleId } from '@/lib/types/constants';
import type { OrgEnabledModules } from '@/lib/types/domains/identity';
import type {
  RootCollectionName,
  SubcollectionName,
} from '@/lib/types/schema';

export type PanelKey =
  | 'student'
  | 'coach'
  | 'parent'
  | 'private_tutor'
  | 'institution'
  | 'library'
  | 'store'
  | 'publisher'
  | 'turnstile'
  | 'hq'
  | 'admin'
  | 'demo';

export interface PanelDefinition {
  key: PanelKey;
  id: PanelKey;
  titleKey: string;
  defaultRoute: string;
  basePath: string;
  defaultRoleId: RoleId;
  iconName: string;
  isAnchorPanel: boolean;
}

export type BlueprintCollectionName = RootCollectionName | SubcollectionName;

export interface BlueprintPageEntry {
  id: string;
  panelKey: PanelKey;
  pageKey: string;
  category: string;
  section: string;
  title: string;
  titleKey: string;
  routePath: string;
  isParametric: boolean;
  parentRoutePath?: string;
  connectedCollections: BlueprintCollectionName[];
  directFields: string[];
  computedValues: string[];
  conditionalRules: string[];
  requiredPermissions: string[];
  requiredModule?: keyof OrgEnabledModules;
  lockableFeatureKey?: string;
  ragSummary: string;
  iconName: string;
}

export interface BlueprintPageInput {
  panelKey: PanelKey;
  pageKey: string;
  category: string;
  section: string;
  title: string;
  routePath: string;
  isParametric?: boolean;
  parentRoutePath?: string;
  connectedCollections: BlueprintCollectionName[];
  directFields: string[];
  computedValues: string[];
  conditionalRules: string[];
  requiredPermissions?: string[];
  requiredModule?: keyof OrgEnabledModules;
  lockableFeatureKey?: string;
  ragSummary: string;
  iconName: string;
}

export function defineBlueprintPage(
  input: BlueprintPageInput
): BlueprintPageEntry {
  return {
    id: `${input.panelKey}_${input.pageKey}`,
    panelKey: input.panelKey,
    pageKey: input.pageKey,
    category: input.category,
    section: input.section,
    title: input.title,
    titleKey: `blueprint.pages.${input.panelKey}_${input.pageKey}`,
    routePath: input.routePath,
    isParametric: Boolean(
      input.isParametric ?? input.routePath.includes(':')
    ),
    parentRoutePath: input.parentRoutePath,
    connectedCollections: input.connectedCollections,
    directFields: input.directFields,
    computedValues: input.computedValues,
    conditionalRules: input.conditionalRules,
    requiredPermissions: input.requiredPermissions ?? [],
    requiredModule: input.requiredModule,
    lockableFeatureKey: input.lockableFeatureKey,
    ragSummary: input.ragSummary,
    iconName: input.iconName,
  };
}
