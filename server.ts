import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { WebSocketServer, WebSocket } from 'ws';
import { getDb, hashPassword, verifyPassword } from './src/server/db.ts';
import {
  clearSessionCookie,
  createSession,
  extractTokenFromRequest,
  requireAuth,
  setSessionCookie,
  verifyUserFromToken,
  type AuthenticatedRequest,
} from './src/server/auth.ts';
import {
  mapConflictRow,
  processSyncOperation,
  resolveConflictInDb,
  type SyncResultPayload,
} from './src/server/syncEngine.ts';
import { validateWorkspaceState } from './src/lib/syncLogic.ts';
import type {
  DeviceRecord,
  SnapshotHistoryItem,
  SyncLogRecord,
  WorkspaceStateSnapshot,
  WorkspaceSummary,
} from './src/state/stateTypes.ts';

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  getDb();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const userSockets = new Map<number, Set<WebSocket>>();

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    // Authenticate WebSocket via cookie
    const cookieHeader = request.headers.cookie || '';
    const tokenMatch = cookieHeader.match(/(?:^|;\s*)statesync_session=([^;]+)/);
    const rawToken = tokenMatch ? decodeURIComponent(tokenMatch[1]) : null;
    const verified = rawToken ? verifyUserFromToken(rawToken) : null;

    if (!verified) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      const userId = verified.user.id;
      if (!userSockets.has(userId)) {
        userSockets.set(userId, new Set());
      }
      userSockets.get(userId)!.add(ws);

      ws.send(JSON.stringify({ type: 'ws:connected', userId }));

      ws.on('close', () => {
        const set = userSockets.get(userId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) userSockets.delete(userId);
        }
      });
    });
  });

  function broadcastSyncEvent(event?: SyncResultPayload['broadcastEvent']) {
    if (!event) return;
    const sockets = userSockets.get(event.userId);
    if (!sockets) return;
    const payload = JSON.stringify(event);
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'StateSync Web', timestamp: new Date().toISOString() });
  });

  // Authentication routes
  app.post('/api/auth/register', (req, res) => {
    const { email, name, password, deviceId, deviceName, deviceType } = req.body || {};
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const displayName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!displayName) {
      res.status(400).json({ error: 'Please enter your full name.' });
      return;
    }
    if (rawPassword.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const passHash = hashPassword(rawPassword);
    const devId = typeof deviceId === 'string' && deviceId.trim() ? deviceId.trim().slice(0, 80) : `device-${Date.now()}`;
    const devName = typeof deviceName === 'string' && deviceName.trim() ? deviceName.trim().slice(0, 120) : 'Primary Browser';
    const devType = deviceType === 'tablet' || deviceType === 'mobile' ? deviceType : 'desktop';

    const userRes = db
      .prepare('INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)')
      .run(normalizedEmail, displayName, passHash, now);
    const userId = Number(userRes.lastInsertRowid);

    db.prepare(
      'INSERT INTO devices (id, user_id, device_name, device_type, last_seen, last_sync_at, revoked_at, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)'
    ).run(devId, userId, devName, devType, now, now, now);

    const token = createSession(userId, devId);
    setSessionCookie(req, res, token);

    res.status(201).json({
      user: { id: userId, email: normalizedEmail, name: displayName },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password, deviceId, deviceName, deviceType } = req.body || {};
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (!normalizedEmail || !rawPassword) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const db = getDb();
    const userRow = db
      .prepare('SELECT id, email, name, password_hash FROM users WHERE email = ?')
      .get(normalizedEmail) as
      | { id: number; email: string; name: string; password_hash: string }
      | undefined;

    if (!userRow || !verifyPassword(rawPassword, userRow.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const devId = typeof deviceId === 'string' && deviceId.trim() ? deviceId.trim().slice(0, 80) : 'device-web';
    const devName = typeof deviceName === 'string' && deviceName.trim() ? deviceName.trim().slice(0, 120) : 'Web Browser';
    const devType = deviceType === 'tablet' || deviceType === 'mobile' ? deviceType : 'desktop';
    const now = new Date().toISOString();

    const existingDevice = db
      .prepare('SELECT id, revoked_at FROM devices WHERE id = ? AND user_id = ?')
      .get(devId, userRow.id) as { id: string; revoked_at: string | null } | undefined;

    if (!existingDevice) {
      db.prepare(
        'INSERT INTO devices (id, user_id, device_name, device_type, last_seen, last_sync_at, revoked_at, created_at) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)'
      ).run(devId, userRow.id, devName, devType, now, now);
    } else if (!existingDevice.revoked_at) {
      db.prepare('UPDATE devices SET last_seen = ? WHERE id = ? AND user_id = ?').run(now, devId, userRow.id);
    }

    const token = createSession(userRow.id, devId);
    setSessionCookie(req, res, token);

    res.json({
      user: { id: userRow.id, email: userRow.email, name: userRow.name },
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const rawToken = extractTokenFromRequest(req);
    if (rawToken) {
      const verified = verifyUserFromToken(rawToken);
      if (verified) {
        getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(verified.tokenHash);
      }
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/session', (req, res) => {
    const rawToken = extractTokenFromRequest(req);
    if (!rawToken) {
      res.json({ authenticated: false, user: null });
      return;
    }
    const verified = verifyUserFromToken(rawToken);
    if (!verified) {
      res.json({ authenticated: false, user: null });
      return;
    }

    const deviceIdHeader = req.headers['x-device-id'];
    if (typeof deviceIdHeader === 'string' && deviceIdHeader.trim()) {
      const device = getDb()
        .prepare('SELECT revoked_at FROM devices WHERE id = ? AND user_id = ?')
        .get(deviceIdHeader.trim(), verified.user.id) as { revoked_at: string | null } | undefined;
      if (device && device.revoked_at) {
        res.status(403).json({
          error: 'This device session has been revoked. Please sign in or re-register the device.',
          code: 'DEVICE_REVOKED',
        });
        return;
      }
    }

    res.json({ authenticated: true, user: verified.user });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // Workspaces list
  app.get('/api/workspaces', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;

    const rows = db
      .prepare(
        `SELECT w.id, w.name, w.description, w.current_version, w.updated_at, ws.state_data,
         (SELECT COUNT(*) FROM state_conflicts c WHERE c.workspace_id = w.id AND c.status = 'UNRESOLVED') as unresolved_conflicts
         FROM workspaces w
         LEFT JOIN workspace_states ws ON ws.workspace_id = w.id AND ws.version = w.current_version
         WHERE w.user_id = ?
         ORDER BY w.updated_at DESC`
      )
      .all(userId) as Array<{
      id: number;
      name: string;
      description: string;
      current_version: number;
      updated_at: string;
      state_data: string | null;
      unresolved_conflicts: number;
    }>;

    const summaries: WorkspaceSummary[] = rows.map((r) => {
      const parsed = r.state_data ? (JSON.parse(r.state_data) as WorkspaceStateSnapshot) : null;
      const tasks = parsed?.tasks || [];
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        currentVersion: r.current_version,
        updatedAt: r.updated_at,
        workflowStage: parsed?.workflowStage || 'planning',
        taskCount: tasks.length,
        completedTaskCount: tasks.filter((t) => t.completed).length,
        hasConflict: Number(r.unresolved_conflicts) > 0,
      };
    });

    res.json({ workspaces: summaries });
  });

  // Create workspace
  app.post('/api/workspaces', requireAuth, (req: AuthenticatedRequest, res) => {
    const { name, description, deviceId, deviceName } = req.body || {};
    const projectName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
    const projectDesc = typeof description === 'string' ? description.trim().slice(0, 300) : '';

    if (!projectName) {
      res.status(400).json({ error: 'Project name is required.' });
      return;
    }

    const db = getDb();
    const userId = req.user!.id;
    const now = new Date().toISOString();
    const devId = typeof deviceId === 'string' && deviceId.trim() ? deviceId.trim() : 'device-web';
    const devName = typeof deviceName === 'string' && deviceName.trim() ? deviceName.trim() : 'Web Browser';

    db.exec('BEGIN IMMEDIATE');
    try {
      const wsRes = db
        .prepare(
          'INSERT INTO workspaces (user_id, name, description, current_version, updated_at, created_at) VALUES (?, ?, ?, 1, ?, ?)'
        )
        .run(userId, projectName, projectDesc, now, now);
      const workspaceId = Number(wsRes.lastInsertRowid);

      const initialSnapshot: WorkspaceStateSnapshot = {
        workspaceId,
        activeProjectId: workspaceId,
        projectName,
        currentPage: `/workspace/${workspaceId}`,
        activeTab: 'overview',
        workflowStage: 'planning',
        selectedTasks: [],
        taskFilter: 'all',
        taskStageFilter: 'all',
        taskSort: 'order',
        searchQuery: '',
        editorContent: projectDesc || '',
        notesContent: '',
        tasks: [],
        ui: { sidebarOpen: true, scrollPosition: 0 },
        version: 1,
        updatedAt: now,
        sourceDeviceId: devId,
        sourceDeviceName: devName,
      };

      db.prepare(
        'INSERT INTO workspace_states (workspace_id, version, state_data, device_id, device_name, created_at) VALUES (?, 1, ?, ?, ?, ?)'
      ).run(workspaceId, JSON.stringify(initialSnapshot), devId, devName, now);

      db.prepare(
        'INSERT INTO sync_logs (workspace_id, device_id, device_name, operation_id, status, version, message, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
      ).run(
        workspaceId,
        devId,
        devName,
        `create-ws-${workspaceId}-${Date.now()}`,
        'SYNCED',
        `Created workspace "${projectName}" at v1`,
        now
      );

      db.exec('COMMIT');

      res.status(201).json({
        workspace: {
          id: workspaceId,
          name: projectName,
          description: projectDesc,
          currentVersion: 1,
          updatedAt: now,
          workflowStage: 'planning',
          taskCount: 0,
          completedTaskCount: 0,
          hasConflict: false,
        },
        state: initialSnapshot,
      });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  });

  // Fetch latest workspace state
  app.get('/api/workspaces/:id/state', requireAuth, (req: AuthenticatedRequest, res) => {
    const workspaceId = Number(req.params.id);
    if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
      res.status(400).json({ error: 'Invalid workspace id' });
      return;
    }

    const db = getDb();
    const ws = db
      .prepare('SELECT id, user_id, name, description, current_version FROM workspaces WHERE id = ?')
      .get(workspaceId) as
      | { id: number; user_id: number; name: string; description: string; current_version: number }
      | undefined;

    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    if (ws.user_id !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const row = db
      .prepare('SELECT state_data FROM workspace_states WHERE workspace_id = ? AND version = ?')
      .get(workspaceId, ws.current_version) as { state_data: string } | undefined;

    if (!row) {
      res.status(404).json({ error: 'Snapshot not found' });
      return;
    }

    const conflicts = db
      .prepare('SELECT * FROM state_conflicts WHERE workspace_id = ? AND status = ? ORDER BY id DESC')
      .all(workspaceId, 'UNRESOLVED') as Array<Record<string, unknown>>;

    res.json({
      workspace: {
        id: ws.id,
        name: ws.name,
        description: ws.description,
        currentVersion: ws.current_version,
      },
      state: JSON.parse(row.state_data) as WorkspaceStateSnapshot,
      conflicts: conflicts.map((c) => mapConflictRow(c, ws.name)),
    });
  });

  // Version-checked direct state PUT
  app.put('/api/workspaces/:id/state', requireAuth, (req: AuthenticatedRequest, res) => {
    const workspaceId = Number(req.params.id);
    const { deviceId, deviceName, operationId, baseVersion, changes } = req.body || {};

    const result = processSyncOperation(req.user!.id, {
      workspaceId,
      deviceId: deviceId || 'device-web',
      deviceName: deviceName || 'Web Browser',
      operationId: operationId || `put-${workspaceId}-${Date.now()}`,
      baseVersion: Number(baseVersion),
      changes: changes || {},
    });

    broadcastSyncEvent(result.broadcastEvent);
    res.status(result.statusCode).json(result.body);
  });

  // Sync queued offline operations
  app.post('/api/sync', requireAuth, (req: AuthenticatedRequest, res) => {
    const { workspaceId, deviceId, deviceName, operationId, baseVersion, changes } = req.body || {};
    const result = processSyncOperation(req.user!.id, {
      workspaceId: Number(workspaceId),
      deviceId,
      deviceName,
      operationId,
      baseVersion: Number(baseVersion),
      changes: changes || {},
    });

    broadcastSyncEvent(result.broadcastEvent);
    res.status(result.statusCode).json(result.body);
  });

  // History snapshots for a workspace (or all user workspaces if id === 'all')
  app.get('/api/workspaces/:id/history', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;

    if (req.params.id === 'all') {
      const rows = db
        .prepare(
          `SELECT ws.id, ws.workspace_id, w.name as workspace_name, ws.version, ws.device_id, ws.device_name, ws.created_at, ws.state_data
           FROM workspace_states ws
           JOIN workspaces w ON w.id = ws.workspace_id
           WHERE w.user_id = ?
           ORDER BY ws.created_at DESC, ws.version DESC
           LIMIT 50`
        )
        .all(userId) as Array<Record<string, unknown>>;

      const history: SnapshotHistoryItem[] = rows.map((r) => ({
        id: Number(r.id),
        workspaceId: Number(r.workspace_id),
        workspaceName: String(r.workspace_name),
        version: Number(r.version),
        deviceId: String(r.device_id),
        deviceName: String(r.device_name),
        createdAt: String(r.created_at),
        state: JSON.parse(String(r.state_data)) as WorkspaceStateSnapshot,
      }));
      res.json({ history });
      return;
    }

    const workspaceId = Number(req.params.id);
    const ws = db.prepare('SELECT user_id, name FROM workspaces WHERE id = ?').get(workspaceId) as
      | { user_id: number; name: string }
      | undefined;

    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    if (ws.user_id !== userId) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const rows = db
      .prepare(
        `SELECT id, workspace_id, version, device_id, device_name, created_at, state_data
         FROM workspace_states
         WHERE workspace_id = ?
         ORDER BY version DESC`
      )
      .all(workspaceId) as Array<Record<string, unknown>>;

    const history: SnapshotHistoryItem[] = rows.map((r) => ({
      id: Number(r.id),
      workspaceId: Number(r.workspace_id),
      workspaceName: ws.name,
      version: Number(r.version),
      deviceId: String(r.device_id),
      deviceName: String(r.device_name),
      createdAt: String(r.created_at),
      state: JSON.parse(String(r.state_data)) as WorkspaceStateSnapshot,
    }));

    res.json({ history });
  });

  // Restore a historical snapshot as a new version
  app.post('/api/workspaces/:id/restore/:version', requireAuth, (req: AuthenticatedRequest, res) => {
    const workspaceId = Number(req.params.id);
    const targetVersion = Number(req.params.version);
    const { deviceId, deviceName } = req.body || {};

    if (!Number.isInteger(workspaceId) || !Number.isInteger(targetVersion)) {
      res.status(400).json({ error: 'Invalid workspace or version parameter' });
      return;
    }

    const db = getDb();
    const ws = db
      .prepare('SELECT id, user_id, current_version FROM workspaces WHERE id = ?')
      .get(workspaceId) as { id: number; user_id: number; current_version: number } | undefined;

    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    if (ws.user_id !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const targetRow = db
      .prepare('SELECT state_data FROM workspace_states WHERE workspace_id = ? AND version = ?')
      .get(workspaceId, targetVersion) as { state_data: string } | undefined;

    if (!targetRow) {
      res.status(404).json({ error: 'Target version snapshot not found' });
      return;
    }

    const devId = typeof deviceId === 'string' && deviceId.trim() ? deviceId.trim() : 'device-web';
    const devName = typeof deviceName === 'string' && deviceName.trim() ? deviceName.trim() : 'Web Browser';
    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');
    try {
      const currentWs = db
        .prepare('SELECT current_version FROM workspaces WHERE id = ?')
        .get(workspaceId) as { current_version: number };

      const newVersion = currentWs.current_version + 1;
      const parsedTarget = JSON.parse(targetRow.state_data) as WorkspaceStateSnapshot;
      const restoredSnapshot: WorkspaceStateSnapshot = {
        ...parsedTarget,
        version: newVersion,
        updatedAt: now,
        sourceDeviceId: devId,
        sourceDeviceName: devName,
      };

      const validation = validateWorkspaceState(restoredSnapshot);
      const finalState = validation.sanitized ?? restoredSnapshot;

      db.prepare(
        'INSERT INTO workspace_states (workspace_id, version, state_data, device_id, device_name, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(workspaceId, newVersion, JSON.stringify(finalState), devId, devName, now);

      db.prepare('UPDATE workspaces SET current_version = ?, updated_at = ? WHERE id = ?').run(
        newVersion,
        now,
        workspaceId
      );

      db.prepare(
        'INSERT INTO sync_logs (workspace_id, device_id, device_name, operation_id, status, version, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        workspaceId,
        devId,
        devName,
        `restore-${workspaceId}-${targetVersion}-${Date.now()}`,
        'RESTORED',
        newVersion,
        `Restored historical v${targetVersion} as new version v${newVersion}`,
        now
      );

      db.exec('COMMIT');

      broadcastSyncEvent({
        userId: req.user!.id,
        type: 'state:updated',
        workspaceId,
        version: newVersion,
        deviceId: devId,
        deviceName: devName,
      });

      res.json({
        success: true,
        newVersion,
        restoredFromVersion: targetVersion,
        state: finalState,
      });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }
  });

  // Conflicts endpoints
  app.get('/api/workspaces/:id/conflicts', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;

    if (req.params.id === 'all') {
      const rows = db
        .prepare(
          `SELECT c.*, w.name as workspace_name
           FROM state_conflicts c
           JOIN workspaces w ON w.id = c.workspace_id
           WHERE w.user_id = ?
           ORDER BY c.status ASC, c.id DESC
           LIMIT 50`
        )
        .all(userId) as Array<Record<string, unknown>>;
      res.json({ conflicts: rows.map((r) => mapConflictRow(r, String(r.workspace_name))) });
      return;
    }

    const workspaceId = Number(req.params.id);
    const ws = db.prepare('SELECT user_id, name FROM workspaces WHERE id = ?').get(workspaceId) as
      | { user_id: number; name: string }
      | undefined;

    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    if (ws.user_id !== userId) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const rows = db
      .prepare('SELECT * FROM state_conflicts WHERE workspace_id = ? ORDER BY status ASC, id DESC')
      .all(workspaceId) as Array<Record<string, unknown>>;

    res.json({ conflicts: rows.map((r) => mapConflictRow(r, ws.name)) });
  });

  app.post('/api/workspaces/:id/conflicts/:conflictId/resolve', requireAuth, (req: AuthenticatedRequest, res) => {
    const workspaceId = Number(req.params.id);
    const conflictId = Number(req.params.conflictId);
    const { strategy, deviceId, deviceName, customEditorContent } = req.body || {};

    if (strategy !== 'SERVER' && strategy !== 'LOCAL' && strategy !== 'KEEP_BOTH') {
      res.status(400).json({ error: 'Invalid conflict resolution strategy' });
      return;
    }

    const result = resolveConflictInDb(
      req.user!.id,
      workspaceId,
      conflictId,
      strategy,
      deviceId || 'device-web',
      deviceName || 'Web Browser',
      typeof customEditorContent === 'string' ? customEditorContent : undefined
    );

    broadcastSyncEvent(result.broadcastEvent);
    res.status(result.statusCode).json(result.body);
  });

  // Sync logs endpoint
  app.get('/api/workspaces/:id/logs', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;

    if (req.params.id === 'all') {
      const rows = db
        .prepare(
          `SELECT l.*, w.name as workspace_name
           FROM sync_logs l
           JOIN workspaces w ON w.id = l.workspace_id
           WHERE w.user_id = ?
           ORDER BY l.id DESC
           LIMIT 50`
        )
        .all(userId) as Array<Record<string, unknown>>;

      const logs: SyncLogRecord[] = rows.map((r) => ({
        id: Number(r.id),
        workspaceId: Number(r.workspace_id),
        workspaceName: String(r.workspace_name),
        deviceId: String(r.device_id),
        deviceName: String(r.device_name),
        operationId: String(r.operation_id),
        status: String(r.status) as SyncLogRecord['status'],
        version: r.version !== null ? Number(r.version) : undefined,
        message: String(r.message),
        createdAt: String(r.created_at),
      }));
      res.json({ logs });
      return;
    }

    const workspaceId = Number(req.params.id);
    const ws = db.prepare('SELECT user_id, name FROM workspaces WHERE id = ?').get(workspaceId) as
      | { user_id: number; name: string }
      | undefined;

    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    if (ws.user_id !== userId) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const rows = db
      .prepare('SELECT * FROM sync_logs WHERE workspace_id = ? ORDER BY id DESC LIMIT 40')
      .all(workspaceId) as Array<Record<string, unknown>>;

    const logs: SyncLogRecord[] = rows.map((r) => ({
      id: Number(r.id),
      workspaceId: Number(r.workspace_id),
      workspaceName: ws.name,
      deviceId: String(r.device_id),
      deviceName: String(r.device_name),
      operationId: String(r.operation_id),
      status: String(r.status) as SyncLogRecord['status'],
      version: r.version !== null ? Number(r.version) : undefined,
      message: String(r.message),
      createdAt: String(r.created_at),
    }));

    res.json({ logs });
  });

  // Devices endpoints
  app.get('/api/devices', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM devices WHERE user_id = ? ORDER BY last_seen DESC')
      .all(req.user!.id) as Array<{
      id: string;
      device_name: string;
      device_type: 'desktop' | 'tablet' | 'mobile';
      last_seen: string;
      last_sync_at: string | null;
      revoked_at: string | null;
    }>;

    const nowMs = Date.now();
    const devices: DeviceRecord[] = rows.map((r) => {
      let status: DeviceRecord['status'] = 'ACTIVE';
      if (r.revoked_at) {
        status = 'REVOKED';
      } else if (nowMs - Date.parse(r.last_seen) > 15 * 60 * 1000) {
        status = 'OFFLINE';
      }
      return {
        id: r.id,
        name: r.device_name,
        deviceType: r.device_type,
        lastSeen: r.last_seen,
        lastSyncAt: r.last_sync_at,
        revokedAt: r.revoked_at,
        status,
      };
    });

    res.json({ devices });
  });

  app.post('/api/devices', requireAuth, (req: AuthenticatedRequest, res) => {
    const { deviceId, name, deviceType } = req.body || {};
    const devName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
    if (!devName) {
      res.status(400).json({ error: 'Device name is required.' });
      return;
    }

    const devId =
      typeof deviceId === 'string' && deviceId.trim()
        ? deviceId.trim().slice(0, 80)
        : `device-${devName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
    const devType = deviceType === 'tablet' || deviceType === 'mobile' ? deviceType : 'desktop';
    const now = new Date().toISOString();
    const db = getDb();

    const existing = db
      .prepare('SELECT id FROM devices WHERE id = ? AND user_id = ?')
      .get(devId, req.user!.id);

    if (existing) {
      db.prepare(
        'UPDATE devices SET device_name = ?, device_type = ?, last_seen = ?, revoked_at = NULL WHERE id = ? AND user_id = ?'
      ).run(devName, devType, now, devId, req.user!.id);
    } else {
      db.prepare(
        'INSERT INTO devices (id, user_id, device_name, device_type, last_seen, last_sync_at, revoked_at, created_at) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)'
      ).run(devId, req.user!.id, devName, devType, now, now);
    }

    res.status(201).json({
      device: {
        id: devId,
        name: devName,
        deviceType: devType,
        lastSeen: now,
        lastSyncAt: null,
        revokedAt: null,
        status: 'ACTIVE',
      } satisfies DeviceRecord,
    });
  });

  app.post('/api/devices/:deviceId/revoke', requireAuth, (req: AuthenticatedRequest, res) => {
    const devId = String(req.params.deviceId || '').trim();
    const db = getDb();
    const existing = db
      .prepare('SELECT id FROM devices WHERE id = ? AND user_id = ?')
      .get(devId, req.user!.id);

    if (!existing) {
      res.status(404).json({ error: 'Device not found' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE devices SET revoked_at = ? WHERE id = ? AND user_id = ?').run(
      now,
      devId,
      req.user!.id
    );
    db.prepare('DELETE FROM sessions WHERE device_id = ? AND user_id = ?').run(devId, req.user!.id);

    res.json({ ok: true, revokedAt: now });
  });

  // Vite dev middleware or static production build
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    // Serve a clean no-HMR /@vite/client shim so Vite never opens a stray HMR WebSocket on port 24678
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
  }
  sheetsMap.delete(id);
}
export function createHotContext() {
  return {
    accept() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`StateSync Web server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start StateSync server:', err);
  process.exit(1);
});
