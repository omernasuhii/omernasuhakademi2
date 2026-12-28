// FILE: src/components/resilience/AppErrorBoundary.tsx
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Check, Copy, Home, RefreshCw, RotateCcw } from 'lucide-react';
import { DEFAULT_LOCALE, I18N_FALLBACK_DICTIONARY } from '@/lib/config/i18n-fallbacks';
import { reportClientErrorSafely } from '@/lib/services/functions-client.service';
import { i18nStore } from '@/lib/stores/i18n.store';

export interface AppErrorBoundaryFallbackContext {
  error: Error;
  logId: string | null;
  isReporting: boolean;
  onRetry: () => void;
  onReload: () => void;
  onGoHome: () => void;
}

export interface AppErrorBoundaryProps {
  children: ReactNode;
  scopeName?: string;
  homePath?: string;
  resetKeys?: readonly unknown[];
  onReset?: () => void;
  onNavigateHome?: () => void;
  fallback?: ReactNode | ((ctx: AppErrorBoundaryFallbackContext) => ReactNode);
}

interface AppErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  logId: string | null;
  isReporting: boolean;
  copiedRef: boolean;
}

type BoundaryTextKey =
  | 'title' | 'description' | 'reporting' | 'referenceCode'
  | 'copyCode' | 'copied' | 'retryButton' | 'reloadButton' | 'goHomeButton';

function haveResetKeysChanged(prev?: readonly unknown[], next?: readonly unknown[]): boolean {
  if (prev === next) return false;
  if (!prev || !next || prev.length !== next.length) return true;
  return prev.some((item, index) => !Object.is(item, next[index]));
}

function resolveBoundaryText(key: BoundaryTextKey): string {
  const fallbackValue = I18N_FALLBACK_DICTIONARY[DEFAULT_LOCALE]?.['errorBoundary']?.[key] ?? '';
  try {
    const translated = i18nStore.t(`errorBoundary.${key}`);
    return typeof translated === 'string' && translated.trim().length > 0
      ? translated
      : fallbackValue;
  } catch {
    return fallbackValue;
  }
}

function readBrowserContext(): { route: string; userAgent: string | null; appVersion: string | null } {
  const route =
    typeof window !== 'undefined' && window.location
      ? `${window.location.pathname}${window.location.search}` || '/'
      : 'unknown';
  const userAgent =
    typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
      ? navigator.userAgent
      : null;
  const rawVersion = (import.meta.env as Record<string, string | undefined>)?.['VITE_APP_VERSION'];
  const appVersion =
    typeof rawVersion === 'string' && rawVersion.trim().length > 0 ? rawVersion.trim() : null;
  return { route, userAgent, appVersion };
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  private isMountedFlag = false;
  private lastReportedErrorRef: Error | null = null;
  private copyFeedbackTimer: ReturnType<typeof setTimeout> | null = null;

  public override state: AppErrorBoundaryState = {
    hasError: false,
    error: null,
    logId: null,
    isReporting: false,
    copiedRef: false,
  };

  public static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return { hasError: true, error };
  }

  public override componentDidMount(): void {
    this.isMountedFlag = true;
  }

  public override componentDidUpdate(prevProps: AppErrorBoundaryProps): void {
    if (this.state.hasError && haveResetKeysChanged(prevProps.resetKeys, this.props.resetKeys)) {
      this.resetBoundaryState();
    }
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    if (this.lastReportedErrorRef === error) return;
    this.lastReportedErrorRef = error;
    this.setState({ isReporting: true, logId: null });

    const { route, userAgent, appVersion } = readBrowserContext();
    void reportClientErrorSafely({
      source: 'client_boundary',
      severity: 'critical',
      route,
      message: error.message || error.name || 'Unexpected render error',
      stack: error.stack ?? null,
      componentStack: errorInfo.componentStack ?? null,
      userAgent,
      appVersion,
      metadata: { scopeName: this.props.scopeName ?? 'unknown', errorName: error.name },
    }).then((res) => {
      if (!this.isMountedFlag) return;
      this.setState({ isReporting: false, logId: res?.logId ?? null });
    });
  }

  public override componentWillUnmount(): void {
    this.isMountedFlag = false;
    if (this.copyFeedbackTimer) {
      clearTimeout(this.copyFeedbackTimer);
      this.copyFeedbackTimer = null;
    }
  }

  private resetBoundaryState = (): void => {
    this.lastReportedErrorRef = null;
    this.setState({
      hasError: false,
      error: null,
      logId: null,
      isReporting: false,
      copiedRef: false,
    });
  };

  private handleRetry = (): void => {
    this.resetBoundaryState();
    this.props.onReset?.();
  };

  private handleReload = (): void => {
    if (typeof window !== 'undefined') window.location.reload();
  };

  private handleGoHome = (): void => {
    this.resetBoundaryState();
    if (this.props.onNavigateHome) {
      this.props.onNavigateHome();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.assign(this.props.homePath ?? '/');
    }
  };

  private handleCopyLogId = async (): Promise<void> => {
    const logId = this.state.logId;
    if (!logId || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(logId);
      if (!this.isMountedFlag) return;
      this.setState({ copiedRef: true });
      if (this.copyFeedbackTimer) clearTimeout(this.copyFeedbackTimer);
      this.copyFeedbackTimer = setTimeout(() => {
        if (this.isMountedFlag) this.setState({ copiedRef: false });
      }, 2000);
    } catch {
      // Pano erişimi reddedildiğinde sessizce devam et
    }
  };

  public override render(): ReactNode {
    if (!this.state.hasError || !this.state.error) {
      return this.props.children;
    }

    if (this.props.fallback !== undefined) {
      return typeof this.props.fallback === 'function'
        ? this.props.fallback({
            error: this.state.error,
            logId: this.state.logId,
            isReporting: this.state.isReporting,
            onRetry: this.handleRetry,
            onReload: this.handleReload,
            onGoHome: this.handleGoHome,
          })
        : this.props.fallback;
    }

    const focusRing =
      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus,#14b8a6)] transition-colors cursor-pointer';
    const actionBtn =
      'inline-flex items-center justify-center gap-2 min-h-10 px-4 py-2 rounded-[var(--radius-md,0.75rem)] text-sm font-medium whitespace-nowrap shrink-0';

    return (
      <section
        role="alert"
        aria-live="assertive"
        className="min-h-[60vh] w-full flex items-center justify-center p-[clamp(1rem,3vw,2rem)] bg-[var(--bg-canvas,#090d16)] text-[var(--text-primary,#f8fafc)]"
      >
        <div className="w-full max-w-lg rounded-[var(--radius-lg,1rem)] bg-[var(--bg-surface,#111827)] border border-[var(--border-subtle,rgba(148,163,184,0.2))] shadow-[var(--shadow-md,0_10px_28px_rgba(2,6,23,0.45))] p-[clamp(1.25rem,3vw,2rem)]">
          <div className="flex flex-col items-center text-center gap-4">
            <div className="h-12 w-12 rounded-[var(--radius-md,0.75rem)] bg-[var(--status-danger-soft,rgba(244,63,94,0.16))] text-[var(--status-danger,#f43f5e)] flex items-center justify-center">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>

            <div className="space-y-2 max-w-md">
              <h2 className="text-[length:var(--text-xl,1.25rem)] font-semibold text-[var(--text-primary,#f8fafc)] [text-wrap:balance]">
                {resolveBoundaryText('title')}
              </h2>
              <p className="text-[length:var(--text-sm,0.875rem)] text-[var(--text-secondary,#94a3b8)] leading-relaxed">
                {resolveBoundaryText('description')}
              </p>
            </div>

            {this.state.isReporting ? (
              <p className="text-xs font-medium text-[var(--text-muted,#94a3b8)]">
                {resolveBoundaryText('reporting')}
              </p>
            ) : this.state.logId ? (
              <div className="flex items-center justify-center gap-2 rounded-[var(--radius-sm,0.5rem)] border border-[var(--border-subtle,rgba(148,163,184,0.2))] bg-[var(--bg-surface-elevated,#1b2436)] px-3 py-1.5 text-xs">
                <span className="text-[var(--text-secondary,#94a3b8)]">
                  {resolveBoundaryText('referenceCode')}:
                </span>
                <code className="font-mono tabular-nums text-[var(--text-primary,#f8fafc)]">
                  {this.state.logId}
                </code>
                <button
                  type="button"
                  onClick={() => void this.handleCopyLogId()}
                  aria-label={resolveBoundaryText('copyCode')}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-[var(--accent-primary,#14b8a6)] hover:bg-[var(--accent-primary-soft,rgba(20,184,166,0.16))] ${focusRing}`}
                >
                  {this.state.copiedRef ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                  <span>{resolveBoundaryText(this.state.copiedRef ? 'copied' : 'copyCode')}</span>
                </button>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button type="button" onClick={this.handleRetry} className={`${actionBtn} bg-[var(--accent-primary,#14b8a6)] hover:bg-[var(--accent-primary-hover,#0d9488)] text-[var(--text-on-accent,#042f2e)] ${focusRing}`}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>{resolveBoundaryText('retryButton')}</span>
              </button>
              <button type="button" onClick={this.handleReload} className={`${actionBtn} border border-[var(--border-strong,rgba(148,163,184,0.32))] bg-transparent hover:bg-[var(--bg-surface-hover,#232f46)] text-[var(--text-primary,#f8fafc)] ${focusRing}`}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>{resolveBoundaryText('reloadButton')}</span>
              </button>
              <button type="button" onClick={this.handleGoHome} className={`${actionBtn} border border-[var(--border-subtle,rgba(148,163,184,0.2))] bg-transparent hover:bg-[var(--bg-surface-hover,#232f46)] text-[var(--text-secondary,#cbd5e1)] ${focusRing}`}>
                <Home className="h-4 w-4" aria-hidden="true" />
                <span>{resolveBoundaryText('goHomeButton')}</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }
}
