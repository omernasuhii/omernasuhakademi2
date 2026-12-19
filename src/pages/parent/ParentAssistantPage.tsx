// FILE: src/pages/parent/ParentAssistantPage.tsx
import {
  ArrowRight,
  BookOpen,
  FileBarChart2,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { ParentObservationGuard } from '@/components/parent/ParentObservationGuard';
import { Badge, Button, Card } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';

export default function ParentAssistantPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-muted)]">
          {t('parentRemaining.assistantPageSubtitle')}
        </p>
      </header>

      <ParentObservationGuard onNavigate={onNavigate}>
        {({ studentName, familyLink }) => (
          <div className="space-y-5">
            <Card className="p-6 space-y-5 border border-[var(--border-subtle)]">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="h-11 w-11 shrink-0 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center">
                    <Sparkles className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                        {t('parentRemaining.assistantCardTitle', {
                          studentName,
                        })}
                      </h2>
                      <Badge tone="info" dot>
                        {t('parentRemaining.assistantPhaseBadge')}
                      </Badge>
                    </div>
                    <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] max-w-2xl leading-relaxed">
                      {t('parentRemaining.assistantCardDesc')}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-[var(--status-success)]">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span className="text-[length:var(--text-xs)] font-semibold">
                      {t('parentRemaining.assistantGuard1Title')}
                    </span>
                  </div>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
                    {t('parentRemaining.assistantGuard1Desc', {
                      version:
                        familyLink.kvkkConsent?.policyVersion ??
                        'kvkk_parent_v1',
                    })}
                  </p>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-[var(--accent-primary)]">
                    <Lock className="h-4 w-4" aria-hidden="true" />
                    <span className="text-[length:var(--text-xs)] font-semibold">
                      {t('parentRemaining.assistantGuard2Title')}
                    </span>
                  </div>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
                    {t('parentRemaining.assistantGuard2Desc')}
                  </p>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-[var(--text-primary)]">
                    <FileBarChart2 className="h-4 w-4" aria-hidden="true" />
                    <span className="text-[length:var(--text-xs)] font-semibold">
                      {t('parentRemaining.assistantGuard3Title')}
                    </span>
                  </div>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
                    {t('parentRemaining.assistantGuard3Desc')}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[var(--border-subtle)]">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  leftIcon={<FileBarChart2 className="h-4 w-4" />}
                  rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                  onClick={() => onNavigate('/veli/ogrenci-raporlari')}
                >
                  {t('parentRemaining.assistantGoReportsCta')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  leftIcon={<BookOpen className="h-4 w-4" />}
                  rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                  onClick={() => onNavigate('/veli/deneme-sonuclari')}
                >
                  {t('parentRemaining.assistantGoExamsCta')}
                </Button>
              </div>
            </Card>
          </div>
        )}
      </ParentObservationGuard>
    </div>
  );
}
