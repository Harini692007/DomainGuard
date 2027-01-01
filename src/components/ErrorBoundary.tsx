import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('DomainGuard ErrorBoundary caught error:', error, info);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let friendlyMessage = this.state.message;
    try {
      const parsed = JSON.parse(this.state.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed && typeof parsed.error === 'string') {
        friendlyMessage = `Database ${parsed.operationType || 'operation'} failed (${parsed.path || 'Firestore'}): ${parsed.error}`;
      }
    } catch {
      // Keep plain error message
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-sand px-5 py-10 text-ink">
        <div className="dg-card w-full max-w-[520px] rounded-2xl p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-soft text-status-red">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-[22px] font-bold text-ink">Something went wrong</h1>
          <p className="mt-2 break-words text-[16px] leading-relaxed text-ink-muted">
            {friendlyMessage}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="mt-6 inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-brand-green px-6 py-2.5 text-[16px] font-semibold text-surface transition-colors hover:bg-brand-green-hover"
          >
            <RotateCcw className="h-4 w-4" />
            Reload DomainGuard
          </button>
        </div>
      </div>
    );
  }
}
