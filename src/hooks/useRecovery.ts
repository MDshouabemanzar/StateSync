import { useEffect, useRef } from 'react';
import { useWorkspaceStore } from '../state/workspaceStore';

export function useRecovery(scrollContainerRef: React.RefObject<HTMLDivElement | null>) {
  const { currentState, recoverySummary, dismissRecoverySummary, loadingWorkspace } =
    useWorkspaceStore();
  const restoredForVersionRef = useRef<string | null>(null);

  useEffect(() => {
    if (!currentState || loadingWorkspace) return;
    const key = `${currentState.workspaceId}:${currentState.version}:${currentState.sourceDeviceId}`;
    if (restoredForVersionRef.current === key) return;

    const targetScroll = currentState.ui?.scrollPosition ?? 0;
    const el = scrollContainerRef.current;
    if (el && targetScroll > 0) {
      requestAnimationFrame(() => {
        el.scrollTop = targetScroll;
      });
    }
    restoredForVersionRef.current = key;
  }, [currentState, loadingWorkspace, scrollContainerRef]);

  return {
    recoverySummary,
    dismissRecoverySummary,
  };
}
