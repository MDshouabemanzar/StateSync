import { stripSensitiveKeys, validateWorkspaceState } from '../lib/syncLogic';
import type { WorkspaceStateSnapshot } from '../state/stateTypes';

export function captureWorkspaceState(
  state: WorkspaceStateSnapshot,
  deviceId: string,
  deviceName: string
): WorkspaceStateSnapshot {
  const clean = stripSensitiveKeys({
    ...state,
    sourceDeviceId: deviceId,
    sourceDeviceName: deviceName,
    updatedAt: new Date().toISOString(),
  });
  const validated = validateWorkspaceState(clean);
  return validated.sanitized ?? clean;
}
