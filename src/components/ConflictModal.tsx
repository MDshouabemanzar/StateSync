import { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import type { ConflictRecord, ConflictResolutionStrategy } from '../state/stateTypes';

interface ConflictModalProps {
  conflict: ConflictRecord | null;
  onResolve: (strategy: ConflictResolutionStrategy, customEditorContent?: string) => Promise<boolean>;
  onClose: () => void;
}

export function ConflictModal({ conflict, onResolve, onClose }: ConflictModalProps) {
  const [submitting, setSubmitting] = useState(false);

  if (!conflict) return null;

  const handleChoose = async (strategy: ConflictResolutionStrategy) => {
    setSubmitting(true);
    try {
      await onResolve(strategy);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-modal-title"
      data-testid="conflict-modal"
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-red-50/60">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" aria-hidden="true" />
            <div>
              <h2 id="conflict-modal-title" className="text-base font-semibold text-slate-900">
                Synchronization Conflict Detected
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Local changes based on <span className="font-mono">v{conflict.baseVersion}</span>{' '}
                conflict with cloud <span className="font-mono">v{conflict.serverVersion}</span>{' '}
                (Conflicted fields: {conflict.conflictedFields.join(', ')})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-white/60"
            aria-label="Close conflict modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 max-h-[65vh] overflow-y-auto">
          {/* Cloud Server Version */}
          <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50/50">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <span className="text-sm font-semibold text-slate-900">
                Cloud Version (v{conflict.serverVersion})
              </span>
              <span className="text-xs text-slate-500">
                {conflict.serverState.sourceDeviceName || 'Other device'}
              </span>
            </div>

            <div className="text-xs text-slate-600 space-y-1">
              <div>
                Workflow Stage:{' '}
                <span className="font-medium text-slate-900 capitalize">
                  {conflict.serverState.workflowStage}
                </span>
              </div>
              <div>
                Selected Tasks:{' '}
                <span className="font-mono tabular-nums text-slate-900">
                  [{conflict.serverState.selectedTasks.join(', ')}]
                </span>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-500 mb-1.5">Editor Content</div>
              <pre className="p-3 rounded-md bg-white border border-slate-200 text-xs text-slate-800 whitespace-pre-wrap font-sans min-h-[120px]">
                {conflict.serverState.editorContent}
              </pre>
            </div>
          </div>

          {/* Local Incoming Version */}
          <div className="border border-amber-200 rounded-lg p-4 space-y-3 bg-amber-50/30">
            <div className="flex items-center justify-between border-b border-amber-200 pb-2.5">
              <span className="text-sm font-semibold text-slate-900">
                Your Local Edit (base v{conflict.baseVersion})
              </span>
              <span className="text-xs text-slate-500">{conflict.deviceName}</span>
            </div>

            <div className="text-xs text-slate-600 space-y-1">
              <div>
                Workflow Stage:{' '}
                <span className="font-medium text-slate-900 capitalize">
                  {conflict.incomingSnapshot.workflowStage}
                </span>
              </div>
              <div>
                Selected Tasks:{' '}
                <span className="font-mono tabular-nums text-slate-900">
                  [{conflict.incomingSnapshot.selectedTasks.join(', ')}]
                </span>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-500 mb-1.5">Editor Content</div>
              <pre className="p-3 rounded-md bg-white border border-amber-200 text-xs text-slate-800 whitespace-pre-wrap font-sans min-h-[120px]">
                {conflict.incomingSnapshot.editorContent}
              </pre>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleChoose('SERVER')}
            className="px-4 py-2 rounded-md border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
          >
            Accept Cloud (v{conflict.serverVersion})
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleChoose('LOCAL')}
            className="px-4 py-2 rounded-md border border-slate-300 bg-white text-slate-900 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
          >
            Keep Local Edit
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleChoose('KEEP_BOTH')}
            className="px-4 py-2 rounded-md bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
          >
            Merge Both
          </button>
        </div>
      </div>
    </div>
  );
}
