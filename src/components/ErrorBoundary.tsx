import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { getFirestoreUpgradeUrl, isFirestoreQuotaError } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuota: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isQuota: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let displayMessage = error.message || 'An unexpected error occurred.';
    let isQuota = isFirestoreQuotaError(error);

    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
        path?: string | null;
      };
      if (parsed && typeof parsed.error === 'string') {
        isQuota = isQuota || isFirestoreQuotaError(parsed.error);
        displayMessage = `Cloud operation (${parsed.operationType || 'read/write'}${
          parsed.path ? ` on ${parsed.path}` : ''
        }): ${parsed.error}`;
      }
    } catch {
      // keep plain message
    }

    return {
      hasError: true,
      message: displayMessage,
      isQuota,
    };
  }

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-red-200 rounded-lg p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h1 className="text-base font-semibold text-slate-900">
                {this.state.isQuota ? 'Firestore Daily Quota Reached' : 'Cloud Sync Error'}
              </h1>
              <p className="text-xs text-slate-600 leading-relaxed break-words">
                {this.state.message}
              </p>
              {this.state.isQuota && (
                <p className="text-xs text-slate-500 pt-1">
                  Free-tier daily quota resets at midnight Pacific. You can inspect database usage in{' '}
                  <a
                    href={getFirestoreUpgradeUrl()}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 underline"
                  >
                    Firebase Console
                  </a>
                  .
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reload Workspace</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
