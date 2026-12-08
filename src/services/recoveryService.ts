import { firestoreService } from './firestoreService';
import { getPendingOperations, loadLocalSnapshot, saveLocalSnapshot } from './localPersistence';
import { buildRecoveryPlan, validateWorkspaceState } from '../lib/syncLogic';
import type { ConflictRecord, RecoverySummary, WorkspaceStateSnapshot } from '../state/stateTypes';

export interface WorkspaceRecoveryOutcome {
  snapshot: WorkspaceStateSnapshot | null;
  summary: RecoverySummary | null;
  pendingCount: number;
  conflicts: ConflictRecord[];
  onlineReached: boolean;
  error?: string;
}

export async function executeWorkspaceRecovery(
  userId: string,
  workspaceId: number,
  deviceId: string,
  deviceName: string,
  isSimulatedOffline: boolean
): Promise<WorkspaceRecoveryOutcome> {
  const start = performance.now();

  // 1. Load local snapshot & pending queue from IndexedDB immediately
  const localRaw = await loadLocalSnapshot(userId, deviceId, workspaceId);
  const localValidated = localRaw ? validateWorkspaceState(localRaw) : null;
  const localSnapshot = localValidated?.valid ? localValidated.sanitized! : null;
  const pendingOps = await getPendingOperations(userId, deviceId, workspaceId);

  let cloudSnapshot: WorkspaceStateSnapshot | null = null;
  let conflicts: ConflictRecord[] = [];
  let onlineReached = false;
  let error: string | undefined;

  // 2. If online, fetch latest Cloud Firestore snapshot and conflicts
  const browserOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  if (!isSimulatedOffline && browserOnline) {
    try {
      const res = await firestoreService.getWorkspaceState(userId, workspaceId);
      if (res) {
        const cloudValidated = validateWorkspaceState(res.state);
        cloudSnapshot = cloudValidated.valid ? cloudValidated.sanitized! : res.state;
        conflicts = res.conflicts || [];
        onlineReached = true;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions') || msg.includes('Quota exceeded')) {
        throw err;
      }
      error = msg;
    }
  }

  const recoveryLatencyMs = Math.max(1, Math.round((performance.now() - start) * 10) / 10);

  const plan = buildRecoveryPlan(
    localSnapshot,
    cloudSnapshot,
    pendingOps.length,
    deviceName,
    recoveryLatencyMs
  );

  if (plan.chosenSnapshot && pendingOps.length === 0) {
    await saveLocalSnapshot(userId, deviceId, plan.chosenSnapshot);
  }

  return {
    snapshot: plan.chosenSnapshot,
    summary: plan.summary,
    pendingCount: pendingOps.length,
    conflicts,
    onlineReached,
    error,
  };
}
