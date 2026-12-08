import {
  getPendingOperations,
  rebasePendingOperations,
  removePendingOperation,
  saveLocalSnapshot,
  updatePendingOperationStatus,
} from './localPersistence';
import { DeviceRevokedError, firestoreService } from './firestoreService';
import { computeRetryDelayMs } from '../lib/syncLogic';
import type { ConflictRecord, WorkspaceStateSnapshot } from '../state/stateTypes';

export interface SyncCycleResult {
  syncedCount: number;
  conflict?: ConflictRecord;
  latestState?: WorkspaceStateSnapshot;
  syncLatencyMs?: number;
  error?: string;
}

export async function flushPendingOperations(
  userId: string,
  deviceId: string,
  deviceType: 'desktop' | 'tablet' | 'mobile',
  isOffline: boolean,
  workspaceId?: number
): Promise<SyncCycleResult> {
  if (isOffline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { syncedCount: 0 };
  }

  const queue = await getPendingOperations(userId, deviceId, workspaceId);
  if (queue.length === 0) {
    return { syncedCount: 0 };
  }

  let syncedCount = 0;
  let latestState: WorkspaceStateSnapshot | undefined;
  const start = performance.now();

  for (const op of queue) {
    await updatePendingOperationStatus(op.operationId, { status: 'SYNCING' });

    try {
      const response = await firestoreService.syncOperation(userId, {
        workspaceId: op.workspaceId,
        deviceId: op.deviceId,
        deviceName: op.deviceName,
        deviceType,
        operationId: op.operationId,
        baseVersion: op.baseVersion,
        changes: op.changes,
        snapshot: op.snapshot,
      });

      if (response.status === 'SYNCED' && response.state) {
        await removePendingOperation(op.operationId);
        await rebasePendingOperations(
          userId,
          deviceId,
          op.workspaceId,
          op.baseVersion,
          response.state.version
        );
        await saveLocalSnapshot(userId, deviceId, response.state);
        latestState = response.state;
        syncedCount += 1;
      } else if (response.status === 'CONFLICT' && response.conflict) {
        await updatePendingOperationStatus(op.operationId, {
          status: 'FAILED',
          lastError: `Version conflict against cloud v${response.conflict.serverVersion}`,
        });

        return {
          syncedCount,
          conflict: response.conflict,
          latestState,
        };
      }
    } catch (err) {
      if (err instanceof DeviceRevokedError) {
        await updatePendingOperationStatus(op.operationId, {
          status: 'FAILED',
          lastError: err.message,
        });
        return {
          syncedCount,
          error: err.message,
        };
      }

      const message = err instanceof Error ? err.message : 'Cloud sync error';
      // Permission/quota failures should surface immediately instead of silent retry loops
      if (
        message.includes('Missing or insufficient permissions') ||
        message.includes('permission-denied') ||
        message.includes('Quota exceeded')
      ) {
        await updatePendingOperationStatus(op.operationId, {
          status: 'FAILED',
          lastError: message,
        });
        throw err;
      }

      const nextRetry = op.retryCount + 1;
      await updatePendingOperationStatus(op.operationId, {
        status: 'PENDING',
        retryCount: nextRetry,
        lastError: message,
      });

      const delay = computeRetryDelayMs(nextRetry);
      return {
        syncedCount,
        error: `Sync paused (${message}). Retry scheduled in ${Math.round(delay / 1000)}s.`,
      };
    }
  }

  const syncLatencyMs = Math.max(1, Math.round((performance.now() - start) * 10) / 10);
  return { syncedCount, latestState, syncLatencyMs };
}
