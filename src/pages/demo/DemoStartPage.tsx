// FILE: src/pages/demo/DemoStartPage.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Compass,
  GraduationCap,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  Select,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  demoSandboxService,
  type DemoPersonaKey,
  type DemoPersonaOption,
} from '@/lib/services';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { OrganizationDoc } from '@/lib/types/domains/identity';

function getPersonaIcon(key: DemoPersonaKey) {
  if (key === 'coach') return <UserCheck className="h-5 w-5" aria-hidden="true" />;
  if (key === 'institution') {
    return <Building2 className="h-5 w-5" aria-hidden="true" />;
  }
  return <GraduationCap className="h-5 w-5" aria-hidden="true" />;
}

export default function DemoStartPage({ page, onNavigate }: PageComponentProps) {
  const { t } = useI18nStore();
  const auth = useAuthStore();
  const [personas, setPersonas] = useState<DemoPersonaOption[]>([]);
  const [sampleOrgs, setSampleOrgs] = useState<OrganizationDoc[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [activePersona, setActivePersona] = useState<DemoPersonaKey>(() =>
    demoSandboxService.getActivePersonaKey()
  );
  const [exploredPercent, setExploredPercent] = useState<number>(() =>
    demoSandboxService.computeExploredFeaturesPercent()
  );
  const [loading, setLoading] = useState(true);
  const [switchingKey, setSwitchingKey] = useState<DemoPersonaKey | null>(null);
  const [error, setError] = useState<unknown | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await demoSandboxService.loadSandboxOverview();
      setPersonas(data.personas);
      setSampleOrgs(data.sampleOrgs);
      if (data.sampleOrgs[0]) {
        setSelectedOrgId((prev) => prev || data.sampleOrgs[0].id);
      }
      setExploredPercent(
        demoSandboxService.computeExploredFeaturesPercent(
          auth.firebaseUser?.uid
        )
      );
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [auth.firebaseUser?.uid]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSwitchPersona = async (personaKey: DemoPersonaKey) => {
    setSwitchingKey(personaKey);
    try {
      const orgId =
        personaKey === 'institution' ? selectedOrgId || null : null;
      const result = await demoSandboxService.switchDemoPersona(
        personaKey,
        orgId
      );
      setActivePersona(personaKey);
      setExploredPercent(
        demoSandboxService.computeExploredFeaturesPercent(
          auth.firebaseUser?.uid
        )
      );
      toast.success(t('demo.personaSwitchedToast'));
      onNavigate(result.landingRoute);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.unknown_error'));
    } finally {
      setSwitchingKey(null);
    }
  };

  return (
    <div className="w-full space-y-6">
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Badge tone="accent" size="sm">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {t('demo.bannerTitle')}
            </Badge>
            {auth.isDemoExpired ? (
              <Badge tone="danger" size="sm">
                {t('demo.expiredBadge')}
              </Badge>
            ) : (
              <Badge tone="info" size="sm">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                {auth.demoRemainingHours !== null
                  ? t('demo.remainingHours', { hours: auth.demoRemainingHours })
                  : t('demo.sandboxActiveBadge')}
              </Badge>
            )}
          </div>
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {page.title}
          </h1>
          {page.ragSummary && (
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {page.ragSummary}
            </p>
          )}
        </div>

        <Button
          variant="secondary"
          onClick={() => onNavigate('/demo/paket-gecis')}
          rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          {t('demo.upgradeCta')}
        </Button>
      </header>

      <Card>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1 flex-1">
            <div className="flex items-center justify-between text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
              <span className="inline-flex items-center gap-1.5">
                <Compass className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                {t('demo.exploredProgressLabel')}
              </span>
              <span className="text-[var(--accent-primary)] font-semibold">
                %{exploredPercent}
              </span>
            </div>
            <progress
              value={exploredPercent}
              max={100}
              className="h-2.5 w-full rounded-[var(--radius-full)] accent-[var(--accent-primary)]"
            />
          </div>
          {sampleOrgs.length > 0 && (
            <div className="w-full md:w-72">
              <Select
                label={t('demo.sampleOrgLabel')}
                value={selectedOrgId}
                onChange={(e) => setSelectedOrgId(e.target.value)}
                options={sampleOrgs.map((org) => ({
                  value: org.id,
                  label: `${org.name} (${org.city})`,
                }))}
              />
            </div>
          )}
        </div>
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={personas.length === 0}
        emptyTitle={t('demo.personasEmptyTitle')}
        emptyDescription={t('demo.personasEmptyDesc')}
        onRetry={() => void loadOverview()}
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {personas.map((persona) => {
            const isCurrent = activePersona === persona.key;
            return (
              <Card
                key={persona.key}
                variant={isCurrent ? 'elevated' : 'default'}
                footer={
                  <Button
                    variant={isCurrent ? 'primary' : 'outline'}
                    fullWidth
                    loading={switchingKey === persona.key}
                    disabled={auth.isDemoExpired}
                    onClick={() => void handleSwitchPersona(persona.key)}
                    rightIcon={
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    }
                  >
                    {isCurrent
                      ? t('demo.continueAsPersonaCta')
                      : t('demo.switchToPersonaCta')}
                  </Button>
                }
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="h-11 w-11 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                      {getPersonaIcon(persona.key)}
                    </div>
                    {isCurrent && (
                      <Badge tone="success" size="sm">
                        {t('demo.activePersonaBadge')}
                      </Badge>
                    )}
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                      {t(persona.titleKey)}
                    </h2>
                    <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                      {t(persona.descriptionKey)}
                    </p>
                  </div>

                  <ul className="space-y-1.5 pt-1">
                    {persona.highlightFeatureKeys.map((featKey) => (
                      <li
                        key={featKey}
                        className="flex items-center gap-2 text-[length:var(--text-xs)] text-[var(--text-secondary)]"
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5 text-[var(--status-success)] shrink-0"
                          aria-hidden="true"
                        />
                        <span>{t(featKey)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </Card>
            );
          })}
        </div>
      </DataStateBoundary>
    </div>
  );
}
