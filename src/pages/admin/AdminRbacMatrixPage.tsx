// FILE: src/pages/admin/AdminRbacMatrixPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Database,
  KeyRound,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  EmptyState,
  Input,
  Modal,
  Select,
  type SelectOption,
  Switch,
  Tabs,
  type TabItem,
  Textarea,
  toast,
} from '@/components/ui';
import {
  BLUEPRINT_PAGES,
  PANEL_DEFINITIONS,
  type PanelKey,
} from '@/lib/config/blueprint';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  AppError,
  matchRoutePattern,
  PERMISSION_CATALOG,
  PERMISSION_MODULE_GROUPS,
  rbacAdminService,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import {
  RBAC_SCOPES,
  ROLE_IDS,
  type RbacScope,
} from '@/lib/types/constants';
import type { RbacRoleDoc } from '@/lib/types/domains/identity';

type EditorTabKey = 'general' | 'routes' | 'permissions';

interface RoleEditorDraft {
  name: string;
  description: string;
  scope: RbacScope;
  hierarchyLevel: number;
  isActive: boolean;
  allowedPanels: string[];
  allowedRoutes: string[];
  permissions: Record<string, boolean>;
}

const KNOWN_PERMISSION_KEYS = new Set<string>(
  PERMISSION_CATALOG.map((item) => item.key)
);

function buildDraftFromRole(role: RbacRoleDoc): RoleEditorDraft {
  return {
    name: role.name,
    description: role.description ?? '',
    scope: role.scope,
    hierarchyLevel: role.hierarchyLevel,
    isActive: role.isActive,
    allowedPanels: [...role.allowedPanels],
    allowedRoutes: [...role.allowedRoutes],
    permissions: { ...role.permissions },
  };
}

function areDraftsEqual(
  a: RoleEditorDraft | null,
  b: RoleEditorDraft | null
): boolean {
  if (!a || !b) {
    return a === b;
  }
  if (
    a.name !== b.name ||
    a.description !== b.description ||
    a.scope !== b.scope ||
    a.hierarchyLevel !== b.hierarchyLevel ||
    a.isActive !== b.isActive
  ) {
    return false;
  }
  const panelsA = [...a.allowedPanels].sort().join(',');
  const panelsB = [...b.allowedPanels].sort().join(',');
  if (panelsA !== panelsB) {
    return false;
  }
  const routesA = [...a.allowedRoutes].sort().join(',');
  const routesB = [...b.allowedRoutes].sort().join(',');
  if (routesA !== routesB) {
    return false;
  }
  const permKeysA = Object.keys(a.permissions)
    .filter((k) => a.permissions[k])
    .sort()
    .join(',');
  const permKeysB = Object.keys(b.permissions)
    .filter((k) => b.permissions[k])
    .sort()
    .join(',');
  return permKeysA === permKeysB;
}

function getScopeTone(scope: RbacScope): BadgeTone {
  if (scope === RBAC_SCOPES.GLOBAL) {
    return 'accent';
  }
  if (scope === RBAC_SCOPES.ORGANIZATION) {
    return 'info';
  }
  return 'neutral';
}

export default function AdminRbacMatrixPage({ page }: PageComponentProps) {
  const { t, formatNumber, formatDateTime } = useI18nStore();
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

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<AppError | unknown | null>(null);

  const [roles, setRoles] = useState<RbacRoleDoc[]>([]);
  const [roleCounts, setRoleCounts] = useState<Record<string, number>>({});
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [draft, setDraft] = useState<RoleEditorDraft | null>(null);
  const [activeEditorTab, setActiveEditorTab] =
    useState<EditorTabKey>('general');

  // Filtreler
  const [routeSearchQuery, setRouteSearchQuery] = useState<string>('');
  const [permissionSearchQuery, setPermissionSearchQuery] =
    useState<string>('');
  const [customPermInput, setCustomPermInput] = useState<string>('');

  // Kaydetme ve Modallar
  const [isSaveConfirmOpen, setIsSaveConfirmOpen] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [isCreatingRole, setIsCreatingRole] = useState<boolean>(false);
  const [isSeedingDefaults, setIsSeedingDefaults] = useState<boolean>(false);
  const [newRoleSlug, setNewRoleSlug] = useState<string>('');
  const [newRoleName, setNewRoleName] = useState<string>('');
  const [newRoleDesc, setNewRoleDesc] = useState<string>('');
  const [newRoleScope, setNewRoleScope] = useState<RbacScope>(
    RBAC_SCOPES.ORGANIZATION
  );
  const [newRoleHierarchy, setNewRoleHierarchy] = useState<string>('45');

  const loadRbacData = useCallback(async (preferredRoleId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const loadedRoles = await rbacAdminService.listRoles();
      setRoles(loadedRoles);

      if (loadedRoles.length > 0) {
        const counts = await rbacAdminService.getRoleDistributionCounts(
          loadedRoles.map((r) => r.id)
        );
        setRoleCounts(counts);

        const targetRole =
          loadedRoles.find((r) => r.id === preferredRoleId) ?? loadedRoles[0];
        if (targetRole) {
          setSelectedRoleId(targetRole.id);
          setDraft(buildDraftFromRole(targetRole));
        }
      } else {
        setRoleCounts({});
        setSelectedRoleId(null);
        setDraft(null);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!accessDecision.allowed) {
      setLoading(false);
      return;
    }
    void loadRbacData();
  }, [accessDecision.allowed, loadRbacData]);

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) ?? null,
    [roles, selectedRoleId]
  );

  const baselineDraft = useMemo(
    () => (selectedRole ? buildDraftFromRole(selectedRole) : null),
    [selectedRole]
  );

  const isDirty = useMemo(
    () => !areDraftsEqual(baselineDraft, draft),
    [baselineDraft, draft]
  );

  const handleSelectRole = (role: RbacRoleDoc): void => {
    setSelectedRoleId(role.id);
    setDraft(buildDraftFromRole(role));
    setRouteSearchQuery('');
    setPermissionSearchQuery('');
  };

  const handleDiscardChanges = (): void => {
    if (selectedRole) {
      setDraft(buildDraftFromRole(selectedRole));
    }
  };

  const isSuperAdminSelected = selectedRole?.id === ROLE_IDS.SUPER_ADMIN;

  const handleToggleWildcardPanel = (enabled: boolean): void => {
    if (!draft) return;
    if (enabled) {
      setDraft({
        ...draft,
        allowedPanels: Array.from(new Set(['*', ...draft.allowedPanels])),
      });
    } else {
      const filtered = draft.allowedPanels.filter((p) => p !== '*');
      if (isSuperAdminSelected && !filtered.includes('admin')) {
        filtered.push('admin');
      }
      setDraft({
        ...draft,
        allowedPanels: filtered,
      });
    }
  };

  const handleTogglePanel = (panelKey: PanelKey): void => {
    if (!draft) return;
    if (isSuperAdminSelected && panelKey === 'admin' && draft.allowedPanels.includes('admin') && !draft.allowedPanels.includes('*')) {
      toast.warning(t('adminRbac.superAdminLockHint'));
      return;
    }
    const exists = draft.allowedPanels.includes(panelKey);
    const nextPanels = exists
      ? draft.allowedPanels.filter((p) => p !== panelKey)
      : [...draft.allowedPanels, panelKey];
    setDraft({
      ...draft,
      allowedPanels: nextPanels,
    });
  };

  const handleToggleAllRoutesWildcard = (enabled: boolean): void => {
    if (!draft) return;
    if (enabled) {
      setDraft({
        ...draft,
        allowedRoutes: Array.from(new Set(['*', ...draft.allowedRoutes])),
      });
    } else {
      const next = draft.allowedRoutes.filter((r) => r !== '*');
      if (isSuperAdminSelected) {
        if (!next.some((r) => matchRoutePattern(r, '/yonetici/rbac-yetkiler'))) {
          next.push('/yonetici/rbac-yetkiler');
        }
        if (!next.some((r) => matchRoutePattern(r, '/yonetici/sistem-ayarlari'))) {
          next.push('/yonetici/sistem-ayarlari');
        }
      }
      setDraft({
        ...draft,
        allowedRoutes: next,
      });
    }
  };

  const handleTogglePanelWildcardRoute = (basePath: string): void => {
    if (!draft) return;
    const wildcard = `${basePath}/*`;
    const hasWildcard = draft.allowedRoutes.includes(wildcard);
    let nextRoutes: string[];

    if (hasWildcard) {
      nextRoutes = draft.allowedRoutes.filter((r) => r !== wildcard);
      if (isSuperAdminSelected && basePath === '/yonetici') {
        if (
          !nextRoutes.some((r) =>
            matchRoutePattern(r, '/yonetici/rbac-yetkiler')
          )
        ) {
          nextRoutes.push('/yonetici/rbac-yetkiler');
        }
        if (
          !nextRoutes.some((r) =>
            matchRoutePattern(r, '/yonetici/sistem-ayarlari')
          )
        ) {
          nextRoutes.push('/yonetici/sistem-ayarlari');
        }
      }
    } else {
      nextRoutes = [...draft.allowedRoutes, wildcard];
    }

    setDraft({
      ...draft,
      allowedRoutes: nextRoutes,
    });
  };

  const handleSelectAllPanelRoutes = (
    panelRoutes: readonly string[],
    select: boolean
  ): void => {
    if (!draft) return;
    const panelRouteSet = new Set(panelRoutes);
    if (select) {
      setDraft({
        ...draft,
        allowedRoutes: Array.from(
          new Set([...draft.allowedRoutes, ...panelRoutes])
        ),
      });
    } else {
      const next = draft.allowedRoutes.filter((r) => !panelRouteSet.has(r));
      if (isSuperAdminSelected) {
        if (!next.some((r) => matchRoutePattern(r, '/yonetici/rbac-yetkiler'))) {
          next.push('/yonetici/rbac-yetkiler');
        }
        if (!next.some((r) => matchRoutePattern(r, '/yonetici/sistem-ayarlari'))) {
          next.push('/yonetici/sistem-ayarlari');
        }
      }
      setDraft({
        ...draft,
        allowedRoutes: next,
      });
    }
  };

  const handleToggleSingleRoute = (routePath: string): void => {
    if (!draft) return;
    if (
      isSuperAdminSelected &&
      (routePath === '/yonetici/rbac-yetkiler' ||
        routePath === '/yonetici/sistem-ayarlari') &&
      draft.allowedRoutes.includes(routePath) &&
      !draft.allowedRoutes.includes('*') &&
      !draft.allowedRoutes.includes('/yonetici/*')
    ) {
      toast.warning(t('adminRbac.protectedRouteWarning'));
      return;
    }

    const exists = draft.allowedRoutes.includes(routePath);
    setDraft({
      ...draft,
      allowedRoutes: exists
        ? draft.allowedRoutes.filter((r) => r !== routePath)
        : [...draft.allowedRoutes, routePath],
    });
  };

  const handleTogglePermission = (permKey: string, enabled: boolean): void => {
    if (!draft) return;
    const nextPermissions = { ...draft.permissions };
    if (enabled) {
      nextPermissions[permKey] = true;
    } else {
      delete nextPermissions[permKey];
    }
    setDraft({
      ...draft,
      permissions: nextPermissions,
    });
  };

  const handleAddCustomPermission = (): void => {
    if (!draft) return;
    const cleanKey = customPermInput.trim();
    if (!cleanKey) {
      return;
    }
    setDraft({
      ...draft,
      permissions: {
        ...draft.permissions,
        [cleanKey]: true,
      },
    });
    setCustomPermInput('');
  };

  const handleSaveMatrix = async (): Promise<void> => {
    if (!selectedRole || !draft) {
      return;
    }
    setIsSaving(true);
    try {
      const updated = await rbacAdminService.updateRoleMatrix(selectedRole.id, {
        name: draft.name,
        description: draft.description || null,
        scope: draft.scope,
        hierarchyLevel: Number(draft.hierarchyLevel),
        isActive: draft.isActive,
        allowedPanels: draft.allowedPanels,
        allowedRoutes: draft.allowedRoutes,
        permissions: draft.permissions,
      });

      setRoles((prev) =>
        prev.map((r) => (r.id === updated.id ? updated : r))
      );
      setDraft(buildDraftFromRole(updated));
      setIsSaveConfirmOpen(false);
      toast.success(
        t('adminRbac.saveSuccessToast', {
          roleName: updated.name,
          version: updated.version,
        })
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateCustomRole = async (): Promise<void> => {
    if (!newRoleSlug.trim() || !newRoleName.trim()) {
      toast.warning(t('adminRbac.createValidationRequired'));
      return;
    }
    setIsCreatingRole(true);
    try {
      const created = await rbacAdminService.createCustomRole({
        id: newRoleSlug,
        name: newRoleName,
        description: newRoleDesc || null,
        scope: newRoleScope,
        hierarchyLevel: Number(newRoleHierarchy) || 40,
        allowedPanels: ['institution'],
        allowedRoutes: ['/kurum/ozet'],
        permissions: {},
      });

      toast.success(
        t('adminRbac.createRoleSuccessToast', { roleName: created.name })
      );
      setIsCreateModalOpen(false);
      setNewRoleSlug('');
      setNewRoleName('');
      setNewRoleDesc('');
      setNewRoleHierarchy('45');
      await loadRbacData(created.id);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsCreatingRole(false);
    }
  };

  const handleSeedDefaultRoles = async (): Promise<void> => {
    setIsSeedingDefaults(true);
    try {
      const result = await rbacAdminService.seedDefaultSystemRoles();
      if (result.createdCount === 0) {
        toast.info(t('adminRbac.seedDefaultRolesAlreadySyncedToast'));
      } else {
        toast.success(
          t('adminRbac.seedDefaultRolesSuccessToast', {
            created: result.createdCount,
            skipped: result.skippedCount,
          })
        );
      }
      await loadRbacData(selectedRoleId ?? ROLE_IDS.SUPER_ADMIN);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSeedingDefaults(false);
    }
  };

  const hasMissingSystemRoles = useMemo(() => {
    const loadedIds = new Set<string>(roles.map((r) => r.id));
    return Object.values(ROLE_IDS).some((roleId) => !loadedIds.has(roleId));
  }, [roles]);

  const activeRolesCount = useMemo(
    () => roles.filter((r) => r.isActive).length,
    [roles]
  );

  const totalAssignedUsers = useMemo(
    () => Object.values(roleCounts).reduce((sum, cnt) => sum + cnt, 0),
    [roleCounts]
  );

  const topDistributedRoles = useMemo(
    () =>
      [...roles]
        .sort((a, b) => (roleCounts[b.id] ?? 0) - (roleCounts[a.id] ?? 0))
        .slice(0, 3),
    [roleCounts, roles]
  );

  const scopeOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: RBAC_SCOPES.GLOBAL, label: t('adminRbac.scopeGlobal') },
      {
        value: RBAC_SCOPES.ORGANIZATION,
        label: t('adminRbac.scopeOrganization'),
      },
      {
        value: RBAC_SCOPES.INDEPENDENT,
        label: t('adminRbac.scopeIndependent'),
      },
    ],
    [t]
  );

  const editorTabs: ReadonlyArray<TabItem<EditorTabKey>> = useMemo(
    () => [
      {
        key: 'general',
        label: t('adminRbac.tabGeneralPanels'),
        icon: <Layers className="h-4 w-4" />,
        badgeCount: draft?.allowedPanels.length ?? 0,
      },
      {
        key: 'routes',
        label: t('adminRbac.tabRoutesMap'),
        icon: <KeyRound className="h-4 w-4" />,
        badgeCount: draft?.allowedRoutes.length ?? 0,
      },
      {
        key: 'permissions',
        label: t('adminRbac.tabPermissions'),
        icon: <ShieldCheck className="h-4 w-4" />,
        badgeCount: draft
          ? Object.values(draft.permissions).filter(Boolean).length
          : 0,
      },
    ],
    [draft, t]
  );

  const groupedBlueprintByPanel = useMemo(() => {
    const cleanQ = routeSearchQuery.trim().toLowerCase();
    return PANEL_DEFINITIONS.map((panel) => {
      const panelPages = BLUEPRINT_PAGES.filter((bp) => {
        if (bp.panelKey !== panel.key) return false;
        if (!cleanQ) return true;
        return (
          bp.title.toLowerCase().includes(cleanQ) ||
          bp.routePath.toLowerCase().includes(cleanQ)
        );
      });
      return {
        panel,
        pages: panelPages,
      };
    }).filter((group) => group.pages.length > 0);
  }, [routeSearchQuery]);

  const filteredPermissionGroups = useMemo(() => {
    const cleanQ = permissionSearchQuery.trim().toLowerCase();
    return PERMISSION_MODULE_GROUPS.map((group) => {
      const items = PERMISSION_CATALOG.filter((item) => {
        if (item.moduleKey !== group.key) return false;
        if (!cleanQ) return true;
        return (
          item.key.toLowerCase().includes(cleanQ) ||
          item.label.toLowerCase().includes(cleanQ) ||
          item.description.toLowerCase().includes(cleanQ)
        );
      });
      return {
        group,
        items,
      };
    }).filter((g) => g.items.length > 0);
  }, [permissionSearchQuery]);

  const customPermissionKeys = useMemo(() => {
    if (!draft) return [];
    const cleanQ = permissionSearchQuery.trim().toLowerCase();
    return Object.keys(draft.permissions).filter((key) => {
      if (KNOWN_PERMISSION_KEYS.has(key)) return false;
      if (!draft.permissions[key]) return false;
      if (!cleanQ) return true;
      return key.toLowerCase().includes(cleanQ);
    });
  }, [draft, permissionSearchQuery]);

  return (
    <>
      <DataStateBoundary
        loading={loading}
        error={error}
        accessDecision={accessDecision}
        isEmpty={false}
        skeletonVariant="kpi"
        onRetry={() => void loadRbacData(selectedRoleId ?? undefined)}
      >
        <div className="space-y-[var(--space-6)]">
          {/* Başlık & Üst Eylemler */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tracking-tight">
                {t('adminRbac.pageTitle')}
              </h1>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                {t('adminRbac.pageSubtitle')}
              </p>
            </div>
            <div className="flex items-center flex-wrap gap-2.5">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<RefreshCw className="h-4 w-4" />}
                onClick={() => void loadRbacData(selectedRoleId ?? undefined)}
              >
                {t('common.refresh')}
              </Button>
              {hasMissingSystemRoles && (
                <Button
                  variant="secondary"
                  size="sm"
                  isSubmitting={isSeedingDefaults}
                  leftIcon={<Database className="h-4 w-4" />}
                  onClick={() => void handleSeedDefaultRoles()}
                >
                  {t('adminRbac.seedDefaultRolesCta')}
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setIsCreateModalOpen(true)}
              >
                {t('adminRbac.addCustomRoleCta')}
              </Button>
            </div>
          </div>

          {roles.length === 0 ? (
            <div className="space-y-4">
              <EmptyState
                title={t('adminRbac.rolesEmptyTitle')}
                description={t('adminRbac.rolesEmptyDescription')}
                actionLabel={t('adminRbac.addCustomRoleCta')}
                onAction={() => setIsCreateModalOpen(true)}
              />
              <div className="flex justify-center">
                <Button
                  variant="secondary"
                  size="md"
                  isSubmitting={isSeedingDefaults}
                  leftIcon={<Database className="h-4 w-4" />}
                  onClick={() => void handleSeedDefaultRoles()}
                >
                  {t('adminRbac.seedDefaultRolesCta')}
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Üst 3 KPI Kartı */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-[var(--space-4)]">
          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminRbac.kpiActiveRolesLabel')}
                </span>
                <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] tabular-nums">
                  {t('adminRbac.kpiActiveRolesValue', {
                    active: activeRolesCount,
                    total: roles.length,
                  })}
                </p>
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                <KeyRound className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2 min-w-0">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminRbac.kpiMembershipDistLabel')}
                </span>
                <p className="text-[length:var(--text-lg)] font-bold text-[var(--text-primary)] tabular-nums">
                  {t('adminRbac.kpiMembershipTotalUsers', {
                    count: formatNumber(totalAssignedUsers),
                  })}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {topDistributedRoles.map((r) => (
                    <span
                      key={r.id}
                      className="text-[length:var(--text-xs)] text-[var(--text-secondary)]"
                    >
                      {r.name}: {formatNumber(roleCounts[r.id] ?? 0)}
                    </span>
                  ))}
                </div>
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-info-soft)] text-[var(--status-info)] flex items-center justify-center shrink-0">
                <Users className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminRbac.kpiSelectedVersionLabel')}
                </span>
                <div className="flex items-center gap-2">
                  <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] font-mono tabular-nums">
                    {selectedRole
                      ? t('adminRbac.kpiVersionBadge', {
                          version: selectedRole.version,
                        })
                      : '—'}
                  </p>
                  {selectedRole?.isSystemRole && (
                    <Badge tone="neutral" size="sm">
                      <Lock className="h-3 w-3 mr-1 inline" />
                      {t('adminRbac.systemRoleBadge')}
                    </Badge>
                  )}
                </div>
                {selectedRole && (
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
                    {t('adminRbac.kpiLastUpdated', {
                      date: formatDateTime(selectedRole.updatedAt),
                    })}
                  </p>
                )}
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-success-soft)] text-[var(--status-success)] flex items-center justify-center shrink-0">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>
        </div>

        {/* İki Sütunlu Master-Detail Alanı */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-[var(--space-6)] items-start">
          {/* Sol: Rol Listesi & Dağılımı */}
          <div className="lg:col-span-4">
            <Card
              variant="default"
              padding="none"
              header={
                <div className="space-y-0.5">
                  <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                    {t('adminRbac.rolesListTitle')}
                  </h2>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                    {t('adminRbac.rolesListSubtitle')}
                  </p>
                </div>
              }
            >
              <div className="divide-y divide-[var(--border-subtle)] max-h-[680px] overflow-y-auto">
                {roles.map((role) => {
                  const isSelected = role.id === selectedRoleId;
                  const memberCount = roleCounts[role.id] ?? 0;

                  return (
                    <button
                      key={role.id}
                      type="button"
                      onClick={() => handleSelectRole(role)}
                      className={`w-full text-left px-[var(--space-4)] py-[var(--space-3)] transition-colors flex flex-col gap-2 cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--accent-primary-soft)]'
                          : 'hover:bg-[var(--bg-surface-hover)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-[length:var(--text-sm)] text-[var(--text-primary)] truncate">
                              {role.name}
                            </span>
                            {role.isSystemRole && (
                              <Lock
                                className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
                            {role.id}
                          </code>
                        </div>
                        <Badge
                          tone={role.isActive ? 'success' : 'neutral'}
                          size="sm"
                        >
                          {role.isActive
                            ? t('common.active')
                            : t('common.passive')}
                        </Badge>
                      </div>

                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5">
                          <Badge tone={getScopeTone(role.scope)} size="sm">
                            {role.scope}
                          </Badge>
                          <Badge tone="neutral" size="sm">
                            {t('adminRbac.hierarchyBadge', {
                              level: role.hierarchyLevel,
                            })}
                          </Badge>
                        </div>
                        <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-secondary)]">
                          {t('adminRbac.activeMembersCount', {
                            count: formatNumber(memberCount),
                          })}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>
          </div>

          {/* Sağ: Seçili Rol Düzenleyici */}
          <div className="lg:col-span-8 space-y-[var(--space-4)]">
            {selectedRole && draft ? (
              <>
                {/* Kirli Form Uyarı Şeridi */}
                {isDirty && (
                  <div className="rounded-[var(--radius-lg)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] px-[var(--space-4)] py-[var(--space-3)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="h-5 w-5 text-[var(--status-warning)] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                          {t('adminRbac.dirtyBannerTitle')}
                        </p>
                        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                          {t('adminRbac.dirtyBannerSubtitle')}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                        onClick={handleDiscardChanges}
                      >
                        {t('adminRbac.discardChangesCta')}
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        leftIcon={<Save className="h-3.5 w-3.5" />}
                        onClick={() => setIsSaveConfirmOpen(true)}
                      >
                        {t('adminRbac.saveMatrixCta')}
                      </Button>
                    </div>
                  </div>
                )}

                <Card
                  variant="default"
                  header={
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                            {selectedRole.name}
                          </h2>
                          <Badge tone="accent" size="sm">
                            {t('adminRbac.kpiVersionBadge', {
                              version: selectedRole.version,
                            })}
                          </Badge>
                        </div>
                        <p className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
                          rbac_roles/{selectedRole.id}
                        </p>
                      </div>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!isDirty}
                        leftIcon={<Save className="h-4 w-4" />}
                        onClick={() => setIsSaveConfirmOpen(true)}
                      >
                        {t('adminRbac.saveMatrixCta')}
                      </Button>
                    </div>
                  }
                >
                  <div className="space-y-[var(--space-5)]">
                    <Tabs
                      items={editorTabs}
                      activeKey={activeEditorTab}
                      onChange={setActiveEditorTab}
                    />

                    {/* Sekme 1: Genel & Panel Erişimi */}
                    {activeEditorTab === 'general' && (
                      <div className="space-y-5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <Input
                            label={t('adminRbac.fieldRoleNameLabel')}
                            value={draft.name}
                            onChange={(e) =>
                              setDraft({ ...draft, name: e.target.value })
                            }
                          />

                          <Select
                            label={t('adminRbac.fieldRoleScopeLabel')}
                            options={scopeOptions}
                            value={draft.scope}
                            disabled={selectedRole.isSystemRole}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                scope: e.target.value as RbacScope,
                              })
                            }
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                          <Input
                            label={t('adminRbac.fieldHierarchyLabel')}
                            type="number"
                            min={1}
                            max={100}
                            value={String(draft.hierarchyLevel)}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                hierarchyLevel: Number(e.target.value) || 1,
                              })
                            }
                          />

                          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
                            <Switch
                              checked={draft.isActive}
                              disabled={isSuperAdminSelected}
                              onChange={(nextVal) =>
                                setDraft({ ...draft, isActive: nextVal })
                              }
                              label={t('adminRbac.fieldIsActiveLabel')}
                              description={
                                isSuperAdminSelected
                                  ? t('adminRbac.superAdminLockHint')
                                  : t('adminRbac.fieldIsActiveDesc')
                              }
                            />
                          </div>
                        </div>

                        <Textarea
                          label={t('adminRbac.fieldRoleDescLabel')}
                          rows={2}
                          maxLength={400}
                          value={draft.description}
                          onChange={(e) =>
                            setDraft({ ...draft, description: e.target.value })
                          }
                        />

                        <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
                          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                            <div>
                              <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                                {t('adminRbac.allowedPanelsTitle')}
                              </h3>
                              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                                {t('adminRbac.allowedPanelsSubtitle')}
                              </p>
                            </div>
                          </div>

                          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
                            <Switch
                              checked={draft.allowedPanels.includes('*')}
                              onChange={handleToggleWildcardPanel}
                              label={t('adminRbac.wildcardAllPanelsLabel')}
                              description={t('adminRbac.wildcardAllPanelsDesc')}
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {PANEL_DEFINITIONS.map((panel) => {
                              const hasWildcard =
                                draft.allowedPanels.includes('*');
                              const isChecked =
                                hasWildcard ||
                                draft.allowedPanels.includes(panel.key);

                              return (
                                <button
                                  key={panel.key}
                                  type="button"
                                  onClick={() => handleTogglePanel(panel.key)}
                                  className={`p-3 rounded-[var(--radius-md)] border text-left transition-colors flex items-start justify-between gap-2 cursor-pointer ${
                                    isChecked
                                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                                      {t(panel.titleKey)}
                                    </p>
                                    <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
                                      {panel.basePath}
                                    </code>
                                  </div>
                                  <span
                                    className={`h-5 w-5 rounded-[var(--radius-xs)] flex items-center justify-center shrink-0 border ${
                                      isChecked
                                        ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                                        : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                                    }`}
                                  >
                                    {isChecked && (
                                      <Check
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Sekme 2: Rota Erişim Haritası (126 Blueprint Sayfası) */}
                    {activeEditorTab === 'routes' && (
                      <div className="space-y-4">
                        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
                          <Switch
                            checked={draft.allowedRoutes.includes('*')}
                            onChange={handleToggleAllRoutesWildcard}
                            label={t('adminRbac.routesWildcardAllLabel')}
                          />
                        </div>

                        <Input
                          value={routeSearchQuery}
                          onChange={(e) => setRouteSearchQuery(e.target.value)}
                          placeholder={t('adminRbac.routesSearchPlaceholder')}
                          leftAddon={<Search className="h-4 w-4" />}
                        />

                        <div className="space-y-4 max-h-[540px] overflow-y-auto pr-1">
                          {groupedBlueprintByPanel.map(({ panel, pages }) => {
                            const panelWildcard = `${panel.basePath}/*`;
                            const hasPanelWildcard =
                              draft.allowedRoutes.includes('*') ||
                              draft.allowedRoutes.includes(panelWildcard);

                            return (
                              <div
                                key={panel.key}
                                className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden"
                              >
                                <div className="px-4 py-3 bg-[var(--bg-surface-elevated)] border-b border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                                      {t(panel.titleKey)}
                                    </span>
                                    <Badge tone="neutral" size="sm">
                                      {pages.length}
                                    </Badge>
                                  </div>

                                  <div className="flex items-center flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleTogglePanelWildcardRoute(
                                          panel.basePath
                                        )
                                      }
                                      className={`px-2.5 py-1 rounded-[var(--radius-xs)] text-[length:var(--text-xs)] font-mono border cursor-pointer transition-colors ${
                                        draft.allowedRoutes.includes(
                                          panelWildcard
                                        )
                                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                                      }`}
                                    >
                                      {t('adminRbac.panelWildcardLabel', {
                                        pattern: panelWildcard,
                                      })}
                                    </button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() =>
                                        handleSelectAllPanelRoutes(
                                          pages.map((p) => p.routePath),
                                          true
                                        )
                                      }
                                    >
                                      {t('adminRbac.selectAllPanelRoutes')}
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() =>
                                        handleSelectAllPanelRoutes(
                                          pages.map((p) => p.routePath),
                                          false
                                        )
                                      }
                                    >
                                      {t('adminRbac.clearAllPanelRoutes')}
                                    </Button>
                                  </div>
                                </div>

                                <div className="divide-y divide-[var(--border-subtle)]">
                                  {pages.map((bp) => {
                                    const isDirect =
                                      draft.allowedRoutes.includes(
                                        bp.routePath
                                      );
                                    const isCovered =
                                      hasPanelWildcard || isDirect;
                                    const isProtectedRoute =
                                      isSuperAdminSelected &&
                                      (bp.routePath ===
                                        '/yonetici/rbac-yetkiler' ||
                                        bp.routePath ===
                                          '/yonetici/sistem-ayarlari');

                                    return (
                                      <div
                                        key={bp.id}
                                        className="px-4 py-2.5 flex items-center justify-between gap-3"
                                      >
                                        <div className="min-w-0">
                                          <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] truncate">
                                            {bp.title}
                                          </p>
                                          <div className="flex items-center gap-2 flex-wrap">
                                            <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
                                              {bp.routePath}
                                            </code>
                                            {isProtectedRoute && (
                                              <span className="text-[length:var(--text-xs)] text-[var(--status-warning)]">
                                                {t(
                                                  'adminRbac.protectedRouteWarning'
                                                )}
                                              </span>
                                            )}
                                          </div>
                                        </div>

                                        <Switch
                                          checked={isCovered}
                                          disabled={hasPanelWildcard}
                                          onChange={() =>
                                            handleToggleSingleRoute(
                                              bp.routePath
                                            )
                                          }
                                        />
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Sekme 3: İnce Taneli İzin Matrisi */}
                    {activeEditorTab === 'permissions' && (
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <Input
                            value={permissionSearchQuery}
                            onChange={(e) =>
                              setPermissionSearchQuery(e.target.value)
                            }
                            placeholder={t(
                              'adminRbac.permissionsSearchPlaceholder'
                            )}
                            leftAddon={<Search className="h-4 w-4" />}
                          />

                          <div className="flex items-end gap-2">
                            <div className="flex-1">
                              <Input
                                value={customPermInput}
                                onChange={(e) =>
                                  setCustomPermInput(e.target.value)
                                }
                                placeholder={t(
                                  'adminRbac.addCustomPermissionPlaceholder'
                                )}
                              />
                            </div>
                            <Button
                              variant="secondary"
                              size="md"
                              leftIcon={<Plus className="h-4 w-4" />}
                              onClick={handleAddCustomPermission}
                            >
                              {t('adminRbac.addCustomPermissionCta')}
                            </Button>
                          </div>
                        </div>

                        {customPermissionKeys.length > 0 && (
                          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-2.5">
                            <h4 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                              {t('adminRbac.customPermissionsGroupTitle')}
                            </h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              {customPermissionKeys.map((permKey) => (
                                <div
                                  key={permKey}
                                  className="px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                                >
                                  <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-primary)] truncate">
                                    {permKey}
                                  </code>
                                  <Switch
                                    checked={Boolean(draft.permissions[permKey])}
                                    onChange={(nextVal) =>
                                      handleTogglePermission(permKey, nextVal)
                                    }
                                  />
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="space-y-4 max-h-[520px] overflow-y-auto pr-1">
                          {filteredPermissionGroups.map(({ group, items }) => (
                            <div
                              key={group.key}
                              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden"
                            >
                              <div className="px-4 py-2.5 bg-[var(--bg-surface-elevated)] border-b border-[var(--border-subtle)]">
                                <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                                  {group.label}
                                </h4>
                              </div>
                              <div className="divide-y divide-[var(--border-subtle)]">
                                {items.map((item) => (
                                  <div
                                    key={item.key}
                                    className="px-4 py-3 flex items-start justify-between gap-3"
                                  >
                                    <div className="space-y-0.5 min-w-0">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                                          {item.label}
                                        </span>
                                        <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
                                          {item.key}
                                        </code>
                                      </div>
                                      <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                                        {item.description}
                                      </p>
                                    </div>
                                    <Switch
                                      checked={Boolean(
                                        draft.permissions[item.key]
                                      )}
                                      onChange={(nextVal) =>
                                        handleTogglePermission(
                                          item.key,
                                          nextVal
                                        )
                                      }
                                    />
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </Card>
              </>
            ) : (
              <EmptyState
                title={t('adminRbac.rolesEmptyTitle')}
                description={t('adminRbac.rolesEmptyDescription')}
                actionLabel={t('adminRbac.addCustomRoleCta')}
                onAction={() => setIsCreateModalOpen(true)}
              />
            )}
          </div>
        </div>
            </>
          )}
        </div>
      </DataStateBoundary>

      {/* Kaydetme Onay Modalı */}
      <ConfirmModal
        open={isSaveConfirmOpen}
        onClose={() => setIsSaveConfirmOpen(false)}
        onConfirm={handleSaveMatrix}
        title={t('adminRbac.confirmSaveTitle')}
        description={t('adminRbac.confirmSaveDescription', {
          roleName: selectedRole?.name ?? '',
          nextVersion: (selectedRole?.version ?? 0) + 1,
        })}
        confirmLabel={t('adminRbac.saveMatrixCta')}
        tone="primary"
        isSubmitting={isSaving}
      />

      {/* Özel Rol Oluşturma Modalı */}
      <Modal
        open={isCreateModalOpen}
        onClose={() => {
          if (!isCreatingRole) {
            setIsCreateModalOpen(false);
          }
        }}
        title={t('adminRbac.createModalTitle')}
        description={t('adminRbac.createModalDescription')}
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isCreatingRole}
              onClick={() => setIsCreateModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={isCreatingRole}
              onClick={() => void handleCreateCustomRole()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('adminRbac.fieldRoleSlugLabel')}
            required
            value={newRoleSlug}
            onChange={(e) => setNewRoleSlug(e.target.value)}
            placeholder={t('adminRbac.fieldRoleSlugPlaceholder')}
          />
          <Input
            label={t('adminRbac.fieldRoleNameLabel')}
            required
            value={newRoleName}
            onChange={(e) => setNewRoleName(e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label={t('adminRbac.fieldRoleScopeLabel')}
              options={scopeOptions}
              value={newRoleScope}
              onChange={(e) => setNewRoleScope(e.target.value as RbacScope)}
            />
            <Input
              label={t('adminRbac.fieldHierarchyLabel')}
              type="number"
              min={1}
              max={99}
              value={newRoleHierarchy}
              onChange={(e) => setNewRoleHierarchy(e.target.value)}
            />
          </div>
          <Textarea
            label={t('adminRbac.fieldRoleDescLabel')}
            rows={3}
            maxLength={400}
            value={newRoleDesc}
            onChange={(e) => setNewRoleDesc(e.target.value)}
          />
        </div>
      </Modal>
    </>
  );
}
