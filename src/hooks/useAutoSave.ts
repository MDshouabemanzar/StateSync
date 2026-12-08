import { useCallback } from 'react';
import { useWorkspaceStore } from '../state/workspaceStore';
import type { WorkspaceStateSnapshot } from '../state/stateTypes';

export function useAutoSave() {
  const { updateWorkspaceState, syncStatus, syncMessage, pendingOps, metrics } =
    useWorkspaceStore();

  const updateDebounced = useCallback(
    (updater: (prev: WorkspaceStateSnapshot) => WorkspaceStateSnapshot) => {
      updateWorkspaceState(updater, { debounce: true });
    },
    [updateWorkspaceState]
  );

  const updateImmediate = useCallback(
    (updater: (prev: WorkspaceStateSnapshot) => WorkspaceStateSnapshot) => {
      updateWorkspaceState(updater, { debounce: false });
    },
    [updateWorkspaceState]
  );

  const updateScrollPosition = useCallback(
    (scrollPosition: number) => {
      updateWorkspaceState(
        (prev) => ({
          ...prev,
          ui: { ...prev.ui, scrollPosition: Math.max(0, Math.round(scrollPosition)) },
        }),
        { localOnly: true }
      );
    },
    [updateWorkspaceState]
  );

  return {
    updateDebounced,
    updateImmediate,
    updateScrollPosition,
    syncStatus,
    syncMessage,
    pendingCount: pendingOps.length,
    localSaveLatencyMs: metrics.localSaveLatencyMs,
  };
}
