import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  details?: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'Beklenmeyen bir uygulama hatası oluştu.';
    let details: string | undefined;

    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed === 'object' && 'operationType' in parsed) {
        message = `Veritabanı işlemi başarısız (${parsed.operationType}): ${parsed.error}`;
        details = parsed.path ? `Yol: ${parsed.path}` : undefined;
      }
    } catch {
      // Non-JSON error message
    }

    return { hasError: true, message, details };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-screen w-full bg-[#f4f5f7] px-4 py-12 flex items-center justify-center">
          <div className="w-full max-w-md bg-white border border-red-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h1 className="text-base font-semibold text-slate-900">Bir hata oluştu</h1>
                <p className="text-sm text-slate-600 leading-relaxed">{this.state.message}</p>
                {this.state.details && (
                  <p className="text-xs font-mono text-slate-500 pt-1">{this.state.details}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '', details: undefined })}
              className="inline-flex items-center justify-center gap-2 w-full min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Tekrar Dene</span>
            </button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
