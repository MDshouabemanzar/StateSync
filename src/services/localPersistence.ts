import { db, makeSnapshotKey, type StoredPendingOpRow } from '../database/stateDatabase';
import type {
  DeviceRecord,
  PendingOperation,
  WorkspaceChanges,
  WorkspaceStateSnapshot,
  WorkspaceSummary,
} from '../state/stateTypes';
import { setMeta, getMeta } from '../database/stateDatabase';

export async function saveLocalSnapshot(
  userId: string,
  deviceId: string,
  snapshot: WorkspaceStateSnapshot
): Promise<{ latencyMs: number }> {
  const start = performance.now();
  const key = makeSnapshotKey(userId, deviceId, snapshot.workspaceId);
  await db.snapshots.put({
    key,
    userId,
    deviceId,
    workspaceId: snapshot.workspaceId,
    version: snapshot.version,
    localSavedAt: new Date().toISOString(),
    snapshot,
  });
  const latencyMs = Math.max(1, Math.round((performance.now() - start) * 10) / 10);
  return { latencyMs };
}

export async function loadLocalSnapshot(
  userId: string,
  deviceId: string,
  workspaceId: number
): Promise<WorkspaceStateSnapshot | null> {
  const key = makeSnapshotKey(userId, deviceId, workspaceId);
  const row = await db.snapshots.get(key);
  return row ? row.snapshot : null;
}

export async function enqueuePendingOperation(
  userId: string,
  op: {
    workspaceId: number;
    deviceId: string;
    deviceName: string;
    baseVersion: number;
    changes: WorkspaceChanges;
    snapshot: WorkspaceStateSnapshot;
  }
): Promise<PendingOperation> {
  // Coalesce if there is already a PENDING operation for the same workspace+device+baseVersion
  const existing = await db.pendingOperations
    .where('workspaceId')
    .equals(op.workspaceId)
    .filter((row) => row.userId === userId && row.deviceId === op.deviceId && row.status === 'PENDING')
    .toArray();

  if (existing.length > 0) {
    const latest = existing[existing.length - 1];
    const mergedChanges: WorkspaceChanges = { ...latest.changes, ...op.changes };
    const updated: StoredPendingOpRow = {
      ...latest,
      changes: mergedChanges,
      snapshot: op.snapshot,
      createdAt: new Date().toISOString(),
    };
    await db.pendingOperations.put(updated);
    return updated;
  }

  const newOp: StoredPendingOpRow = {
    operationId: `op-${op.deviceId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId,
    workspaceId: op.workspaceId,
    deviceId: op.deviceId,
    deviceName: op.deviceName,
    baseVersion: op.baseVersion,
    changes: op.changes,
    snapshot: op.snapshot,
    createdAt: new Date().toISOString(),
    retryCount: 0,
    status: 'PENDING',
  };

  await db.pendingOperations.put(newOp);
  return newOp;
}

export async function getPendingOperations(
  userId: string,
  deviceId: string,
  workspaceId?: number
): Promise<PendingOperation[]> {
  const rows = await db.pendingOperations
    .where('deviceId')
    .equals(deviceId)
    .filter((row) => row.userId === userId && (workspaceId === undefined || row.workspaceId === workspaceId))
    .sortBy('createdAt');
  return rows;
}

export async function updatePendingOperationStatus(
  operationId: string,
  patch: Partial<Pick<PendingOperation, 'status' | 'retryCount' | 'lastError' | 'baseVersion'>>
): Promise<void> {
  await db.pendingOperations.update(operationId, patch);
}

export async function rebasePendingOperations(
  userId: string,
  deviceId: string,
  workspaceId: number,
  acknowledgedBaseVersion: number,
  newBaseVersion: number
): Promise<void> {
  if (newBaseVersion <= acknowledgedBaseVersion) return;
  const rows = await db.pendingOperations
    .where('workspaceId')
    .equals(workspaceId)
    .filter(
      (row) =>
        row.userId === userId &&
        row.deviceId === deviceId &&
        row.status === 'PENDING' &&
        row.baseVersion <= acknowledgedBaseVersion
    )
    .toArray();

  for (const row of rows) {
    await db.pendingOperations.update(row.operationId, { baseVersion: newBaseVersion });
  }
}

export async function removePendingOperation(operationId: string): Promise<void> {
  await db.pendingOperations.delete(operationId);
}

export async function clearWorkspacePendingOperations(
  userId: string,
  deviceId: string,
  workspaceId: number
): Promise<void> {
  const rows = await getPendingOperations(userId, deviceId, workspaceId);
  await db.pendingOperations.bulkDelete(rows.map((r) => r.operationId));
}

export async function saveCachedWorkspaceList(
  userId: string,
  workspaces: WorkspaceSummary[]
): Promise<void> {
  await setMeta(`workspaces:${userId}`, workspaces);
}

export async function loadCachedWorkspaceList(userId: string): Promise<WorkspaceSummary[]> {
  return (await getMeta<WorkspaceSummary[]>(`workspaces:${userId}`)) || [];
}

export async function saveCachedDeviceList(
  userId: string,
  devices: DeviceRecord[]
): Promise<void> {
  await setMeta(`devices:${userId}`, devices);
}

export async function loadCachedDeviceList(userId: string): Promise<DeviceRecord[]> {
  return (await getMeta<DeviceRecord[]>(`devices:${userId}`)) || [];
}
