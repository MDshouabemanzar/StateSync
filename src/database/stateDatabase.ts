import Dexie, { type Table } from 'dexie';
import type { PendingOperation, UserProfile, WorkspaceStateSnapshot } from '../state/stateTypes';

export interface StoredSnapshotRow {
  key: string; // `${userId}:${deviceId}:${workspaceId}`
  userId: string;
  deviceId: string;
  workspaceId: number;
  version: number;
  localSavedAt: string;
  snapshot: WorkspaceStateSnapshot;
}

export interface StoredPendingOpRow extends PendingOperation {
  userId: string;
}

export interface StoredMetaRow {
  key: string;
  value: unknown;
}

export interface ActiveDeviceInfo {
  deviceId: string;
  deviceName: string;
  deviceType: 'desktop' | 'tablet' | 'mobile';
}

class StateSyncDexieDB extends Dexie {
  snapshots!: Table<StoredSnapshotRow, string>;
  pendingOperations!: Table<StoredPendingOpRow, string>;
  localMeta!: Table<StoredMetaRow, string>;

  constructor() {
    super('StateSyncWebDB');
    this.version(1).stores({
      snapshots: 'key, userId, deviceId, workspaceId, localSavedAt',
      pendingOperations: 'operationId, userId, deviceId, workspaceId, status, createdAt',
      localMeta: 'key',
    });
  }
}

export const db = new StateSyncDexieDB();

export function makeSnapshotKey(userId: string, deviceId: string, workspaceId: number): string {
  return `${userId}:${deviceId}:${workspaceId}`;
}

export async function getMeta<T>(key: string): Promise<T | null> {
  const row = await db.localMeta.get(key);
  return row ? (row.value as T) : null;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.localMeta.put({ key, value });
}

export async function getCachedSessionProfile(): Promise<UserProfile | null> {
  const profile = await getMeta<UserProfile>('sessionProfile');
  if (!profile || typeof profile.id !== 'string' || !profile.id) {
    return null;
  }
  return profile;
}

export async function setCachedSessionProfile(profile: UserProfile | null): Promise<void> {
  if (!profile) {
    await db.localMeta.delete('sessionProfile');
  } else {
    await setMeta('sessionProfile', profile);
  }
}

export function detectBrowserDevice(): ActiveDeviceInfo {
  if (typeof navigator === 'undefined') {
    return {
      deviceId: 'device-web-primary',
      deviceName: 'Primary Web Browser',
      deviceType: 'desktop',
    };
  }

  const ua = navigator.userAgent || '';
  let deviceType: 'desktop' | 'tablet' | 'mobile' = 'desktop';
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    deviceType = 'tablet';
  } else if (/Mobile|iPhone|iPod|Android/i.test(ua)) {
    deviceType = 'mobile';
  }

  let browser = 'Web Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let platform = 'Desktop';
  if (/Windows/i.test(ua)) platform = 'Windows';
  else if (/iPhone/i.test(ua)) platform = 'iPhone';
  else if (/iPad/i.test(ua)) platform = 'iPad';
  else if (/Android/i.test(ua)) platform = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) platform = 'macOS';
  else if (/Linux/i.test(ua)) platform = 'Linux';

  const randomSuffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);

  return {
    deviceId: `device-${platform.toLowerCase().replace(/[^a-z0-9]+/g, '')}-${randomSuffix}`,
    deviceName: `${browser} (${platform})`,
    deviceType,
  };
}

export async function getActiveDeviceMeta(): Promise<ActiveDeviceInfo> {
  const saved = await getMeta<ActiveDeviceInfo>('activeDevice');
  if (
    saved &&
    saved.deviceId &&
    saved.deviceName &&
    saved.deviceId !== 'device-laptop-a' &&
    !saved.deviceName.includes('MacBook')
  ) {
    return saved;
  }
  const initial = detectBrowserDevice();
  await setMeta('activeDevice', initial);
  return initial;
}

export async function setActiveDeviceMeta(device: ActiveDeviceInfo): Promise<void> {
  await setMeta('activeDevice', device);
}

export async function getSimulatedOfflineMeta(): Promise<boolean> {
  const val = await getMeta<boolean>('simulatedOffline');
  return Boolean(val);
}

export async function setSimulatedOfflineMeta(offline: boolean): Promise<void> {
  await setMeta('simulatedOffline', offline);
}

export async function getLastActiveRouteMeta(userId: string): Promise<string | null> {
  return getMeta<string>(`lastRoute:${userId}`);
}

export async function setLastActiveRouteMeta(userId: string, route: string): Promise<void> {
  await setMeta(`lastRoute:${userId}`, route);
}
