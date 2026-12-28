// FILE: src/pages/student/overview/OverviewNoCoachWaitingView.tsx
import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Brain,
  Calendar,
  GraduationCap,
  KeyRound,
  ShoppingBag,
  UserCircle2,
} from 'lucide-react';
import { Button, FormField } from '@/components/ui';
import { callResolveAndConnectByCode } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import { normalizeConnectionCode } from '@/lib/utils/access-gate-rules';

export interface OverviewNoCoachWaitingViewProps {
  firstName: string;
  hasCompletedCabaTest: boolean;
  onConnected: () => Promise<void>;
  onNavigate: (path: string) => void;
}

export function OverviewNoCoachWaitingView({
  firstName,
  hasCompletedCabaTest,
  onConnected,
  onNavigate,
}: OverviewNoCoachWaitingViewProps) {
  const { t } = useI18nStore();

  const [codeInput, setCodeInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmitCode = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const normalized = normalizeConnectionCode(codeInput);
    if (!normalized || normalized.length < 3) {
      setFormError(t('studentOverview.waitingCodeInvalid'));
      return;
    }

    setIsSubmitting(true);
    setFormError(null);
    try {
      const res = await callResolveAndConnectByCode({ code: normalized });
      if (res.connected) {
        toast.success(
          res.targetName
            ? t('studentOverview.waitingCodeSuccessWithTarget', {
                target: res.targetName,
              })
            : t('studentOverview.waitingCodeSuccessDesc'),
          { title: t('studentOverview.waitingCodeSuccessTitle') }
        );
        setCodeInput('');
        await onConnected();
      } else {
        setFormError(t('studentOverview.waitingCodeNotFound'));
      }
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : t('studentOverview.waitingCodeError')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const quickLinks = [
    {
      path: '/ogrenci/profil',
      label: t('studentOverview.quickLinkProfile'),
      desc: t('studentOverview.quickLinkProfileDesc'),
      icon: UserCircle2,
    },
    {
      path: '/ogrenci/online-egitimler',
      label: t('studentOverview.quickLinkCourses'),
      desc: t('studentOverview.quickLinkCoursesDesc'),
      icon: GraduationCap,
    },
    {
      path: '/ogrenci/etkinlikler',
      label: t('studentOverview.quickLinkEvents'),
      desc: t('studentOverview.quickLinkEventsDesc'),
      icon: Calendar,
    },
    {
      path: '/ogrenci/magaza',
      label: t('studentOverview.quickLinkStore'),
      desc: t('studentOverview.quickLinkStoreDesc'),
      icon: ShoppingBag,
    },
  ] as const;

  return (
    <div className="space-y-[var(--space-5)]">
      <header className="space-y-1">
        <h1 className="text-[length:var(--text-2xl)] font-semibold tracking-tight text-[var(--text-primary)] [text-wrap:balance]">
          {t('studentOverview.welcomeTitle', { name: firstName })}
        </h1>
        <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          {t('studentOverview.waitingSubtitle')}
        </p>
      </header>

      {/* Koç / Kurum Ataması Bekleniyor + Bağlantı Kodu Girişi */}
      <section
        aria-label={t('studentOverview.waitingCardTitle')}
        className="rounded-[var(--radius-xl)] bg-[var(--bg-glass)] backdrop-blur-[var(--glass-blur)] border border-[var(--border-subtle)] p-[var(--space-6)] space-y-5"
      >
        <div className="flex items-start gap-4">
          <div className="h-12 w-12 shrink-0 rounded-[var(--radius-lg)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center">
            <KeyRound className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 min-w-0">
            <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
              {t('studentOverview.waitingCardTitle')}
            </h2>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] max-w-2xl leading-relaxed">
              {t('studentOverview.waitingCardDesc')}
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleSubmitCode(e)}
          className="flex flex-col sm:flex-row sm:items-end gap-3 max-w-xl"
        >
          <div className="flex-1 min-w-0">
            <FormField
              id="student-overview-connection-code"
              label={t('studentOverview.waitingCodeLabel')}
              hint={t('studentOverview.waitingCodeHint')}
              error={formError ?? undefined}
            >
              <input
                id="student-overview-connection-code"
                type="text"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value.toUpperCase());
                  if (formError) setFormError(null);
                }}
                placeholder="KOC-XXXX / KRM-XXXX / SNF-XXXX"
                autoComplete="off"
                maxLength={32}
                className="w-full min-h-[42px] px-3.5 py-2 rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] font-mono uppercase tracking-wider focus:outline-none focus:border-[var(--border-focus)]"
              />
            </FormField>
          </div>

          <Button
            type="submit"
            variant="primary"
            size="md"
            isSubmitting={isSubmitting}
            className="whitespace-nowrap shrink-0 sm:mb-[22px]"
          >
            {t('studentOverview.waitingCodeSubmitCta')}
          </Button>
        </form>

        <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-3 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          <span>{t('studentOverview.waitingExploreCoachHint')}</span>
          <button
            type="button"
            onClick={() => onNavigate('/ogrenci/kesif')}
            className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
          >
            {t('studentOverview.waitingExploreCoachCta')}
          </button>
        </div>
      </section>

      {/* ÇABA Testi Öne Çıkan Kart (Henüz Tamamlanmadıysa) */}
      {!hasCompletedCabaTest && (
        <article className="rounded-[var(--radius-lg)] bg-[var(--bg-glass)] backdrop-blur-[var(--glass-blur)] border border-[var(--accent-primary)]/35 p-[var(--space-5)] flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="h-11 w-11 shrink-0 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center">
              <Brain className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1 min-w-0">
              <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('studentOverview.cabaBannerTitle')}
              </h3>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] max-w-2xl">
                {t('studentOverview.cabaBannerDesc')}
              </p>
            </div>
          </div>

          <Button
            variant="primary"
            size="md"
            className="whitespace-nowrap shrink-0"
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => onNavigate('/ogrenci/kisilik-analizleri?template=caba')}
          >
            {t('studentOverview.startCabaTestCta')}
          </Button>
        </article>
      )}

      {/* Daima Açık Ekranlara Hızlı Geçişler */}
      <section
        aria-label={t('studentOverview.quickLinksAria')}
        className="space-y-3"
      >
        <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
          {t('studentOverview.quickLinksTitle')}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-[var(--space-4)]">
          {quickLinks.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => onNavigate(item.path)}
                className="text-left rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] p-[var(--space-4)] space-y-2 transition-colors cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-2">
                  <Icon
                    className="h-5 w-5 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                  <ArrowRight
                    className="h-4 w-4 text-[var(--text-muted)] group-hover:text-[var(--accent-primary)] transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {item.label}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                  {item.desc}
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
