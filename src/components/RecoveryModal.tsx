import { X } from 'lucide-react';
import type { RecoverySummary, WorkspaceStateSnapshot } from '../state/stateTypes';

interface RecoveryModalProps {
  open: boolean;
  summary: RecoverySummary | null;
  currentState: WorkspaceStateSnapshot | null;
  onClose: () => void;
}

export function RecoveryModal({ open, summary, currentState, onClose }: RecoveryModalProps) {
  if (!open || !summary || !currentState) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="recovery-modal-title" className="text-base font-semibold text-slate-900">
              State Reconstruction Summary
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Restored {summary.projectName} · {summary.recoveryLatencyMs}ms recovery time
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            aria-label="Close recovery summary"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200 text-sm text-slate-700">
            {summary.note}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
            <div>
              <div className="text-xs text-slate-500">Source</div>
              <div className="font-medium text-slate-900 mt-0.5">{summary.sourceDeviceName}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Cloud Version</div>
              <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                {summary.cloudVersion !== null ? `v${summary.cloudVersion}` : 'Unreachable'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Local Version</div>
              <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                v{summary.localVersion}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Workflow Stage</div>
              <div className="font-medium text-slate-900 capitalize mt-0.5">
                {summary.workflowStage}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Active Tab</div>
              <div className="font-medium text-slate-900 capitalize mt-0.5">{summary.activeTab}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Pending Local Ops</div>
              <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                {summary.pendingCount}
              </div>
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-500 mb-2">
              Reconstructed Snapshot Payload
            </div>
            <pre className="p-3.5 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto max-h-56">
              {JSON.stringify(
                {
                  workspaceId: currentState.workspaceId,
                  version: currentState.version,
                  currentPage: currentState.currentPage,
                  activeTab: currentState.activeTab,
                  workflowStage: currentState.workflowStage,
                  selectedTasks: currentState.selectedTasks,
                  scrollPosition: currentState.ui.scrollPosition,
                  updatedAt: currentState.updatedAt,
                },
                null,
                2
              )}
            </pre>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
          >
            Continue Working
          </button>
        </div>
      </div>
    </div>
  );
}
