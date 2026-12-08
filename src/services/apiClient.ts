import type {
  ConflictRecord,
  ConflictResolutionStrategy,
  DeviceRecord,
  SnapshotHistoryItem,
  SyncLogRecord,
  UserProfile,
  WorkspaceChanges,
  WorkspaceStateSnapshot,
  WorkspaceSummary,
} from '../state/stateTypes';

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: unknown;

  constructor(message: string, status: number, code?: string, data?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

async function request<T>(
  url: string,
  options: RequestInit & { deviceId?: string } = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'StateSync');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.deviceId) {
    headers.set('X-Device-Id', options.deviceId);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(
      String(parsed.error || parsed.message || `Request failed (${res.status})`),
      res.status,
      typeof parsed.code === 'string' ? parsed.code : undefined,
      parsed
    );
  }

  return parsed as T;
}

export const apiClient = {
  async me(deviceId?: string): Promise<{ user: UserProfile }> {
    return request('/api/auth/me', { deviceId });
  },

  async login(payload: {
    email: string;
    password: string;
    deviceId: string;
    deviceName: string;
    deviceType: string;
  }): Promise<{ user: UserProfile }> {
    return request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async register(payload: {
    email: string;
    name: string;
    password: string;
    deviceId: string;
    deviceName: string;
    deviceType: string;
  }): Promise<{ user: UserProfile }> {
    return request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async session(deviceId?: string): Promise<{ authenticated: boolean; user: UserProfile | null }> {
    return request('/api/auth/session', { deviceId });
  },

  async logout(): Promise<void> {
    await request('/api/auth/logout', { method: 'POST' });
  },

  async listWorkspaces(deviceId: string): Promise<{ workspaces: WorkspaceSummary[] }> {
    return request('/api/workspaces', { deviceId });
  },

  async createWorkspace(
    payload: { name: string; description: string; deviceId: string; deviceName: string },
    deviceId: string
  ): Promise<{ workspace: WorkspaceSummary; state: WorkspaceStateSnapshot }> {
    return request('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify(payload),
      deviceId,
    });
  },

  async getWorkspaceState(
    workspaceId: number,
    deviceId: string
  ): Promise<{
    workspace: { id: number; name: string; description: string; currentVersion: number };
    state: WorkspaceStateSnapshot;
    conflicts: ConflictRecord[];
  }> {
    return request(`/api/workspaces/${workspaceId}/state`, { deviceId });
  },

  async syncOperation(
    payload: {
      workspaceId: number;
      deviceId: string;
      deviceName: string;
      operationId: string;
      baseVersion: number;
      changes: WorkspaceChanges;
    },
    deviceId: string
  ): Promise<{
    success: boolean;
    status: 'SYNCED' | 'CONFLICT';
    newVersion?: number;
    serverVersion?: number;
    conflictId?: number;
    conflictedFields?: string[];
    serverState?: WorkspaceStateSnapshot;
    state?: WorkspaceStateSnapshot;
    message?: string;
  }> {
    return request('/api/sync', {
      method: 'POST',
      body: JSON.stringify(payload),
      deviceId,
    });
  },

  async getHistory(
    workspaceId: number | 'all',
    deviceId: string
  ): Promise<{ history: SnapshotHistoryItem[] }> {
    return request(`/api/workspaces/${workspaceId}/history`, { deviceId });
  },

  async restoreSnapshot(
    workspaceId: number,
    version: number,
    deviceId: string,
    deviceName: string
  ): Promise<{ success: boolean; newVersion: number; state: WorkspaceStateSnapshot }> {
    return request(`/api/workspaces/${workspaceId}/restore/${version}`, {
      method: 'POST',
      body: JSON.stringify({ deviceId, deviceName }),
      deviceId,
    });
  },

  async getConflicts(
    workspaceId: number | 'all',
    deviceId: string
  ): Promise<{ conflicts: ConflictRecord[] }> {
    return request(`/api/workspaces/${workspaceId}/conflicts`, { deviceId });
  },

  async resolveConflict(
    workspaceId: number,
    conflictId: number,
    payload: {
      strategy: ConflictResolutionStrategy;
      deviceId: string;
      deviceName: string;
      customEditorContent?: string;
    },
    deviceId: string
  ): Promise<{ success: boolean; newVersion: number; state: WorkspaceStateSnapshot }> {
    return request(`/api/workspaces/${workspaceId}/conflicts/${conflictId}/resolve`, {
      method: 'POST',
      body: JSON.stringify(payload),
      deviceId,
    });
  },

  async getLogs(
    workspaceId: number | 'all',
    deviceId: string
  ): Promise<{ logs: SyncLogRecord[] }> {
    return request(`/api/workspaces/${workspaceId}/logs`, { deviceId });
  },

  async listDevices(deviceId: string): Promise<{ devices: DeviceRecord[] }> {
    return request('/api/devices', { deviceId });
  },

  async registerDevice(
    payload: { name: string; deviceType: 'desktop' | 'tablet' | 'mobile'; deviceId?: string },
    activeDeviceId: string
  ): Promise<{ device: DeviceRecord }> {
    return request('/api/devices', {
      method: 'POST',
      body: JSON.stringify(payload),
      deviceId: activeDeviceId,
    });
  },

  async revokeDevice(targetDeviceId: string, activeDeviceId: string): Promise<{ ok: boolean }> {
    return request(`/api/devices/${encodeURIComponent(targetDeviceId)}/revoke`, {
      method: 'POST',
      deviceId: activeDeviceId,
    });
  },
};
