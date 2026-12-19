// FILE: src/components/resilience/RouteErrorBoundary.tsx
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';
import { Button, Card } from '@/components/ui';
import { errorService } from '@/lib/services/error.service';
import { i18nStore } from '@/lib/stores/i18n.store';

const CHUNK_RELOAD_GUARD_KEY = 'focuson_chunk_reload_guard_v1';
const CHUNK_RELOAD_GUARD_WINDOW_MS = 60_000;

export interface RouteErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  onNavigateHome?: () => void;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  reloadBlocked: boolean;
}

function detectChunkLoadError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : '';
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
    message
  );
}

function canAttemptSingleReload(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const raw = window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY);
    if (!raw) {
      return true;
    }
    const lastTs = Number(raw);
    if (!Number.isFinite(lastTs)) {
      return true;
    }
    return Date.now() - lastTs > CHUNK_RELOAD_GUARD_WINDOW_MS;
  } catch {
    return true;
  }
}

function markSingleReloadAttempt(): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // sessionStorage kapalı gizli pencerelerde sessizce devam et
  }
}

export class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  public override state: RouteErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
    reloadBlocked: false,
  };

  public static getDerivedStateFromError(
    error: unknown
  ): RouteErrorBoundaryState {
    const isChunkError = detectChunkLoadError(error);
    return {
      hasError: true,
      isChunkError,
      reloadBlocked: isChunkError && !canAttemptSingleReload(),
    };
  }

  public override componentDidUpdate(
    prevProps: RouteErrorBoundaryProps
  ): void {
    if (
      this.state.hasError &&
      this.props.resetKey !== undefined &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.setState({
        hasError: false,
        isChunkError: false,
        reloadBlocked: false,
      });
    }
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    const isChunkError = detectChunkLoadError(error);
    const routePath =
      typeof window !== 'undefined' ? window.location.pathname : '/';

    void errorService.capture(error, {
      source: 'client',
      severity: isChunkError ? 'warning' : 'error',
      errorCode: isChunkError ? 'CHUNK_LOAD_ERROR' : 'ROUTE_RENDER_ERROR',
      routePath,
      operation: 'RouteErrorBoundary',
      metadata: {
        isChunkError,
        componentStackDepth: info.componentStack
          ? info.componentStack.split('\n').filter(Boolean).length
          : 0,
      },
    });
  }

  private handleReload = (): void => {
    if (typeof window === 'undefined') {
      return;
    }
    if (!canAttemptSingleReload()) {
      this.setState({ reloadBlocked: true });
      return;
    }
    markSingleReloadAttempt();
    window.location.reload();
  };

  private handleNavigateHome = (): void => {
    this.setState({
      hasError: false,
      isChunkError: false,
      reloadBlocked: false,
    });
    if (this.props.onNavigateHome) {
      this.props.onNavigateHome();
    } else if (typeof window !== 'undefined') {
      window.location.assign('/');
    }
  };

  public override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const t = (key: string) => i18nStore.t(key);
    const title = this.state.isChunkError
      ? t('resilience.chunkErrorTitle')
      : t('resilience.runtimeErrorTitle');
    const description = this.state.isChunkError
      ? this.state.reloadBlocked
        ? t('resilience.chunkReloadGuardMessage')
        : t('resilience.chunkErrorDescription')
      : t('resilience.runtimeErrorDescription');

    return (
      <main
        role="alert"
        className="min-h-dvh w-full bg-[var(--bg-canvas)] p-[var(--space-6)] flex items-center justify-center"
      >
        <div className="w-full max-w-lg">
          <Card variant="glass" padding="lg">
            <div className="flex flex-col items-center text-center gap-[var(--space-4)] py-[var(--space-3)]">
              <div className="h-12 w-12 rounded-[var(--radius-lg)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center">
                <AlertTriangle className="h-6 w-6" aria-hidden="true" />
              </div>

              <div className="space-y-2">
                <h1 className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
                  {title}
                </h1>
                <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
                  {description}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  leftIcon={<RefreshCw className="h-4 w-4" />}
                  onClick={this.handleReload}
                  disabled={this.state.reloadBlocked}
                >
                  {t('resilience.reloadPageCta')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  leftIcon={<Home className="h-4 w-4" />}
                  onClick={this.handleNavigateHome}
                >
                  {t('resilience.backToHomeCta')}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </main>
    );
  }
}
