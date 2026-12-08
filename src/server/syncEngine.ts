import { getDb } from './db.ts';
import {
  analyzeConcurrencyConflict,
  applyStateChanges,
  mergeSnapshots,
  validateWorkspaceState,
} from '../lib/syncLogic.ts';
import type {
  ConflictRecord,
  ConflictResolutionStrategy,
  WorkspaceChanges,
  WorkspaceStateSnapshot,
} from '../state/stateTypes.ts';

export interface SyncOperationInput {
  workspaceId: number;
  deviceId: string;
  deviceName?: string;
  operationId: string;
  baseVersion: number;
  changes: WorkspaceChanges;
}

export interface SyncResultPayload {
  statusCode: number;
  body: {
    success: boolean;
    status: 'SYNCED' | 'CONFLICT' | 'ERROR';
    newVersion?: number;
    serverVersion?: number;
    conflictId?: number;
    conflictedFields?: string[];
    serverState?: WorkspaceStateSnapshot;
    state?: WorkspaceStateSnapshot;
    idempotentReplay?: boolean;
    message?: string;
  };
  broadcastEvent?: {
    userId: number;
    type: 'state:updated' | 'conflict:detected';
    workspaceId: number;
    version: number;
    deviceId: string;
    deviceName: string;
  };
}

function ensureDeviceSeen(userId: number, deviceId: string, deviceName: string, isSync: boolean): void {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT id, revoked_at FROM devices WHERE id = ? AND user_id = ?')
    .get(deviceId, userId) as { id: string; revoked_at: string | null } | undefined;

  if (!existing) {
    const inferredType = deviceName.toLowerCase().includes('tablet') || deviceName.toLowerCase().includes('ipad')
      ? 'tablet'
      : deviceName.toLowerCase().includes('phone') || deviceName.toLowerCase().includes('mobile')
        ? 'mobile'
        : 'desktop';
    db.prepare(
      'INSERT INTO devices (id, user_id, device_name, device_type, last_seen, last_sync_at, revoked_at, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)'
    ).run(deviceId, userId, deviceName, inferredType, now, isSync ? now : null, now);
  } else if (!existing.revoked_at) {
    if (isSync) {
      db.prepare('UPDATE devices SET last_seen = ?, last_sync_at = ? WHERE id = ? AND user_id = ?').run(
        now,
        now,
        deviceId,
        userId
      );
    } else {
      db.prepare('UPDATE devices SET last_seen = ? WHERE id = ? AND user_id = ?').run(
        now,
        deviceId,
        userId
      );
    }
  }
}

export function processSyncOperation(userId: number, input: SyncOperationInput): SyncResultPayload {
  const db = getDb();
  const workspaceId = Number(input.workspaceId);
  const baseVersion = Number(input.baseVersion);
  const operationId = String(input.operationId || '').trim();
  const deviceId = String(input.deviceId || 'device-web').trim().slice(0, 80);
  const deviceName = String(input.deviceName || 'Web Browser').trim().slice(0, 120);

  if (!Number.isInteger(workspaceId) || workspaceId <= 0 || !operationId || !Number.isInteger(baseVersion)) {
    return {
      statusCode: 400,
      body: { success: false, status: 'ERROR', message: 'Invalid sync payload' },
    };
  }

  const workspace = db
    .prepare('SELECT id, user_id, name, current_version FROM workspaces WHERE id = ?')
    .get(workspaceId) as
    | { id: number; user_id: number; name: string; current_version: number }
    | undefined;

  if (!workspace) {
    return {
      statusCode: 404,
      body: { success: false, status: 'ERROR', message: 'Workspace not found' },
    };
  }

  if (workspace.user_id !== userId) {
    return {
      statusCode: 403,
      body: { success: false, status: 'ERROR', message: 'Forbidden: workspace belongs to another user' },
    };
  }

  // Idempotency check
  const processed = db
    .prepare('SELECT response_json FROM processed_operations WHERE workspace_id = ? AND operation_id = ?')
    .get(workspaceId, operationId) as { response_json: string } | undefined;

  if (processed) {
    const cached = JSON.parse(processed.response_json) as SyncResultPayload['body'];
    return {
      statusCode: cached.status === 'CONFLICT' ? 409 : 200,
      body: { ...cached, idempotentReplay: true },
    };
  }

  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    // Re-read inside transaction
    const currentWs = db
      .prepare('SELECT current_version FROM workspaces WHERE id = ?')
      .get(workspaceId) as { current_version: number };

    const latestStateRow = db
      .prepare('SELECT state_data FROM workspace_states WHERE workspace_id = ? AND version = ?')
      .get(workspaceId, currentWs.current_version) as { state_data: string } | undefined;

    if (!latestStateRow) {
      db.exec('ROLLBACK');
      return {
        statusCode: 500,
        body: { success: false, status: 'ERROR', message: 'Latest workspace snapshot missing' },
      };
    }

    const serverSnapshot = JSON.parse(latestStateRow.state_data) as WorkspaceStateSnapshot;

    // Case 1: Versions match -> apply cleanly and increment version
    if (baseVersion === currentWs.current_version) {
      const nextVersion = currentWs.current_version + 1;
      const nextSnapshot = applyStateChanges(serverSnapshot, input.changes || {}, nextVersion, {
        deviceId,
        deviceName,
      });

      const validation = validateWorkspaceState(nextSnapshot);
      if (!validation.valid || !validation.sanitized) {
        db.exec('ROLLBACK');
        return {
          statusCode: 422,
          body: {
            success: false,
            status: 'ERROR',
            message: validation.error || 'State validation failed',
          },
        };
      }

      const serialized = JSON.stringify(validation.sanitized);
      db.prepare(
        'INSERT INTO workspace_states (workspace_id, version, state_data, device_id, device_name, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(workspaceId, nextVersion, serialized, deviceId, deviceName, now);

      db.prepare('UPDATE workspaces SET current_version = ?, name = ?, updated_at = ? WHERE id = ?').run(
        nextVersion,
        validation.sanitized.projectName,
        now,
        workspaceId
      );

      db.prepare(
        'INSERT INTO sync_logs (workspace_id, device_id, device_name, operation_id, status, version, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        workspaceId,
        deviceId,
        deviceName,
        operationId,
        'SYNCED',
        nextVersion,
        `Synced changes from ${deviceName} to v${nextVersion}`,
        now
      );

      ensureDeviceSeen(userId, deviceId, deviceName, true);

      const responseBody: SyncResultPayload['body'] = {
        success: true,
        status: 'SYNCED',
        newVersion: nextVersion,
        state: validation.sanitized,
      };

      db.prepare(
        'INSERT INTO processed_operations (workspace_id, operation_id, response_json, created_at) VALUES (?, ?, ?, ?)'
      ).run(workspaceId, operationId, JSON.stringify(responseBody), now);

      db.exec('COMMIT');

      return {
        statusCode: 200,
        body: responseBody,
        broadcastEvent: {
          userId,
          type: 'state:updated',
          workspaceId,
          version: nextVersion,
          deviceId,
          deviceName,
        },
      };
    }

    // Case 2: Stale baseVersion -> fetch ancestor snapshot and check whether safe field-level merge is possible
    const ancestorRow = db
      .prepare('SELECT state_data FROM workspace_states WHERE workspace_id = ? AND version = ?')
      .get(workspaceId, baseVersion) as { state_data: string } | undefined;

    const ancestorSnapshot = ancestorRow
      ? (JSON.parse(ancestorRow.state_data) as WorkspaceStateSnapshot)
      : undefined;

    const analysis = analyzeConcurrencyConflict(serverSnapshot, input.changes || {}, ancestorSnapshot);

    if (!analysis.hasConflict && analysis.autoMergedSnapshot) {
      const nextVersion = currentWs.current_version + 1;
      const merged: WorkspaceStateSnapshot = {
        ...analysis.autoMergedSnapshot,
        version: nextVersion,
        updatedAt: now,
        sourceDeviceId: deviceId,
        sourceDeviceName: deviceName,
      };
      const serialized = JSON.stringify(merged);

      db.prepare(
        'INSERT INTO workspace_states (workspace_id, version, state_data, device_id, device_name, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(workspaceId, nextVersion, serialized, deviceId, deviceName, now);

      db.prepare('UPDATE workspaces SET current_version = ?, updated_at = ? WHERE id = ?').run(
        nextVersion,
        now,
        workspaceId
      );

      db.prepare(
        'INSERT INTO sync_logs (workspace_id, device_id, device_name, operation_id, status, version, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        workspaceId,
        deviceId,
        deviceName,
        operationId,
        'SYNCED',
        nextVersion,
        `Auto-merged non-overlapping changes from ${deviceName} (base v${baseVersion} -> v${nextVersion})`,
        now
      );

      ensureDeviceSeen(userId, deviceId, deviceName, true);

      const responseBody: SyncResultPayload['body'] = {
        success: true,
        status: 'SYNCED',
        newVersion: nextVersion,
        state: merged,
      };

      db.prepare(
        'INSERT INTO processed_operations (workspace_id, operation_id, response_json, created_at) VALUES (?, ?, ?, ?)'
      ).run(workspaceId, operationId, JSON.stringify(responseBody), now);

      db.exec('COMMIT');

      return {
        statusCode: 200,
        body: responseBody,
        broadcastEvent: {
          userId,
          type: 'state:updated',
          workspaceId,
          version: nextVersion,
          deviceId,
          deviceName,
        },
      };
    }

    // True conflict detected -> preserve both versions and create conflict record
    const baseForIncoming = ancestorSnapshot ?? serverSnapshot;
    const incomingSnapshot = applyStateChanges(baseForIncoming, input.changes || {}, baseVersion, {
      deviceId,
      deviceName,
    });

    const conflictInsert = db
      .prepare(
        `INSERT INTO state_conflicts
        (workspace_id, operation_id, device_id, device_name, base_version, server_version, server_state, incoming_changes, incoming_snapshot, conflicted_fields, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'UNRESOLVED', ?)`
      )
      .run(
        workspaceId,
        operationId,
        deviceId,
        deviceName,
        baseVersion,
        currentWs.current_version,
        JSON.stringify(serverSnapshot),
        JSON.stringify(input.changes || {}),
        JSON.stringify(incomingSnapshot),
        JSON.stringify(analysis.conflictedFields),
        now
      );

    const conflictId = Number(conflictInsert.lastInsertRowid);

    db.prepare(
      'INSERT INTO sync_logs (workspace_id, device_id, device_name, operation_id, status, version, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      workspaceId,
      deviceId,
      deviceName,
      operationId,
      'CONFLICT',
      currentWs.current_version,
      `Conflict detected from ${deviceName}: base v${baseVersion} vs server v${currentWs.current_version} (${analysis.conflictedFields.join(', ')})`,
      now
    );

    ensureDeviceSeen(userId, deviceId, deviceName, false);

    const conflictBody: SyncResultPayload['body'] = {
      success: false,
      status: 'CONFLICT',
      serverVersion: currentWs.current_version,
      conflictId,
      conflictedFields: analysis.conflictedFields,
      serverState: serverSnapshot,
      message: `Workspace was modified on another device (${serverSnapshot.sourceDeviceName || 'cloud'}). Base v${baseVersion} conflicts with server v${currentWs.current_version}.`,
    };

    db.prepare(
      'INSERT INTO processed_operations (workspace_id, operation_id, response_json, created_at) VALUES (?, ?, ?, ?)'
    ).run(workspaceId, operationId, JSON.stringify(conflictBody), now);

    db.exec('COMMIT');

    return {
      statusCode: 409,
      body: conflictBody,
      broadcastEvent: {
        userId,
        type: 'conflict:detected',
        workspaceId,
        version: currentWs.current_version,
        deviceId,
        deviceName,
      },
    };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
}

export function resolveConflictInDb(
  userId: number,
  workspaceId: number,
  conflictId: number,
  strategy: ConflictResolutionStrategy,
  deviceId: string,
  deviceName: string,
  customEditorContent?: string
): {
  statusCode: number;
  body: Record<string, unknown>;
  broadcastEvent?: SyncResultPayload['broadcastEvent'];
} {
  const db = getDb();
  const workspace = db
    .prepare('SELECT id, user_id, current_version FROM workspaces WHERE id = ?')
    .get(workspaceId) as { id: number; user_id: number; current_version: number } | undefined;

  if (!workspace) return { statusCode: 404, body: { error: 'Workspace not found' } };
  if (workspace.user_id !== userId) return { statusCode: 403, body: { error: 'Forbidden' } };

  const conflictRow = db
    .prepare('SELECT * FROM state_conflicts WHERE id = ? AND workspace_id = ?')
    .get(conflictId, workspaceId) as
    | {
        id: number;
        server_state: string;
        incoming_snapshot: string;
        status: string;
      }
    | undefined;

  if (!conflictRow) return { statusCode: 404, body: { error: 'Conflict record not found' } };

  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const wsRow = db
      .prepare('SELECT current_version FROM workspaces WHERE id = ?')
      .get(workspaceId) as { current_version: number };

    const latestRow = db
      .prepare('SELECT state_data FROM workspace_states WHERE workspace_id = ? AND version = ?')
      .get(workspaceId, wsRow.current_version) as { state_data: string };

    const latestServer = JSON.parse(latestRow.state_data) as WorkspaceStateSnapshot;
    const incoming = JSON.parse(conflictRow.incoming_snapshot) as WorkspaceStateSnapshot;

    let resolvedState = mergeSnapshots(latestServer, incoming, strategy);
    if (typeof customEditorContent === 'string') {
      resolvedState = { ...resolvedState, editorContent: customEditorContent };
    }

    const nextVersion = wsRow.current_version + 1;
    resolvedState = {
      ...resolvedState,
      version: nextVersion,
      updatedAt: now,
      sourceDeviceId: deviceId,
      sourceDeviceName: deviceName,
    };

    const validated = validateWorkspaceState(resolvedState);
    if (!validated.valid || !validated.sanitized) {
      db.exec('ROLLBACK');
      return { statusCode: 422, body: { error: validated.error || 'Invalid merged state' } };
    }

    db.prepare(
      'INSERT INTO workspace_states (workspace_id, version, state_data, device_id, device_name, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(workspaceId, nextVersion, JSON.stringify(validated.sanitized), deviceId, deviceName, now);

    db.prepare('UPDATE workspaces SET current_version = ?, updated_at = ? WHERE id = ?').run(
      nextVersion,
      now,
      workspaceId
    );

    db.prepare(
      `UPDATE state_conflicts
       SET status = 'RESOLVED', resolution_strategy = ?, resolved_at = ?
       WHERE id = ? AND workspace_id = ?`
    ).run(strategy, now, conflictId, workspaceId);

    db.prepare(
      'INSERT INTO sync_logs (workspace_id, device_id, device_name, operation_id, status, version, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      workspaceId,
      deviceId,
      deviceName,
      `resolve-${conflictId}-${Date.now()}`,
      'RESOLVED',
      nextVersion,
      `Resolved conflict #${conflictId} using ${strategy} strategy -> v${nextVersion}`,
      now
    );

    ensureDeviceSeen(userId, deviceId, deviceName, true);
    db.exec('COMMIT');

    return {
      statusCode: 200,
      body: {
        success: true,
        newVersion: nextVersion,
        state: validated.sanitized,
      },
      broadcastEvent: {
        userId,
        type: 'state:updated',
        workspaceId,
        version: nextVersion,
        deviceId,
        deviceName,
      },
    };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
}

export function mapConflictRow(row: Record<string, unknown>, workspaceName?: string): ConflictRecord {
  return {
    id: Number(row.id),
    workspaceId: Number(row.workspace_id),
    workspaceName,
    operationId: String(row.operation_id),
    deviceId: String(row.device_id),
    deviceName: String(row.device_name),
    baseVersion: Number(row.base_version),
    serverVersion: Number(row.server_version),
    serverState: JSON.parse(String(row.server_state)) as WorkspaceStateSnapshot,
    incomingChanges: JSON.parse(String(row.incoming_changes)),
    incomingSnapshot: JSON.parse(String(row.incoming_snapshot)) as WorkspaceStateSnapshot,
    conflictedFields: JSON.parse(String(row.conflicted_fields)) as string[],
    status: String(row.status) as 'UNRESOLVED' | 'RESOLVED',
    resolutionStrategy: row.resolution_strategy
      ? (String(row.resolution_strategy) as ConflictResolutionStrategy)
      : undefined,
    createdAt: String(row.created_at),
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
  };
}
