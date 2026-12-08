import { useState } from 'react';
import { ArrowRight, Cloud, HardDrive, Laptop, RefreshCw, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { useWorkspaceStore } from '../state/workspaceStore';

export function Login() {
  const { signInWithGoogle, authError } = useWorkspaceStore();
  const [submitting, setSubmitting] = useState(false);

  const handleGoogleSignIn = async () => {
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-6 lg:py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
        {/* Left on Desktop, Second on Mobile: Product Positioning */}
        <div className="order-2 lg:order-1 lg:col-span-6 flex flex-col justify-between bg-slate-900 text-white rounded-lg p-6 sm:p-8 lg:p-10">
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <BrandMark className="w-8 h-8" />
              <span className="font-display text-lg font-semibold tracking-tight">
                StateSync Web
              </span>
            </div>

            <div className="space-y-3">
              <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight leading-tight text-balance">
                Workspaces that resume themselves across sessions and devices.
              </h1>
              <p className="text-slate-300 text-sm leading-relaxed max-w-md">
                Capture your active route, editor drafts, workflow stage, selected tasks, and scroll
                context locally in IndexedDB, then save and synchronize cleanly in Cloud Firestore.
              </p>
            </div>
          </div>

          <div className="mt-8 lg:mt-10 pt-6 lg:pt-8 border-t border-slate-800 space-y-5">
            <div className="flex items-start gap-3">
              <HardDrive className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-sm font-medium text-white">Offline-first local persistence</div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Edits commit to IndexedDB immediately and survive browser refreshes or dropped
                  connections.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Cloud className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-sm font-medium text-white">One-click Cloud Firestore save</div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Save your entire workshop—tasks, summaries, notes, stages, and recovery snapshots—to
                  the cloud anytime.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <RefreshCw className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-sm font-medium text-white">
                  Optimistic concurrency & conflict safety
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Stale base versions are detected instead of silently overwriting concurrent device
                  edits.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Laptop className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-sm font-medium text-white">Cross-device reconstruction</div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Pick up on another device with your exact tab, stage, and task selection intact.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right on Desktop, First on Mobile: Firebase Cloud Authentication Card */}
        <div className="order-1 lg:order-2 lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
          <div className="flex items-center gap-2.5 mb-5 lg:hidden">
            <BrandMark className="w-6 h-6" />
            <span className="font-display text-base font-semibold tracking-tight text-slate-900">
              StateSync Web
            </span>
          </div>
          <div className="space-y-2 mb-6">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-100 rounded-md px-2.5 py-1">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Firebase Cloud Authentication</span>
            </div>
            <h2 className="font-display text-2xl font-semibold text-slate-900 pt-2">
              Sign in to your cloud workspace
            </h2>
            <p className="text-sm text-slate-500">
              Authenticate with Google to access your private Cloud Firestore workshops, recovery
              snapshots, and registered devices.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="mb-5 p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700"
            >
              {authError}
            </div>
          )}

          <div className="space-y-4">
            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              disabled={submitting}
              data-testid="google-signin-btn"
              className="w-full flex items-center justify-center gap-3 rounded-md bg-slate-900 px-4 py-3 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                />
              </svg>
              <span>{submitting ? 'Connecting to Google...' : 'Continue with Google'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>

            <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
              Your workshops, tasks, snapshots, and device logs are stored privately under your
              verified account in Cloud Firestore and cached locally in IndexedDB for offline work.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
