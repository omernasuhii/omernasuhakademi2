// FILE: src/pages/admin/rbac/StaffRolesPermissionsTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  Switch,
  toast,
} from '@/components/ui';
import { firestoreService } from '@/lib/services/firestore.service';
import { callUpdateStaffRolePermissions } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { rbacStore } from '@/lib/stores/rbac.store';
import {
  DEFAULT_STAFF_ROLE_PERMISSIONS,
  normalizePermissionsToArray,
  STAFF_PERMISSION_GROUPS,
  STAFF_ROLE_CATALOG,
  STAFF_ROLE_IDS,
  type StaffRoleId,
  type StaffRoleScope,
} from '@/lib/utils/rbac-policy';

interface LoadedStaffRoleState {
  roleId: StaffRoleId;
  permissions: string[];
  version: number;
  isActive: boolean;
}

function arePermissionListsEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((item, idx) => item === sb[idx]);
}

export function StaffRolesPermissionsTab() {
  const { t } = useI18nStore();

  const [scopeFilter, setScopeFilter] = useState<StaffRoleScope>('hq');
  const [selectedRoleId, setSelectedRoleId] = useState<StaffRoleId>(
    STAFF_ROLE_IDS.HQ_ADMIN
  );
  const [roleStates, setRoleStates] = useState<
    Record<StaffRoleId, LoadedStaffRoleState>
  >(() => {
    const initial = {} as Record<StaffRoleId, LoadedStaffRoleState>;
    for (const role of STAFF_ROLE_CATALOG) {
      initial[role.roleId] = {
        roleId: role.roleId,
        permissions: [...DEFAULT_STAFF_ROLE_PERMISSIONS[role.roleId]],
        version: 0,
        isActive: true,
      };
    }
    return initial;
  });

  const [draftPermissions, setDraftPermissions] = useState<string[]>([
    ...DEFAULT_STAFF_ROLE_PERMISSIONS[STAFF_ROLE_IDS.HQ_ADMIN],
  ]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown | null>(null);
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const loadStaffRoles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const entries = await Promise.all(
        STAFF_ROLE_CATALOG.map(async (meta) => {
          const remote = await firestoreService
            .getById('rbac_roles', meta.roleId)
            .catch(() => null);
          const remoteRaw = remote as Record<string, unknown> | null;
          const perms = meta.immutable
            ? ['*']
            : remoteRaw
              ? normalizePermissionsToArray(
                  Array.isArray(remoteRaw.actionPermissions)
                    ? remoteRaw.actionPermissions
                    : remoteRaw.permissions
                )
              : [...DEFAULT_STAFF_ROLE_PERMISSIONS[meta.roleId]];

          const state: LoadedStaffRoleState = {
            roleId: meta.roleId,
            permissions: perms,
            version:
              typeof remoteRaw?.version === 'number' ? remoteRaw.version : 0,
            isActive: remoteRaw?.isActive !== false,
          };
          return [meta.roleId, state] as const;
        })
      );

      const nextMap = {} as Record<StaffRoleId, LoadedStaffRoleState>;
      for (const [id, st] of entries) {
        nextMap[id] = st;
      }
      setRoleStates(nextMap);
      setDraftPermissions((prev) => {
        const currentTarget = nextMap[selectedRoleId];
        return currentTarget ? [...currentTarget.permissions] : prev;
      });
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [selectedRoleId]);

  useEffect(() => {
    void loadStaffRoles();
  }, [loadStaffRoles]);

  const scopedRoles = useMemo(
    () => STAFF_ROLE_CATALOG.filter((item) => item.scope === scopeFilter),
    [scopeFilter]
  );

  const selectedRoleMeta = useMemo(
    () =>
      STAFF_ROLE_CATALOG.find((item) => item.roleId === selectedRoleId) ??
      STAFF_ROLE_CATALOG[0],
    [selectedRoleId]
  );

  const selectedLoadedState = roleStates[selectedRoleMeta.roleId];
  const isImmutable = selectedRoleMeta.immutable;

  const isDirty = useMemo(() => {
    if (isImmutable || !selectedLoadedState) return false;
    return !arePermissionListsEqual(
      selectedLoadedState.permissions,
      draftPermissions
    );
  }, [isImmutable, selectedLoadedState, draftPermissions]);

  const relevantPermissionGroups = useMemo(
    () =>
      STAFF_PERMISSION_GROUPS.filter((group) =>
        group.scopes.includes(selectedRoleMeta.scope)
      ),
    [selectedRoleMeta.scope]
  );

  const handleScopeChange = (nextScope: StaffRoleScope): void => {
    setScopeFilter(nextScope);
    const firstInScope = STAFF_ROLE_CATALOG.find(
      (item) => item.scope === nextScope
    );
    if (firstInScope) {
      setSelectedRoleId(firstInScope.roleId);
      setDraftPermissions([...roleStates[firstInScope.roleId].permissions]);
    }
  };

  const handleSelectRole = (roleId: StaffRoleId): void => {
    setSelectedRoleId(roleId);
    setDraftPermissions([...roleStates[roleId].permissions]);
  };

  const handleTogglePermission = (permKey: string, enabled: boolean): void => {
    if (isImmutable) return;
    setDraftPermissions((prev) => {
      if (enabled) {
        return prev.includes(permKey) ? prev : [...prev, permKey];
      }
      return prev.filter((item) => item !== permKey);
    });
  };

  const handleConfirmSave = async (): Promise<void> => {
    if (isImmutable) return;
    setIsSaving(true);
    try {
      const res = await callUpdateStaffRolePermissions({
        roleId: selectedRoleMeta.roleId,
        permissions: draftPermissions,
        label: selectedRoleMeta.label,
        description: selectedRoleMeta.description,
      });

      setRoleStates((prev) => ({
        ...prev,
        [selectedRoleMeta.roleId]: {
          roleId: selectedRoleMeta.roleId,
          permissions: [...res.permissions],
          version: res.version,
          isActive: res.isActive,
        },
      }));
      setDraftPermissions([...res.permissions]);
      setConfirmOpen(false);
      await rbacStore.refreshRoles();
      toast.success(
        t('staffRbac.saveSuccessToast', {
          roleName: selectedRoleMeta.label,
          version: res.version,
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

  const hqCount = STAFF_ROLE_CATALOG.filter((r) => r.scope === 'hq').length;
  const instCount = STAFF_ROLE_CATALOG.filter(
    (r) => r.scope === 'institution'
  ).length;

  return (
    <DataStateBoundary
      loading={loading}
      error={error}
      isEmpty={false}
      skeletonVariant="card"
      onRetry={() => void loadStaffRoles()}
    >
      <div className="space-y-[var(--space-5)]">
        {/* Kapsam Filtresi & Yenile */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-2 rounded-[var(--radius-lg)] bg-[var(--bg-surface-elevated)] p-1 border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => handleScopeChange('hq')}
              className={`px-3.5 py-2 rounded-[var(--radius-md)] text-[length:var(--text-xs)] font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                scopeFilter === 'hq'
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{t('staffRbac.scopeHqLabel')}</span>
              <Badge tone={scopeFilter === 'hq' ? 'neutral' : 'accent'} size="sm">
                {hqCount}
              </Badge>
            </button>
            <button
              type="button"
              onClick={() => handleScopeChange('institution')}
              className={`px-3.5 py-2 rounded-[var(--radius-md)] text-[length:var(--text-xs)] font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                scopeFilter === 'institution'
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Building2 className="h-4 w-4" aria-hidden="true" />
              <span>{t('staffRbac.scopeInstitutionLabel')}</span>
              <Badge
                tone={scopeFilter === 'institution' ? 'neutral' : 'info'}
                size="sm"
              >
                {instCount}
              </Badge>
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => void loadStaffRoles()}
          >
            {t('common.refresh')}
          </Button>
        </div>

        {/* Sol Rol Kartları + Sağ Eylem Grupları */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-[var(--space-5)] items-start">
          <div className="lg:col-span-4 space-y-2.5">
            {scopedRoles.map((role) => {
              const isSelected = role.roleId === selectedRoleMeta.roleId;
              const loaded = roleStates[role.roleId];
              const permCount = role.immutable
                ? '*'
                : String(loaded?.permissions.length ?? 0);

              return (
                <button
                  key={role.roleId}
                  type="button"
                  onClick={() => handleSelectRole(role.roleId)}
                  className={`w-full text-left rounded-[var(--radius-lg)] border p-[var(--space-4)] transition-colors cursor-pointer space-y-2 ${
                    isSelected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                          {role.label}
                        </span>
                        {role.immutable && (
                          <Lock
                            className="h-3.5 w-3.5 text-[var(--status-warning)] shrink-0"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
                        {role.roleId}
                      </code>
                    </div>
                    <Badge tone={role.immutable ? 'warning' : 'accent'} size="sm">
                      {role.immutable
                        ? t('staffRbac.lockedFullAccessBadge')
                        : t('staffRbac.permissionCountBadge', {
                            count: permCount,
                          })}
                    </Badge>
                  </div>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
                    {role.description}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8 space-y-[var(--space-4)]">
            {isImmutable && (
              <div className="rounded-[var(--radius-lg)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] px-[var(--space-4)] py-[var(--space-3)] flex items-start gap-3">
                <Lock
                  className="h-5 w-5 text-[var(--status-warning)] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-0.5">
                  <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                    {t('staffRbac.superAdminImmutableTitle')}
                  </p>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                    {t('staffRbac.superAdminImmutableDesc')}
                  </p>
                </div>
              </div>
            )}

            {isDirty && !isImmutable && (
              <div className="rounded-[var(--radius-lg)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] px-[var(--space-4)] py-[var(--space-3)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-5 w-5 text-[var(--status-warning)] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                      {t('staffRbac.unsavedChangesTitle')}
                    </p>
                    <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                      {t('staffRbac.unsavedChangesDesc')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                    onClick={() =>
                      setDraftPermissions([
                        ...(selectedLoadedState?.permissions ?? []),
                      ])
                    }
                  >
                    {t('staffRbac.discardCta')}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    leftIcon={<Save className="h-3.5 w-3.5" />}
                    onClick={() => setConfirmOpen(true)}
                  >
                    {t('staffRbac.savePermissionsCta')}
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
                        {selectedRoleMeta.label}
                      </h2>
                      <Badge tone="neutral" size="sm">
                        v{selectedLoadedState?.version ?? 0}
                      </Badge>
                    </div>
                    <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                      {selectedRoleMeta.description}
                    </p>
                  </div>

                  {!isImmutable && (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!isDirty}
                      isSubmitting={isSaving}
                      leftIcon={<Save className="h-4 w-4" />}
                      onClick={() => setConfirmOpen(true)}
                    >
                      {t('staffRbac.savePermissionsCta')}
                    </Button>
                  )}
                </div>
              }
            >
              <div className="space-y-[var(--space-5)]">
                {relevantPermissionGroups.map((group) => {
                  const groupPerms = group.permissions.filter((p) =>
                    p.scopes.includes(selectedRoleMeta.scope)
                  );
                  if (groupPerms.length === 0) return null;

                  return (
                    <div
                      key={group.groupKey}
                      className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] overflow-hidden"
                    >
                      <div className="px-4 py-3 bg-[var(--bg-surface-elevated)] border-b border-[var(--border-subtle)]">
                        <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                          {group.label}
                        </h3>
                        <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                          {group.description}
                        </p>
                      </div>

                      <div className="divide-y divide-[var(--border-subtle)]">
                        {groupPerms.map((perm) => {
                          const isChecked =
                            isImmutable ||
                            draftPermissions.includes('*') ||
                            draftPermissions.includes(perm.key);

                          return (
                            <div
                              key={perm.key}
                              className="px-4 py-3 flex items-start justify-between gap-4"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                                    {perm.label}
                                  </span>
                                  <code className="px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-surface-elevated)] text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
                                    {perm.key}
                                  </code>
                                </div>
                                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                                  {perm.description}
                                </p>
                              </div>

                              <Switch
                                checked={isChecked}
                                disabled={isImmutable}
                                onChange={(next) =>
                                  handleTogglePermission(perm.key, next)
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
            </Card>
          </div>
        </div>

        <ConfirmModal
          open={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          onConfirm={() => void handleConfirmSave()}
          title={t('staffRbac.saveConfirmTitle')}
          description={t('staffRbac.saveConfirmDesc', {
            roleName: selectedRoleMeta.label,
            count: draftPermissions.length,
          })}
          confirmLabel={t('staffRbac.savePermissionsCta')}
          isSubmitting={isSaving}
        />
      </div>
    </DataStateBoundary>
  );
}
