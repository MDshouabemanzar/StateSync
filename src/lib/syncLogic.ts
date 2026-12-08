import type {
  ConflictResolutionStrategy,
  RecoverySummary,
  TaskFilter,
  TaskItem,
  TaskSort,
  TaskViewMode,
  WorkflowStage,
  WorkspaceChanges,
  WorkspaceStateSnapshot,
  WorkspaceTab,
} from '../state/stateTypes.ts';
import { MAX_TASK_SUMMARY_LENGTH, isValidTaskImageDataUrl } from '../utils/taskHelpers.ts';

export const WORKFLOW_STAGES: readonly WorkflowStage[] = [
  'planning',
  'design',
  'development',
  'review',
  'release',
];

export const WORKSPACE_TABS: readonly WorkspaceTab[] = [
  'overview',
  'tasks',
  'notes',
  'activity',
];

const VALID_FILTERS: readonly TaskFilter[] = ['all', 'open', 'completed', 'selected'];
const VALID_SORTS: readonly TaskSort[] = ['order', 'priority', 'title'];
const MAX_TEXT_LENGTH = 50_000;
const MAX_TASKS_COUNT = 200;

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'password_hash',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'apiKey',
]);

export function stripSensitiveKeys<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveKeys(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (!SENSITIVE_KEYS.has(key)) {
        clean[key] = stripSensitiveKeys(val);
      }
    }
    return clean as T;
  }
  return value;
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
  sanitized?: WorkspaceStateSnapshot;
}

export function validateWorkspaceState(raw: unknown): ValidationResult {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'State payload must be an object' };
  }

  const input = stripSensitiveKeys(raw as Record<string, unknown>);
  const workspaceId = Number(input.workspaceId);
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    return { valid: false, error: 'Invalid workspaceId' };
  }

  const activeProjectId = Number(input.activeProjectId ?? workspaceId);
  if (!Number.isInteger(activeProjectId) || activeProjectId <= 0) {
    return { valid: false, error: 'Invalid activeProjectId' };
  }

  const projectName =
    typeof input.projectName === 'string' && input.projectName.trim().length > 0
      ? input.projectName.trim().slice(0, 120)
      : 'Untitled Workspace';

  const currentPage =
    typeof input.currentPage === 'string' && input.currentPage.startsWith('/')
      ? input.currentPage.slice(0, 200)
      : `/workspace/${workspaceId}`;

  const activeTab: WorkspaceTab = WORKSPACE_TABS.includes(input.activeTab as WorkspaceTab)
    ? (input.activeTab as WorkspaceTab)
    : 'overview';

  const workflowStage: WorkflowStage = WORKFLOW_STAGES.includes(
    input.workflowStage as WorkflowStage
  )
    ? (input.workflowStage as WorkflowStage)
    : 'planning';

  const taskFilter: TaskFilter = VALID_FILTERS.includes(input.taskFilter as TaskFilter)
    ? (input.taskFilter as TaskFilter)
    : 'all';

  const taskStageFilter: WorkflowStage | 'all' =
    input.taskStageFilter === 'all' || WORKFLOW_STAGES.includes(input.taskStageFilter as WorkflowStage)
      ? (input.taskStageFilter as WorkflowStage | 'all')
      : 'all';

  const taskSort: TaskSort = VALID_SORTS.includes(input.taskSort as TaskSort)
    ? (input.taskSort as TaskSort)
    : 'order';

  const taskViewMode: TaskViewMode = input.taskViewMode === 'board' ? 'board' : 'list';

  const searchQuery =
    typeof input.searchQuery === 'string' ? input.searchQuery.slice(0, 200) : '';

  const editorContent =
    typeof input.editorContent === 'string'
      ? input.editorContent.slice(0, MAX_TEXT_LENGTH)
      : '';

  const notesContent =
    typeof input.notesContent === 'string'
      ? input.notesContent.slice(0, MAX_TEXT_LENGTH)
      : '';

  if (typeof input.editorContent === 'string' && input.editorContent.length > MAX_TEXT_LENGTH) {
    return { valid: false, error: 'editorContent exceeds maximum size limit' };
  }

  const rawTasks = Array.isArray(input.tasks) ? input.tasks.slice(0, MAX_TASKS_COUNT) : [];
  const tasks: TaskItem[] = rawTasks
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t, index) => {
      const cleanSummary =
        typeof t.summary === 'string' && t.summary.trim().length > 0
          ? t.summary.trim().slice(0, MAX_TASK_SUMMARY_LENGTH)
          : undefined;
      const cleanImageDataUrl = isValidTaskImageDataUrl(t.imageDataUrl)
        ? t.imageDataUrl
        : undefined;
      const cleanImageName =
        cleanImageDataUrl && typeof t.imageName === 'string' && t.imageName.trim().length > 0
          ? t.imageName.trim().slice(0, 120)
          : undefined;
      const cleanCreatedAt =
        typeof t.createdAt === 'string' && !Number.isNaN(Date.parse(t.createdAt))
          ? t.createdAt
          : undefined;
      const cleanUpdatedAt =
        typeof t.updatedAt === 'string' && !Number.isNaN(Date.parse(t.updatedAt))
          ? t.updatedAt
          : undefined;

      return {
        id: Number.isInteger(Number(t.id)) && Number(t.id) > 0 ? Number(t.id) : index + 1,
        title:
          typeof t.title === 'string' && t.title.trim().length > 0
            ? t.title.trim().slice(0, 200)
            : `Task ${index + 1}`,
        ...(cleanSummary ? { summary: cleanSummary } : {}),
        ...(cleanImageDataUrl ? { imageDataUrl: cleanImageDataUrl } : {}),
        ...(cleanImageName ? { imageName: cleanImageName } : {}),
        ...(cleanCreatedAt ? { createdAt: cleanCreatedAt } : {}),
        ...(cleanUpdatedAt ? { updatedAt: cleanUpdatedAt } : {}),
        completed: Boolean(t.completed),
        priority:
          t.priority === 'low' || t.priority === 'medium' || t.priority === 'high'
            ? t.priority
            : 'medium',
        assignee:
          typeof t.assignee === 'string' && t.assignee.trim().length > 0
            ? t.assignee.trim().slice(0, 80)
            : 'Unassigned',
        stage: WORKFLOW_STAGES.includes(t.stage as WorkflowStage)
          ? (t.stage as WorkflowStage)
          : workflowStage,
      };
    });

  const validTaskIds = new Set(tasks.map((t) => t.id));
  const rawSelected = Array.isArray(input.selectedTasks) ? input.selectedTasks : [];
  const selectedTasks = Array.from(
    new Set(
      rawSelected
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && (tasks.length === 0 || validTaskIds.has(id)))
    )
  );

  const rawUi =
    input.ui && typeof input.ui === 'object' ? (input.ui as Record<string, unknown>) : {};
  const scrollPosition = Number.isFinite(Number(rawUi.scrollPosition))
    ? Math.max(0, Math.round(Number(rawUi.scrollPosition)))
    : 0;

  const version =
    Number.isInteger(Number(input.version)) && Number(input.version) >= 0
      ? Number(input.version)
      : 1;

  const updatedAt =
    typeof input.updatedAt === 'string' && !Number.isNaN(Date.parse(input.updatedAt))
      ? input.updatedAt
      : new Date().toISOString();

  const sanitized: WorkspaceStateSnapshot = {
    workspaceId,
    activeProjectId,
    projectName,
    currentPage,
    activeTab,
    workflowStage,
    selectedTasks,
    taskFilter,
    taskStageFilter,
    taskSort,
    taskViewMode,
    searchQuery,
    editorContent,
    notesContent,
    tasks,
    ui: {
      sidebarOpen: rawUi.sidebarOpen !== undefined ? Boolean(rawUi.sidebarOpen) : true,
      scrollPosition,
    },
    version,
    updatedAt,
    ...(typeof input.sourceDeviceId === 'string' ? { sourceDeviceId: input.sourceDeviceId } : {}),
    ...(typeof input.sourceDeviceName === 'string'
      ? { sourceDeviceName: input.sourceDeviceName }
      : {}),
  };

  return { valid: true, sanitized };
}

export function createStateChanges(
  prev: WorkspaceStateSnapshot,
  next: WorkspaceStateSnapshot
): WorkspaceChanges {
  const changes: WorkspaceChanges = {};

  if (prev.projectName !== next.projectName) changes.projectName = next.projectName;
  if (prev.currentPage !== next.currentPage) changes.currentPage = next.currentPage;
  if (prev.activeTab !== next.activeTab) changes.activeTab = next.activeTab;
  if (prev.workflowStage !== next.workflowStage) changes.workflowStage = next.workflowStage;
  if (prev.taskFilter !== next.taskFilter) changes.taskFilter = next.taskFilter;
  if ((prev.taskStageFilter || 'all') !== (next.taskStageFilter || 'all')) {
    changes.taskStageFilter = next.taskStageFilter || 'all';
  }
  if (prev.taskSort !== next.taskSort) changes.taskSort = next.taskSort;
  if ((prev.taskViewMode || 'list') !== (next.taskViewMode || 'list')) {
    changes.taskViewMode = next.taskViewMode || 'list';
  }
  if (prev.searchQuery !== next.searchQuery) changes.searchQuery = next.searchQuery;
  if (prev.editorContent !== next.editorContent) changes.editorContent = next.editorContent;
  if (prev.notesContent !== next.notesContent) changes.notesContent = next.notesContent;

  if (JSON.stringify(prev.selectedTasks) !== JSON.stringify(next.selectedTasks)) {
    changes.selectedTasks = [...next.selectedTasks];
  }
  if (JSON.stringify(prev.tasks) !== JSON.stringify(next.tasks)) {
    changes.tasks = next.tasks.map((t) => ({ ...t }));
  }
  if (JSON.stringify(prev.ui) !== JSON.stringify(next.ui)) {
    changes.ui = { ...next.ui };
  }

  return changes;
}

export function applyStateChanges(
  base: WorkspaceStateSnapshot,
  changes: WorkspaceChanges,
  newVersion?: number,
  deviceInfo?: { deviceId?: string; deviceName?: string }
): WorkspaceStateSnapshot {
  const merged: WorkspaceStateSnapshot = {
    ...base,
    ...changes,
    ui: changes.ui ? { ...base.ui, ...changes.ui } : { ...base.ui },
    selectedTasks: changes.selectedTasks ? [...changes.selectedTasks] : [...base.selectedTasks],
    tasks: changes.tasks ? changes.tasks.map((t) => ({ ...t })) : base.tasks.map((t) => ({ ...t })),
    version: newVersion ?? base.version,
    updatedAt: new Date().toISOString(),
    sourceDeviceId: deviceInfo?.deviceId ?? base.sourceDeviceId,
    sourceDeviceName: deviceInfo?.deviceName ?? base.sourceDeviceName,
  };

  const validated = validateWorkspaceState(merged);
  return validated.sanitized ?? merged;
}

const MERGEABLE_TEXT_AND_STAGE_FIELDS: (keyof WorkspaceChanges)[] = [
  'projectName',
  'workflowStage',
  'editorContent',
  'notesContent',
  'tasks',
  'selectedTasks',
  'activeTab',
];

export interface ConflictAnalysis {
  hasConflict: boolean;
  conflictedFields: string[];
  autoMergedSnapshot?: WorkspaceStateSnapshot;
}

/**
 * Compares incoming changes against the current server state and the common ancestor (if available).
 * If only non-overlapping fields changed or only device-local UI state changed, supports safe merge.
 * If the server version is ahead and shared work fields overlap or ancestor is unavailable, flags conflict.
 */
const NON_CONFLICTING_UI_FIELDS = new Set<keyof WorkspaceChanges>([
  'ui',
  'currentPage',
  'taskViewMode',
  'taskFilter',
  'taskStageFilter',
  'taskSort',
  'searchQuery',
]);

export function analyzeConcurrencyConflict(
  serverSnapshot: WorkspaceStateSnapshot,
  incomingChanges: WorkspaceChanges,
  ancestorSnapshot?: WorkspaceStateSnapshot
): ConflictAnalysis {
  const changedKeys = Object.keys(incomingChanges) as (keyof WorkspaceChanges)[];
  const meaningfulKeys = changedKeys.filter((k) => !NON_CONFLICTING_UI_FIELDS.has(k));

  // If the client only updated UI metadata (like scrollPosition or taskViewMode), auto-merge safely on top of server
  if (meaningfulKeys.length === 0) {
    return {
      hasConflict: false,
      conflictedFields: [],
      autoMergedSnapshot: applyStateChanges(serverSnapshot, incomingChanges),
    };
  }

  if (!ancestorSnapshot) {
    return {
      hasConflict: true,
      conflictedFields: meaningfulKeys.map(String),
    };
  }

  const conflictedFields: string[] = [];
  const safeMergeChanges: WorkspaceChanges = {};

  for (const field of changedKeys) {
    if (NON_CONFLICTING_UI_FIELDS.has(field)) {
      (safeMergeChanges as Record<string, unknown>)[field] = incomingChanges[field];
      continue;
    }
    const serverVal = JSON.stringify(serverSnapshot[field]);
    const ancestorVal = JSON.stringify(ancestorSnapshot[field]);
    const incomingVal = JSON.stringify(incomingChanges[field]);

    const serverChanged = serverVal !== ancestorVal;
    const incomingChanged = incomingVal !== ancestorVal;

    if (serverChanged && incomingChanged && serverVal !== incomingVal) {
      if (MERGEABLE_TEXT_AND_STAGE_FIELDS.includes(field)) {
        conflictedFields.push(String(field));
      }
    } else if (incomingChanged && !serverChanged) {
      (safeMergeChanges as Record<string, unknown>)[field] = incomingChanges[field];
    }
  }

  if (conflictedFields.length > 0) {
    return { hasConflict: true, conflictedFields };
  }

  return {
    hasConflict: false,
    conflictedFields: [],
    autoMergedSnapshot: applyStateChanges(serverSnapshot, safeMergeChanges),
  };
}

export function mergeSnapshots(
  serverSnapshot: WorkspaceStateSnapshot,
  localSnapshot: WorkspaceStateSnapshot,
  strategy: ConflictResolutionStrategy
): WorkspaceStateSnapshot {
  if (strategy === 'SERVER') {
    return {
      ...serverSnapshot,
      ui: { ...localSnapshot.ui },
      updatedAt: new Date().toISOString(),
    };
  }

  if (strategy === 'LOCAL') {
    return {
      ...localSnapshot,
      version: serverSnapshot.version,
      updatedAt: new Date().toISOString(),
    };
  }

  // KEEP_BOTH: combine editor/notes text without discarding either device's edits, union tasks & selectedTasks
  const mergedEditor =
    serverSnapshot.editorContent.trim() === localSnapshot.editorContent.trim()
      ? serverSnapshot.editorContent
      : `${serverSnapshot.editorContent.trim()}\n\n--- Merged Local Edit (${localSnapshot.sourceDeviceName || 'This Device'}) ---\n${localSnapshot.editorContent.trim()}`;

  const mergedNotes =
    serverSnapshot.notesContent.trim() === localSnapshot.notesContent.trim()
      ? serverSnapshot.notesContent
      : `${serverSnapshot.notesContent.trim()}\n\n--- Local Notes (${localSnapshot.sourceDeviceName || 'This Device'}) ---\n${localSnapshot.notesContent.trim()}`;

  const taskMap = new Map<number, TaskItem>();
  for (const task of serverSnapshot.tasks) {
    taskMap.set(task.id, { ...task });
  }
  for (const task of localSnapshot.tasks) {
    if (!taskMap.has(task.id)) {
      taskMap.set(task.id, { ...task });
    } else {
      const existing = taskMap.get(task.id)!;
      taskMap.set(task.id, {
        ...existing,
        summary: existing.summary || task.summary,
        imageDataUrl: existing.imageDataUrl || task.imageDataUrl,
        imageName: existing.imageName || task.imageName,
        createdAt: existing.createdAt || task.createdAt,
        completed: existing.completed || task.completed,
      });
    }
  }

  const mergedSelected = Array.from(
    new Set([...serverSnapshot.selectedTasks, ...localSnapshot.selectedTasks])
  );

  return {
    ...serverSnapshot,
    editorContent: mergedEditor,
    notesContent: mergedNotes,
    tasks: Array.from(taskMap.values()),
    selectedTasks: mergedSelected,
    workflowStage: localSnapshot.workflowStage,
    activeTab: localSnapshot.activeTab,
    ui: { ...localSnapshot.ui },
    version: serverSnapshot.version,
    updatedAt: new Date().toISOString(),
  };
}

export function computeRetryDelayMs(retryCount: number): number {
  const clamped = Math.max(0, Math.min(retryCount, 5));
  return Math.min(1000 * Math.pow(2, clamped), 16000);
}

export function buildRecoveryPlan(
  localSnapshot: WorkspaceStateSnapshot | null,
  cloudSnapshot: WorkspaceStateSnapshot | null,
  pendingCount: number,
  activeDeviceName: string,
  recoveryLatencyMs: number
): {
  chosenSnapshot: WorkspaceStateSnapshot | null;
  summary: RecoverySummary | null;
} {
  if (!localSnapshot && !cloudSnapshot) {
    return { chosenSnapshot: null, summary: null };
  }

  // Offline or no cloud state available yet -> reconstruct from local IndexedDB snapshot
  if (localSnapshot && !cloudSnapshot) {
    return {
      chosenSnapshot: localSnapshot,
      summary: {
        workspaceId: localSnapshot.workspaceId,
        projectName: localSnapshot.projectName,
        source: 'LOCAL_ONLY',
        sourceDeviceName: localSnapshot.sourceDeviceName || activeDeviceName,
        cloudVersion: null,
        localVersion: localSnapshot.version,
        pendingCount,
        activeTab: localSnapshot.activeTab,
        workflowStage: localSnapshot.workflowStage,
        restoredAt: new Date().toISOString(),
        recoveryLatencyMs,
        note:
          pendingCount > 0
            ? `Restored local IndexedDB snapshot with ${pendingCount} pending change(s) waiting for sync.`
            : 'Restored from local IndexedDB cache while offline.',
      },
    };
  }

  // Cloud state exists, no local snapshot on this device -> cross-device recovery!
  if (!localSnapshot && cloudSnapshot) {
    return {
      chosenSnapshot: cloudSnapshot,
      summary: {
        workspaceId: cloudSnapshot.workspaceId,
        projectName: cloudSnapshot.projectName,
        source: 'CLOUD',
        sourceDeviceName: cloudSnapshot.sourceDeviceName || 'Cloud Sync',
        cloudVersion: cloudSnapshot.version,
        localVersion: cloudSnapshot.version,
        pendingCount: 0,
        activeTab: cloudSnapshot.activeTab,
        workflowStage: cloudSnapshot.workflowStage,
        restoredAt: new Date().toISOString(),
        recoveryLatencyMs,
        note: `Restored latest cloud-synchronized state (v${cloudSnapshot.version}) from ${cloudSnapshot.sourceDeviceName || 'another device'}. Unsynchronized edits still offline on other devices are not included.`,
      },
    };
  }

  // Both local and cloud exist
  const local = localSnapshot!;
  const cloud = cloudSnapshot!;

  // If this device has pending local edits, keep local work intact and preserve device scroll position
  if (pendingCount > 0) {
    return {
      chosenSnapshot: local,
      summary: {
        workspaceId: local.workspaceId,
        projectName: local.projectName,
        source: 'LOCAL_AHEAD_OF_CLOUD',
        sourceDeviceName: local.sourceDeviceName || activeDeviceName,
        cloudVersion: cloud.version,
        localVersion: local.version,
        pendingCount,
        activeTab: local.activeTab,
        workflowStage: local.workflowStage,
        restoredAt: new Date().toISOString(),
        recoveryLatencyMs,
        note:
          cloud.version > local.version
            ? `Preserved ${pendingCount} unsynchronized local edit(s) (base v${local.version}). Cloud is currently at v${cloud.version}; sync will check for conflicts.`
            : `Preserved ${pendingCount} pending local change(s) from IndexedDB ready to synchronize.`,
      },
    };
  }

  // No pending local changes: cloud is authoritative (realigns stale local cache even if version drifted)
  const merged: WorkspaceStateSnapshot = {
    ...cloud,
    ui:
      cloud.version === local.version
        ? { ...local.ui }
        : { ...cloud.ui, sidebarOpen: local.ui.sidebarOpen },
  };
  return {
    chosenSnapshot: merged,
    summary: {
      workspaceId: merged.workspaceId,
      projectName: merged.projectName,
      source: cloud.version !== local.version ? 'CLOUD' : 'MERGED_INIT',
      sourceDeviceName: cloud.sourceDeviceName || activeDeviceName,
      cloudVersion: cloud.version,
      localVersion: local.version,
      pendingCount: 0,
      activeTab: merged.activeTab,
      workflowStage: merged.workflowStage,
      restoredAt: new Date().toISOString(),
      recoveryLatencyMs,
      note:
        cloud.version !== local.version
          ? `Synchronized cloud version v${cloud.version} from ${cloud.sourceDeviceName || 'another device'}.`
          : `Reconstructed workspace at v${merged.version} with local UI context.`,
    },
  };
}

export interface WorkspaceExportBundle {
  format: 'statesync-workspace-backup';
  schemaVersion: 1;
  exportedAt: string;
  exportedFromDevice?: {
    deviceId: string;
    deviceName: string;
  };
  workspace: WorkspaceStateSnapshot;
}

export function buildWorkspaceExportFilename(projectName: string, version: number): string {
  const slug = projectName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const safeName = slug || 'workspace';
  const safeVersion = Number.isInteger(version) && version > 0 ? version : 1;
  return `statesync-${safeName}-v${safeVersion}.json`;
}

export function buildWorkspaceExportPayload(
  snapshot: WorkspaceStateSnapshot,
  activeDevice?: { deviceId: string; deviceName: string }
): WorkspaceExportBundle {
  const validated = validateWorkspaceState(stripSensitiveKeys(snapshot));
  const cleanWorkspace = validated.sanitized ?? stripSensitiveKeys(snapshot);

  return {
    format: 'statesync-workspace-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    ...(activeDevice
      ? {
          exportedFromDevice: {
            deviceId: activeDevice.deviceId,
            deviceName: activeDevice.deviceName,
          },
        }
      : {}),
    workspace: cleanWorkspace,
  };
}
