// FILE: src/components/shells/PageShellPlaceholder.tsx
import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Database,
  FileCode2,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
  Users,
  XCircle,
} from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import {
  getPanelByKey,
  type BlueprintPageEntry,
} from '@/lib/config/blueprint';
import { LINK_ACCESS_STATUSES } from '@/lib/types/constants';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';

export interface PageShellPlaceholderProps {
  page: BlueprintPageEntry;
  params: Record<string, string>;
  onNavigate: (routePath: string) => void;
}

export function PageShellPlaceholder({
  page,
  params,
  onNavigate,
}: PageShellPlaceholderProps) {
  const { claims } = useAuthStore();
  const { activePanelKey, coachingLockState } = useContextStore();
  const { can, isModuleEnabled } = useRbacStore();
  const { t } = useI18nStore();

  const isSuperAdmin = Boolean(claims.isSuperAdmin);
  const [isContractExpanded, setIsContractExpanded] =
    useState<boolean>(isSuperAdmin);

  useEffect(() => {
    setIsContractExpanded(isSuperAdmin);
  }, [isSuperAdmin, page.routePath]);

  const panelDef = getPanelByKey(page.panelKey);
  const activePanelDef = getPanelByKey(activePanelKey) ?? panelDef;

  const translatedTitle = t(page.titleKey);
  const pageTitle =
    translatedTitle !== page.titleKey ? translatedTitle : page.title;

  const panelTitle = panelDef
    ? t(panelDef.titleKey) !== panelDef.titleKey
      ? t(panelDef.titleKey)
      : panelDef.key
    : page.panelKey;

  const paramEntries = Object.entries(params);

  const rootCollections = page.connectedCollections.filter(
    (col) => !col.includes('__')
  );
  const subcollections = page.connectedCollections.filter((col) =>
    col.includes('__')
  );

  const isFeatureLockedByCoaching = Boolean(
    page.lockableFeatureKey &&
      !isSuperAdmin &&
      coachingLockState.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED &&
      coachingLockState.lockedFeatures.includes(page.lockableFeatureKey)
  );

  const showStudentContextPreviewCta =
    page.routePath === '/koc/ogrencilerim' &&
    (isSuperAdmin || import.meta.env.DEV);

  return (
    <div className="max-w-[var(--container-max)] mx-auto flex flex-col gap-[var(--space-5)]">
      {/* 1. Üst Bilgi Kartı (Header Card - Glassmorphism Card) */}
      <Card variant="glass" padding="lg">
        <div className="flex flex-col gap-[var(--space-4)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent" size="md">
                {panelTitle}
              </Badge>
              <Badge tone="neutral" size="md">
                {page.section}
              </Badge>
              <code className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] font-mono text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {page.routePath}
              </code>
            </div>

            <Badge tone="warning" size="md" dot>
              {t('placeholder.underDevBadge')}
            </Badge>
          </div>

          <div className="flex flex-col gap-2">
            <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
              {pageTitle}
            </h1>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
              {page.ragSummary}
            </p>
          </div>

          {/* Aktif URL Parametreleri */}
          <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
            <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
              {t('placeholder.activeParamsLabel')}:
            </span>
            {paramEntries.length === 0 ? (
              <Badge tone="neutral" size="sm">
                {t('placeholder.noParamsBadge')}
              </Badge>
            ) : (
              paramEntries.map(([key, val]) => (
                <Badge key={key} tone="info" size="sm" dot>
                  {key}: {val}
                </Badge>
              ))
            )}
          </div>
        </div>
      </Card>

      {/* 2. Bağlı Veri Sözleşmesi Kartı (Connected Data Contract) */}
      <Card
        variant="default"
        padding="md"
        header={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('placeholder.dataContractTitle')}
              </h2>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('placeholder.dataContractSubtitle')}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsContractExpanded((prev) => !prev)}
              rightIcon={
                isContractExpanded ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )
              }
            >
              {isContractExpanded
                ? t('placeholder.inspectContractToggleOpen')
                : t('placeholder.inspectContractToggleClosed')}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-[var(--space-4)]">
          {/* Kök ve Alt Koleksiyon Rozetleri */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-[var(--space-4)]">
            <div className="p-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
                <Database
                  className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <span>
                  {t('placeholder.rootCollectionsLabel')} (
                  {rootCollections.length})
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {rootCollections.length === 0 ? (
                  <Badge tone="neutral" size="sm">
                    {t('placeholder.noCollectionBadge')}
                  </Badge>
                ) : (
                  rootCollections.map((col) => (
                    <Badge key={col} tone="accent" size="sm">
                      {col}
                    </Badge>
                  ))
                )}
              </div>
            </div>

            <div className="p-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
                <Layers
                  className="h-3.5 w-3.5 text-[var(--status-info)]"
                  aria-hidden="true"
                />
                <span>
                  {t('placeholder.subcollectionsLabel')} ({subcollections.length}
                  )
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {subcollections.length === 0 ? (
                  <Badge tone="neutral" size="sm">
                    {t('placeholder.noCollectionBadge')}
                  </Badge>
                ) : (
                  subcollections.map((sub) => (
                    <Badge key={sub} tone="info" size="sm" dot>
                      {sub}
                    </Badge>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Collapsible Mimari İnceleme Bölümü (Süper Admin için varsayılan açık) */}
          {isContractExpanded && (
            <div className="pt-[var(--space-3)] border-t border-[var(--border-subtle)] grid grid-cols-1 lg:grid-cols-3 gap-[var(--space-4)]">
              {/* directFields */}
              <div className="p-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col gap-2">
                <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                  <Code2
                    className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                  <span>
                    {t('placeholder.directFieldsLabel')} (
                    {page.directFields.length})
                  </span>
                </div>
                <ul className="flex flex-col gap-1.5 max-h-60 overflow-y-auto pr-1">
                  {page.directFields.map((field) => (
                    <li
                      key={field}
                      className="font-mono text-[length:var(--text-xs)] text-[var(--text-secondary)] px-2 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] break-all"
                    >
                      {field}
                    </li>
                  ))}
                </ul>
              </div>

              {/* computedValues */}
              <div className="p-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col gap-2">
                <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                  <Sparkles
                    className="h-3.5 w-3.5 text-[var(--status-warning)]"
                    aria-hidden="true"
                  />
                  <span>
                    {t('placeholder.computedValuesLabel')} (
                    {page.computedValues.length})
                  </span>
                </div>
                <ul className="flex flex-col gap-1.5 max-h-60 overflow-y-auto pr-1">
                  {page.computedValues.map((item) => (
                    <li
                      key={item}
                      className="text-[length:var(--text-xs)] text-[var(--text-secondary)] px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] leading-relaxed"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </div>

              {/* conditionalRules */}
              <div className="p-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col gap-2">
                <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                  <FileCode2
                    className="h-3.5 w-3.5 text-[var(--status-success)]"
                    aria-hidden="true"
                  />
                  <span>
                    {t('placeholder.conditionalRulesLabel')} (
                    {page.conditionalRules.length})
                  </span>
                </div>
                <ul className="flex flex-col gap-1.5 max-h-60 overflow-y-auto pr-1">
                  {page.conditionalRules.map((rule) => (
                    <li
                      key={rule}
                      className="text-[length:var(--text-xs)] text-[var(--text-secondary)] px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] leading-relaxed"
                    >
                      {rule}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* 3. Canlı Yetki ve Modül Denetim Kartı (Live Permission & Module Audit) */}
      <Card
        variant="default"
        padding="md"
        header={
          <div className="flex flex-col gap-0.5">
            <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('placeholder.rbacAuditTitle')}
            </h2>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('placeholder.rbacAuditSubtitle')}
            </p>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-[var(--space-4)]">
          {/* requiredPermissions */}
          <div className="p-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] flex flex-col gap-2.5">
            <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
              <ShieldCheck
                className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                aria-hidden="true"
              />
              <span>{t('placeholder.requiredPermissionsLabel')}</span>
            </div>

            {page.requiredPermissions.length === 0 ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('placeholder.noPermissionRequired')}
                </span>
                <Badge tone="success" size="sm" dot>
                  {t('placeholder.statusGranted')}
                </Badge>
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                {page.requiredPermissions.map((permKey) => {
                  const granted = can(permKey);
                  return (
                    <li
                      key={permKey}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                    >
                      <code className="font-mono text-[length:var(--text-xs)] text-[var(--text-primary)] truncate">
                        {permKey}
                      </code>
                      <Badge
                        tone={granted ? 'success' : 'danger'}
                        size="sm"
                        dot
                      >
                        {granted
                          ? t('placeholder.statusGranted')
                          : t('placeholder.statusDenied')}
                      </Badge>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* requiredModule */}
          <div className="p-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] flex flex-col gap-2.5">
            <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
              <Layers
                className="h-3.5 w-3.5 text-[var(--status-info)]"
                aria-hidden="true"
              />
              <span>{t('placeholder.requiredModuleLabel')}</span>
            </div>

            {!page.requiredModule ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('placeholder.noModuleRequired')}
                </span>
                <Badge tone="success" size="sm" dot>
                  {t('placeholder.statusModuleActive')}
                </Badge>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                <code className="font-mono text-[length:var(--text-xs)] text-[var(--text-primary)]">
                  {page.requiredModule}
                </code>
                <Badge
                  tone={
                    isModuleEnabled(page.requiredModule) ? 'success' : 'danger'
                  }
                  size="sm"
                  dot
                >
                  {isModuleEnabled(page.requiredModule)
                    ? t('placeholder.statusModuleActive')
                    : t('placeholder.statusModuleDisabled')}
                </Badge>
              </div>
            )}
          </div>

          {/* lockableFeatureKey */}
          <div className="p-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] flex flex-col gap-2.5">
            <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
              <Lock
                className="h-3.5 w-3.5 text-[var(--status-warning)]"
                aria-hidden="true"
              />
              <span>{t('placeholder.lockableFeatureLabel')}</span>
            </div>

            {!page.lockableFeatureKey ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('placeholder.noLockableFeature')}
                </span>
                <Badge tone="success" size="sm" dot>
                  {t('placeholder.statusFeatureUnlocked')}
                </Badge>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                <code className="font-mono text-[length:var(--text-xs)] text-[var(--text-primary)]">
                  {page.lockableFeatureKey}
                </code>
                <Badge
                  tone={isFeatureLockedByCoaching ? 'danger' : 'success'}
                  size="sm"
                  dot
                >
                  {isFeatureLockedByCoaching ? (
                    <span className="inline-flex items-center gap-1">
                      <XCircle className="h-3 w-3" aria-hidden="true" />
                      {t('placeholder.statusFeatureLocked')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      {t('placeholder.statusFeatureUnlocked')}
                    </span>
                  )}
                </Badge>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* 4. Hızlı İskelet Eylemleri */}
      <Card variant="elevated" padding="md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
            {t('placeholder.quickActionsTitle')}
          </span>

          <div className="flex flex-wrap items-center gap-2.5">
            {showStudentContextPreviewCta && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Users className="h-4 w-4" />}
                onClick={() =>
                  onNavigate('/koc/ogrenciler/demo_student_01/ozet')
                }
              >
                {t('placeholder.testStudentContextCta')}
              </Button>
            )}

            {activePanelDef && page.routePath !== activePanelDef.defaultRoute && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<ArrowLeft className="h-4 w-4" />}
                onClick={() => onNavigate(activePanelDef.defaultRoute)}
              >
                {t('placeholder.backToPanelDefaultCta')} (
                {activePanelDef.defaultRoute})
              </Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
