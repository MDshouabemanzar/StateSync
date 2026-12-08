import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  analyzeConcurrencyConflict,
  applyStateChanges,
  mergeSnapshots,
  validateWorkspaceState,
} from '../lib/syncLogic';
import { isValidTaskImageDataUrl, MAX_TASK_SUMMARY_LENGTH } from '../utils/taskHelpers';
import type {
  ConflictRecord,
  ConflictResolutionStrategy,
  DeviceRecord,
  SnapshotHistoryItem,
  SyncLogRecord,
  TaskItem,
  UserProfile,
  WorkflowStage,
  WorkspaceChanges,
  WorkspaceStateSnapshot,
  WorkspaceSummary,
} from '../state/stateTypes';

export class DeviceRevokedError extends Error {
  constructor(message = 'This device has been revoked. Register or switch to an active device.') {
    super(message);
    this.name = 'DeviceRevokedError';
  }
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned || 'default-id';
}

function toIsoString(value: unknown, fallback = new Date().toISOString()): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim().length > 0 && !Number.isNaN(Date.parse(value))) {
    return value;
  }
  return fallback;
}

function generateNumericId(): number {
  return Date.now() * 100 + Math.floor(Math.random() * 100);
}

function buildCompactTaskSummary(task: TaskItem) {
  return {
    id: task.id,
    title: task.title.trim().slice(0, 200) || `Task ${task.id}`,
    summary: (task.summary || '').trim().slice(0, MAX_TASK_SUMMARY_LENGTH),
    imageName: (task.imageName || '').trim().slice(0, 120),
    hasImage: Boolean(task.imageDataUrl),
    completed: Boolean(task.completed),
    priority: task.priority,
    assignee: (task.assignee || 'Unassigned').trim().slice(0, 80),
    stage: task.stage,
    createdAt: task.createdAt || '',
    updatedAt: task.updatedAt || '',
  };
}

function buildWorkspaceFirestorePayload(
  uid: string,
  snapshot: WorkspaceStateSnapshot,
  options: {
    description: string;
    version: number;
    hasConflict: boolean;
    deviceId: string;
    deviceName: string;
    includeCreatedAt: boolean;
  }
) {
  const cleanState = validateWorkspaceState(snapshot).sanitized ?? snapshot;
  const completedCount = cleanState.tasks.filter((t) => t.completed).length;

  const basePayload = {
    workspaceId: cleanState.workspaceId,
    activeProjectId: cleanState.activeProjectId,
    ownerId: uid,
    projectName: cleanState.projectName.trim().slice(0, 120) || 'Untitled Workshop',
    description: options.description.trim().slice(0, 500),
    currentPage: cleanState.currentPage.slice(0, 200),
    activeTab: cleanState.activeTab,
    workflowStage: cleanState.workflowStage,
    selectedTasks: cleanState.selectedTasks.slice(0, 200),
    taskFilter: cleanState.taskFilter,
    taskStageFilter: cleanState.taskStageFilter || 'all',
    taskSort: cleanState.taskSort,
    taskViewMode: cleanState.taskViewMode || 'list',
    searchQuery: cleanState.searchQuery.slice(0, 200),
    editorContent: cleanState.editorContent.slice(0, 50000),
    notesContent: cleanState.notesContent.slice(0, 50000),
    ui: {
      sidebarOpen: Boolean(cleanState.ui?.sidebarOpen ?? true),
      scrollPosition: Math.max(0, Math.round(cleanState.ui?.scrollPosition ?? 0)),
    },
    version: Math.max(1, Math.round(options.version)),
    taskCount: Math.min(200, cleanState.tasks.length),
    completedTaskCount: Math.min(200, completedCount),
    hasConflict: options.hasConflict,
    sourceDeviceId: sanitizeId(options.deviceId),
    sourceDeviceName: (options.deviceName || 'Web Browser').trim().slice(0, 120),
    updatedAt: serverTimestamp(),
    lastCloudSavedAt: serverTimestamp(),
  };

  return options.includeCreatedAt
    ? { ...basePayload, createdAt: serverTimestamp() }
    : basePayload;
}

function buildTaskFirestorePayload(
  uid: string,
  workspaceId: number,
  task: TaskItem,
  includeCreatedAt: boolean
) {
  const safeImage = isValidTaskImageDataUrl(task.imageDataUrl) ? task.imageDataUrl : '';
  const safeImageName = safeImage && task.imageName ? task.imageName.trim().slice(0, 120) : '';
  const payload = {
    id: task.id,
    workspaceId,
    ownerId: uid,
    title: task.title.trim().slice(0, 200) || `Task ${task.id}`,
    summary: (task.summary || '').trim().slice(0, MAX_TASK_SUMMARY_LENGTH),
    imageDataUrl: safeImage,
    imageName: safeImageName,
    completed: Boolean(task.completed),
    priority: task.priority,
    assignee: (task.assignee || 'Unassigned').trim().slice(0, 80),
    stage: task.stage,
    clientCreatedAt: (task.createdAt || new Date().toISOString()).slice(0, 64),
    clientUpdatedAt: (task.updatedAt || '').slice(0, 64),
    updatedAt: serverTimestamp(),
  };

  return includeCreatedAt ? { ...payload, createdAt: serverTimestamp() } : payload;
}

function buildSnapshotFirestorePayload(
  uid: string,
  snapshot: WorkspaceStateSnapshot,
  version: number,
  deviceId: string,
  deviceName: string
) {
  const cleanState = validateWorkspaceState(snapshot).sanitized ?? snapshot;
  return {
    workspaceId: cleanState.workspaceId,
    workspaceName: cleanState.projectName.trim().slice(0, 120) || 'Untitled Workshop',
    ownerId: uid,
    version: Math.max(1, Math.round(version)),
    deviceId: sanitizeId(deviceId),
    deviceName: (deviceName || 'Web Browser').trim().slice(0, 120),
    projectName: cleanState.projectName.trim().slice(0, 120) || 'Untitled Workshop',
    currentPage: cleanState.currentPage.slice(0, 200),
    activeTab: cleanState.activeTab,
    workflowStage: cleanState.workflowStage,
    selectedTasks: cleanState.selectedTasks.slice(0, 200),
    taskFilter: cleanState.taskFilter,
    taskStageFilter: cleanState.taskStageFilter || 'all',
    taskSort: cleanState.taskSort,
    taskViewMode: cleanState.taskViewMode || 'list',
    searchQuery: cleanState.searchQuery.slice(0, 200),
    editorContent: cleanState.editorContent.slice(0, 50000),
    notesContent: cleanState.notesContent.slice(0, 50000),
    tasksSummary: cleanState.tasks.slice(0, 200).map(buildCompactTaskSummary),
    ui: {
      sidebarOpen: Boolean(cleanState.ui?.sidebarOpen ?? true),
      scrollPosition: Math.max(0, Math.round(cleanState.ui?.scrollPosition ?? 0)),
    },
    createdAt: serverTimestamp(),
  };
}

function docToTaskItem(data: Record<string, unknown>): TaskItem {
  const imageDataUrl = isValidTaskImageDataUrl(data.imageDataUrl) ? data.imageDataUrl : undefined;
  return {
    id: Number(data.id),
    title: String(data.title || 'Untitled Task'),
    ...(typeof data.summary === 'string' && data.summary.trim() ? { summary: data.summary } : {}),
    ...(imageDataUrl ? { imageDataUrl } : {}),
    ...(imageDataUrl && typeof data.imageName === 'string' && data.imageName.trim()
      ? { imageName: data.imageName }
      : {}),
    ...(typeof data.clientCreatedAt === 'string' && data.clientCreatedAt.trim()
      ? { createdAt: data.clientCreatedAt }
      : {}),
    ...(typeof data.clientUpdatedAt === 'string' && data.clientUpdatedAt.trim()
      ? { updatedAt: data.clientUpdatedAt }
      : {}),
    completed: Boolean(data.completed),
    priority:
      data.priority === 'low' || data.priority === 'medium' || data.priority === 'high'
        ? data.priority
        : 'medium',
    assignee: String(data.assignee || 'Unassigned'),
    stage: (String(data.stage || 'planning') as WorkflowStage),
  };
}

function docToWorkspaceSnapshot(
  wsData: Record<string, unknown>,
  tasks: TaskItem[]
): WorkspaceStateSnapshot {
  const raw = {
    workspaceId: Number(wsData.workspaceId),
    activeProjectId: Number(wsData.activeProjectId ?? wsData.workspaceId),
    projectName: String(wsData.projectName || 'Untitled Workshop'),
    currentPage: String(wsData.currentPage || `/workspace/${wsData.workspaceId}`),
    activeTab: wsData.activeTab,
    workflowStage: wsData.workflowStage,
    selectedTasks: Array.isArray(wsData.selectedTasks) ? wsData.selectedTasks : [],
    taskFilter: wsData.taskFilter,
    taskStageFilter: wsData.taskStageFilter,
    taskSort: wsData.taskSort,
    taskViewMode: wsData.taskViewMode,
    searchQuery: String(wsData.searchQuery || ''),
    editorContent: String(wsData.editorContent || ''),
    notesContent: String(wsData.notesContent || ''),
    tasks: tasks.sort((a, b) => a.id - b.id),
    ui:
      wsData.ui && typeof wsData.ui === 'object'
        ? wsData.ui
        : { sidebarOpen: true, scrollPosition: 0 },
    version: Number(wsData.version || 1),
    updatedAt: toIsoString(wsData.updatedAt),
    sourceDeviceId: typeof wsData.sourceDeviceId === 'string' ? wsData.sourceDeviceId : undefined,
    sourceDeviceName:
      typeof wsData.sourceDeviceName === 'string' ? wsData.sourceDeviceName : undefined,
  };
  const validated = validateWorkspaceState(raw);
  return validated.sanitized ?? (raw as WorkspaceStateSnapshot);
}

const inFlightUserProfiles = new Map<string, Promise<void>>();
const inFlightDevices = new Map<string, Promise<void>>();

export const firestoreService = {
  async ensureUserProfile(user: UserProfile): Promise<void> {
    const uid = sanitizeId(user.id);
    const existingFlight = inFlightUserProfiles.get(uid);
    if (existingFlight) {
      return existingFlight;
    }

    const run = (async () => {
      const userPath = `users/${uid}`;
      const userRef = doc(db, 'users', uid);

      let snap;
      try {
        snap = await getDoc(userRef);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, userPath);
      }

      const safeEmail = (user.email || `${uid}@users.local`).trim().slice(0, 254);
      const safeName = (user.name || safeEmail.split('@')[0] || 'StateSync User')
        .trim()
        .slice(0, 120);
      const safePhoto = (user.photoUrl || '').trim().slice(0, 1000);

      if (!snap.exists()) {
        try {
          await setDoc(userRef, {
            uid,
            email: safeEmail,
            name: safeName,
            photoUrl: safePhoto,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, userPath);
        }
        return;
      }

      const existing = snap.data();
      if (
        existing.email === safeEmail &&
        existing.name === safeName &&
        existing.photoUrl === safePhoto
      ) {
        return;
      }

      try {
        await updateDoc(userRef, {
          email: safeEmail,
          name: safeName,
          photoUrl: safePhoto,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }
    })();

    inFlightUserProfiles.set(uid, run);
    try {
      await run;
    } finally {
      if (inFlightUserProfiles.get(uid) === run) {
        inFlightUserProfiles.delete(uid);
      }
    }
  },

  async ensureDeviceActive(
    uid: string,
    device: { deviceId: string; deviceName: string; deviceType: 'desktop' | 'tablet' | 'mobile' },
    isSync = false
  ): Promise<void> {
    const safeUid = sanitizeId(uid);
    const safeDevId = sanitizeId(device.deviceId);
    const flightKey = `${safeUid}:${safeDevId}`;
    const existingFlight = inFlightDevices.get(flightKey);
    if (existingFlight && !isSync) {
      return existingFlight;
    }

    const run = (async () => {
      if (existingFlight) {
        await existingFlight.catch(() => undefined);
      }

      const devPath = `users/${safeUid}/devices/${safeDevId}`;
      const devRef = doc(db, 'users', safeUid, 'devices', safeDevId);

      let snap;
      try {
        snap = await getDoc(devRef);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, devPath);
      }

      if (snap.exists()) {
        const data = snap.data();
        if (data.status === 'REVOKED') {
          throw new DeviceRevokedError();
        }
        try {
          await updateDoc(devRef, {
            name: (device.deviceName || 'Web Browser').trim().slice(0, 120),
            deviceType: device.deviceType,
            status: 'ACTIVE',
            lastSeen: serverTimestamp(),
            lastSyncAt: isSync ? new Date().toISOString() : String(data.lastSyncAt || ''),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, devPath);
        }
      } else {
        try {
          await setDoc(devRef, {
            id: safeDevId,
            ownerId: safeUid,
            name: (device.deviceName || 'Web Browser').trim().slice(0, 120),
            deviceType: device.deviceType,
            status: 'ACTIVE',
            lastSeen: serverTimestamp(),
            lastSyncAt: isSync ? new Date().toISOString() : '',
            revokedAt: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, devPath);
        }
      }
    })();

    inFlightDevices.set(flightKey, run);
    try {
      await run;
    } finally {
      if (inFlightDevices.get(flightKey) === run) {
        inFlightDevices.delete(flightKey);
      }
    }
  },

  async listDevices(uid: string): Promise<DeviceRecord[]> {
    const safeUid = sanitizeId(uid);
    const colPath = `users/${safeUid}/devices`;
    try {
      const q = query(
        collection(db, 'users', safeUid, 'devices'),
        where('ownerId', '==', safeUid),
        limit(50)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id),
            name: String(data.name || 'Device'),
            deviceType: (data.deviceType as DeviceRecord['deviceType']) || 'desktop',
            lastSeen: toIsoString(data.lastSeen),
            lastSyncAt:
              typeof data.lastSyncAt === 'string' && data.lastSyncAt.length > 0
                ? data.lastSyncAt
                : null,
            revokedAt:
              typeof data.revokedAt === 'string' && data.revokedAt.length > 0
                ? data.revokedAt
                : null,
            status: (data.status as DeviceRecord['status']) || 'ACTIVE',
          };
        })
        .sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }
  },

  async registerDevice(
    uid: string,
    payload: { name: string; deviceType: 'desktop' | 'tablet' | 'mobile'; deviceId?: string }
  ): Promise<DeviceRecord> {
    const safeUid = sanitizeId(uid);
    const rawId =
      payload.deviceId ||
      `device-${payload.deviceType}-${Math.random().toString(36).slice(2, 10)}`;
    const safeDevId = sanitizeId(rawId);
    const devPath = `users/${safeUid}/devices/${safeDevId}`;

    try {
      await setDoc(doc(db, 'users', safeUid, 'devices', safeDevId), {
        id: safeDevId,
        ownerId: safeUid,
        name: payload.name.trim().slice(0, 120),
        deviceType: payload.deviceType,
        status: 'ACTIVE',
        lastSeen: serverTimestamp(),
        lastSyncAt: '',
        revokedAt: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const nowIso = new Date().toISOString();
      return {
        id: safeDevId,
        name: payload.name.trim().slice(0, 120),
        deviceType: payload.deviceType,
        lastSeen: nowIso,
        lastSyncAt: null,
        revokedAt: null,
        status: 'ACTIVE',
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, devPath);
    }
  },

  async revokeDevice(uid: string, deviceId: string): Promise<void> {
    const safeUid = sanitizeId(uid);
    const safeDevId = sanitizeId(deviceId);
    const devPath = `users/${safeUid}/devices/${safeDevId}`;
    try {
      await updateDoc(doc(db, 'users', safeUid, 'devices', safeDevId), {
        status: 'REVOKED',
        revokedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, devPath);
    }
  },

  async listWorkspaces(uid: string): Promise<WorkspaceSummary[]> {
    const safeUid = sanitizeId(uid);
    const colPath = `users/${safeUid}/workspaces`;
    try {
      const q = query(
        collection(db, 'users', safeUid, 'workspaces'),
        where('ownerId', '==', safeUid),
        limit(50)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: Number(data.workspaceId),
            name: String(data.projectName || 'Untitled Workshop'),
            description: String(data.description || ''),
            currentVersion: Number(data.version || 1),
            updatedAt: toIsoString(data.updatedAt),
            lastCloudSavedAt: toIsoString(data.lastCloudSavedAt, toIsoString(data.updatedAt)),
            workflowStage: (data.workflowStage as WorkflowStage) || 'planning',
            taskCount: Number(data.taskCount || 0),
            completedTaskCount: Number(data.completedTaskCount || 0),
            hasConflict: Boolean(data.hasConflict),
          };
        })
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }
  },

  async createWorkspace(
    uid: string,
    payload: {
      name: string;
      description: string;
      deviceId: string;
      deviceName: string;
      deviceType: 'desktop' | 'tablet' | 'mobile';
      seedSample?: boolean;
    }
  ): Promise<{ workspace: WorkspaceSummary; state: WorkspaceStateSnapshot }> {
    const safeUid = sanitizeId(uid);
    await this.ensureDeviceActive(safeUid, payload, true);

    const existingList = await this.listWorkspaces(safeUid);
    const maxExistingId = existingList.reduce((acc, w) => Math.max(acc, w.id), 0);
    const workspaceId = maxExistingId + 1;
    const nowIso = new Date().toISOString();

    const sampleTasks: TaskItem[] = payload.seedSample
      ? [
          {
            id: 1,
            title: 'Capture workshop requirements & deliverables',
            summary: 'Define milestones, workflow stages, and core architecture specs.',
            completed: true,
            priority: 'high',
            assignee: payload.deviceName || 'Owner',
            stage: 'planning',
            createdAt: nowIso,
          },
          {
            id: 2,
            title: 'Design offline-first sync & cloud recovery flow',
            summary: 'Verify IndexedDB local snapshots sync cleanly to Cloud Firestore.',
            completed: false,
            priority: 'high',
            assignee: payload.deviceName || 'Owner',
            stage: 'design',
            createdAt: nowIso,
          },
          {
            id: 3,
            title: 'Verify Save to Cloud across devices',
            summary: 'Save workshop state to cloud and open on a secondary browser.',
            completed: false,
            priority: 'medium',
            assignee: payload.deviceName || 'Owner',
            stage: 'development',
            createdAt: nowIso,
          },
        ]
      : [];

    const initialState: WorkspaceStateSnapshot = {
      workspaceId,
      activeProjectId: workspaceId,
      projectName: payload.name.trim().slice(0, 120) || 'Untitled Workshop',
      currentPage: `/workspace/${workspaceId}`,
      activeTab: 'overview',
      workflowStage: payload.seedSample ? 'design' : 'planning',
      selectedTasks: sampleTasks.length > 0 ? [2] : [],
      taskFilter: 'all',
      taskStageFilter: 'all',
      taskSort: 'order',
      taskViewMode: 'list',
      searchQuery: '',
      editorContent: payload.seedSample
        ? 'Workshop initialized with Cloud Firestore synchronization and local IndexedDB backup.\n\nEdit tasks, brief, or notes and click "Save to Cloud" anytime to commit your entire workshop.'
        : '',
      notesContent: payload.seedSample
        ? 'All edits save locally immediately and sync to Firebase Cloud when online.'
        : '',
      tasks: sampleTasks,
      ui: { sidebarOpen: true, scrollPosition: 0 },
      version: 1,
      updatedAt: nowIso,
      sourceDeviceId: sanitizeId(payload.deviceId),
      sourceDeviceName: payload.deviceName,
    };

    const wsPath = `users/${safeUid}/workspaces/${workspaceId}`;
    try {
      const batch = writeBatch(db);
      const wsRef = doc(db, 'users', safeUid, 'workspaces', String(workspaceId));

      batch.set(
        wsRef,
        buildWorkspaceFirestorePayload(safeUid, initialState, {
          description: payload.description,
          version: 1,
          hasConflict: false,
          deviceId: payload.deviceId,
          deviceName: payload.deviceName,
          includeCreatedAt: true,
        })
      );

      for (const task of sampleTasks) {
        const taskRef = doc(
          db,
          'users',
          safeUid,
          'workspaces',
          String(workspaceId),
          'tasks',
          String(task.id)
        );
        batch.set(taskRef, buildTaskFirestorePayload(safeUid, workspaceId, task, true));
      }

      const snapRef = doc(
        db,
        'users',
        safeUid,
        'workspaces',
        String(workspaceId),
        'snapshots',
        '1'
      );
      batch.set(
        snapRef,
        buildSnapshotFirestorePayload(
          safeUid,
          initialState,
          1,
          payload.deviceId,
          payload.deviceName
        )
      );

      const logId = generateNumericId();
      const logRef = doc(db, 'users', safeUid, 'syncLogs', String(logId));
      batch.set(logRef, {
        id: logId,
        ownerId: safeUid,
        workspaceId,
        workspaceName: initialState.projectName,
        deviceId: sanitizeId(payload.deviceId),
        deviceName: payload.deviceName.slice(0, 120),
        operationId: `init-ws-${workspaceId}-${logId}`,
        status: 'SYNCED',
        version: 1,
        message: `Created workshop "${initialState.projectName}" in Cloud Firestore`,
        createdAt: serverTimestamp(),
      });

      await batch.commit();

      return {
        workspace: {
          id: workspaceId,
          name: initialState.projectName,
          description: payload.description.trim().slice(0, 500),
          currentVersion: 1,
          updatedAt: nowIso,
          lastCloudSavedAt: nowIso,
          workflowStage: initialState.workflowStage,
          taskCount: sampleTasks.length,
          completedTaskCount: sampleTasks.filter((t) => t.completed).length,
          hasConflict: false,
        },
        state: initialState,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, wsPath);
    }
  },

  async getWorkspaceState(
    uid: string,
    workspaceId: number
  ): Promise<{
    workspace: WorkspaceSummary;
    state: WorkspaceStateSnapshot;
    conflicts: ConflictRecord[];
  } | null> {
    const safeUid = sanitizeId(uid);
    const wsPath = `users/${safeUid}/workspaces/${workspaceId}`;

    try {
      const wsSnap = await getDoc(doc(db, 'users', safeUid, 'workspaces', String(workspaceId)));
      if (!wsSnap.exists()) {
        return null;
      }
      const wsData = wsSnap.data();

      const tasksQuery = query(
        collection(db, 'users', safeUid, 'workspaces', String(workspaceId), 'tasks'),
        where('ownerId', '==', safeUid),
        limit(200)
      );
      const tasksSnap = await getDocs(tasksQuery);
      const tasks = tasksSnap.docs.map((d) => docToTaskItem(d.data()));

      const state = docToWorkspaceSnapshot(wsData, tasks);

      const conflictsQuery = query(
        collection(db, 'users', safeUid, 'workspaces', String(workspaceId), 'conflicts'),
        where('ownerId', '==', safeUid),
        limit(20)
      );
      const conflictsSnap = await getDocs(conflictsQuery);
      const conflicts: ConflictRecord[] = conflictsSnap.docs
        .map((d) => this._docToConflictRecord(d.data(), state))
        .filter((c) => c.status === 'UNRESOLVED');

      return {
        workspace: {
          id: workspaceId,
          name: state.projectName,
          description: String(wsData.description || ''),
          currentVersion: state.version,
          updatedAt: state.updatedAt,
          lastCloudSavedAt: toIsoString(wsData.lastCloudSavedAt, state.updatedAt),
          workflowStage: state.workflowStage,
          taskCount: tasks.length,
          completedTaskCount: tasks.filter((t) => t.completed).length,
          hasConflict: conflicts.length > 0 || Boolean(wsData.hasConflict),
        },
        state,
        conflicts,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, wsPath);
    }
  },

  async saveFullWorkspaceToCloud(
    uid: string,
    snapshot: WorkspaceStateSnapshot,
    device: { deviceId: string; deviceName: string; deviceType: 'desktop' | 'tablet' | 'mobile' },
    options?: {
      description?: string;
      reason?: 'SAVE_TO_CLOUD' | 'SYNC' | 'RESTORE' | 'RESOLVE';
      customMessage?: string;
      logStatus?: SyncLogRecord['status'];
    }
  ): Promise<{ newVersion: number; state: WorkspaceStateSnapshot; syncLatencyMs: number }> {
    const start = performance.now();
    const safeUid = sanitizeId(uid);
    const workspaceId = snapshot.workspaceId;
    const wsPath = `users/${safeUid}/workspaces/${workspaceId}`;

    await this.ensureDeviceActive(safeUid, device, true);

    try {
      const wsRef = doc(db, 'users', safeUid, 'workspaces', String(workspaceId));
      const wsSnap = await getDoc(wsRef);
      const existsInCloud = wsSnap.exists();
      const cloudData = existsInCloud ? wsSnap.data() : null;
      const cloudVersion = cloudData ? Number(cloudData.version || 1) : 0;
      const nextVersion = existsInCloud
        ? Math.max(cloudVersion, snapshot.version) + 1
        : Math.max(1, snapshot.version);

      const tasksColRef = collection(db, 'users', safeUid, 'workspaces', String(workspaceId), 'tasks');
      const existingTasksSnap = existsInCloud
        ? await getDocs(query(tasksColRef, where('ownerId', '==', safeUid), limit(200)))
        : null;

      const existingTaskMap = new Map<string, Record<string, unknown>>();
      if (existingTasksSnap) {
        for (const docSnap of existingTasksSnap.docs) {
          existingTaskMap.set(docSnap.id, docSnap.data());
        }
      }

      const cleanSnapshot = validateWorkspaceState({
        ...snapshot,
        version: nextVersion,
        updatedAt: new Date().toISOString(),
        sourceDeviceId: sanitizeId(device.deviceId),
        sourceDeviceName: device.deviceName,
      }).sanitized ?? {
        ...snapshot,
        version: nextVersion,
        updatedAt: new Date().toISOString(),
        sourceDeviceId: sanitizeId(device.deviceId),
        sourceDeviceName: device.deviceName,
      };

      const batch = writeBatch(db);
      const description =
        options?.description !== undefined
          ? options.description
          : cloudData
            ? String(cloudData.description || '')
            : '';

      const wsPayload = buildWorkspaceFirestorePayload(safeUid, cleanSnapshot, {
        description,
        version: nextVersion,
        hasConflict: false,
        deviceId: device.deviceId,
        deviceName: device.deviceName,
        includeCreatedAt: !existsInCloud,
      });

      if (existsInCloud) {
        batch.update(wsRef, wsPayload);
      } else {
        batch.set(wsRef, wsPayload);
      }

      const incomingTaskIds = new Set<string>();
      for (const task of cleanSnapshot.tasks.slice(0, 200)) {
        const taskIdStr = String(task.id);
        incomingTaskIds.add(taskIdStr);
        const taskRef = doc(
          db,
          'users',
          safeUid,
          'workspaces',
          String(workspaceId),
          'tasks',
          taskIdStr
        );
        const alreadyExists = existingTaskMap.has(taskIdStr);
        const taskPayload = buildTaskFirestorePayload(
          safeUid,
          workspaceId,
          task,
          !alreadyExists
        );
        if (alreadyExists) {
          batch.update(taskRef, taskPayload);
        } else {
          batch.set(taskRef, taskPayload);
        }
      }

      for (const oldTaskId of existingTaskMap.keys()) {
        if (!incomingTaskIds.has(oldTaskId)) {
          batch.delete(
            doc(db, 'users', safeUid, 'workspaces', String(workspaceId), 'tasks', oldTaskId)
          );
        }
      }

      const snapRef = doc(
        db,
        'users',
        safeUid,
        'workspaces',
        String(workspaceId),
        'snapshots',
        String(nextVersion)
      );
      batch.set(
        snapRef,
        buildSnapshotFirestorePayload(
          safeUid,
          cleanSnapshot,
          nextVersion,
          device.deviceId,
          device.deviceName
        )
      );

      const logId = generateNumericId();
      const logRef = doc(db, 'users', safeUid, 'syncLogs', String(logId));
      const reason = options?.reason || 'SAVE_TO_CLOUD';
      const defaultMsg =
        reason === 'SAVE_TO_CLOUD'
          ? `Saved entire workshop to Cloud (v${nextVersion}, ${cleanSnapshot.tasks.length} tasks)`
          : `Synchronized workshop changes to Cloud (v${nextVersion})`;

      batch.set(logRef, {
        id: logId,
        ownerId: safeUid,
        workspaceId,
        workspaceName: cleanSnapshot.projectName,
        deviceId: sanitizeId(device.deviceId),
        deviceName: device.deviceName.slice(0, 120),
        operationId: `${reason.toLowerCase()}-${logId}`,
        status: options?.logStatus || 'SYNCED',
        version: nextVersion,
        message: (options?.customMessage || defaultMsg).slice(0, 500),
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      const syncLatencyMs = Math.max(1, Math.round((performance.now() - start) * 10) / 10);
      return { newVersion: nextVersion, state: cleanSnapshot, syncLatencyMs };
    } catch (error) {
      if (error instanceof DeviceRevokedError) throw error;
      handleFirestoreError(error, OperationType.WRITE, wsPath);
    }
  },

  async syncOperation(
    uid: string,
    payload: {
      workspaceId: number;
      deviceId: string;
      deviceName: string;
      deviceType: 'desktop' | 'tablet' | 'mobile';
      operationId: string;
      baseVersion: number;
      changes: WorkspaceChanges;
      snapshot: WorkspaceStateSnapshot;
    }
  ): Promise<{
    status: 'SYNCED' | 'CONFLICT';
    state?: WorkspaceStateSnapshot;
    conflict?: ConflictRecord;
  }> {
    const safeUid = sanitizeId(uid);
    const wsPath = `users/${safeUid}/workspaces/${payload.workspaceId}`;

    await this.ensureDeviceActive(safeUid, payload, true);

    try {
      const currentCloud = await this.getWorkspaceState(safeUid, payload.workspaceId);
      if (!currentCloud) {
        const saved = await this.saveFullWorkspaceToCloud(safeUid, payload.snapshot, payload, {
          reason: 'SYNC',
        });
        return { status: 'SYNCED', state: saved.state };
      }

      const serverSnapshot = currentCloud.state;

      if (payload.baseVersion >= serverSnapshot.version) {
        const merged = applyStateChanges(
          serverSnapshot,
          payload.changes,
          serverSnapshot.version,
          { deviceId: payload.deviceId, deviceName: payload.deviceName }
        );
        const saved = await this.saveFullWorkspaceToCloud(safeUid, merged, payload, {
          description: currentCloud.workspace.description,
          reason: 'SYNC',
        });
        return { status: 'SYNCED', state: saved.state };
      }

      // Base version behind cloud version: fetch ancestor snapshot if available
      let ancestorSnapshot: WorkspaceStateSnapshot | undefined;
      try {
        const ancSnap = await getDoc(
          doc(
            db,
            'users',
            safeUid,
            'workspaces',
            String(payload.workspaceId),
            'snapshots',
            String(payload.baseVersion)
          )
        );
        if (ancSnap.exists()) {
          ancestorSnapshot = this._docToSnapshotState(ancSnap.data(), serverSnapshot.tasks);
        }
      } catch {
        ancestorSnapshot = undefined;
      }

      const analysis = analyzeConcurrencyConflict(
        serverSnapshot,
        payload.changes,
        ancestorSnapshot
      );

      if (!analysis.hasConflict && analysis.autoMergedSnapshot) {
        const saved = await this.saveFullWorkspaceToCloud(
          safeUid,
          analysis.autoMergedSnapshot,
          payload,
          {
            description: currentCloud.workspace.description,
            reason: 'SYNC',
            customMessage: `Auto-merged non-conflicting edits cleanly on top of v${serverSnapshot.version}`,
          }
        );
        return { status: 'SYNCED', state: saved.state };
      }

      // True conflict -> persist ConflictRecord in Firestore
      const conflictId = generateNumericId();
      const batch = writeBatch(db);
      const conflictRef = doc(
        db,
        'users',
        safeUid,
        'workspaces',
        String(payload.workspaceId),
        'conflicts',
        String(conflictId)
      );

      batch.set(conflictRef, {
        id: conflictId,
        workspaceId: payload.workspaceId,
        workspaceName: serverSnapshot.projectName.slice(0, 120),
        ownerId: safeUid,
        operationId: payload.operationId.slice(0, 128),
        deviceId: sanitizeId(payload.deviceId),
        deviceName: payload.deviceName.slice(0, 120),
        baseVersion: payload.baseVersion,
        serverVersion: serverSnapshot.version,
        conflictedFields: analysis.conflictedFields.slice(0, 20),
        serverEditorContent: serverSnapshot.editorContent.slice(0, 50000),
        serverNotesContent: serverSnapshot.notesContent.slice(0, 50000),
        serverWorkflowStage: serverSnapshot.workflowStage,
        serverSelectedTasks: serverSnapshot.selectedTasks.slice(0, 200),
        incomingEditorContent: payload.snapshot.editorContent.slice(0, 50000),
        incomingNotesContent: payload.snapshot.notesContent.slice(0, 50000),
        incomingWorkflowStage: payload.snapshot.workflowStage,
        incomingSelectedTasks: payload.snapshot.selectedTasks.slice(0, 200),
        status: 'UNRESOLVED',
        resolutionStrategy: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'users', safeUid, 'workspaces', String(payload.workspaceId)), {
        hasConflict: true,
        updatedAt: serverTimestamp(),
      });

      const logId = generateNumericId();
      batch.set(doc(db, 'users', safeUid, 'syncLogs', String(logId)), {
        id: logId,
        ownerId: safeUid,
        workspaceId: payload.workspaceId,
        workspaceName: serverSnapshot.projectName.slice(0, 120),
        deviceId: sanitizeId(payload.deviceId),
        deviceName: payload.deviceName.slice(0, 120),
        operationId: payload.operationId.slice(0, 128),
        status: 'CONFLICT',
        version: serverSnapshot.version,
        message: `Conflict on ${analysis.conflictedFields.join(', ')} (base v${payload.baseVersion} vs cloud v${serverSnapshot.version})`,
        createdAt: serverTimestamp(),
      });

      await batch.commit();

      const conflictRecord: ConflictRecord = {
        id: conflictId,
        workspaceId: payload.workspaceId,
        workspaceName: serverSnapshot.projectName,
        operationId: payload.operationId,
        deviceId: payload.deviceId,
        deviceName: payload.deviceName,
        baseVersion: payload.baseVersion,
        serverVersion: serverSnapshot.version,
        serverState: serverSnapshot,
        incomingChanges: payload.changes,
        incomingSnapshot: payload.snapshot,
        conflictedFields: analysis.conflictedFields,
        status: 'UNRESOLVED',
        createdAt: new Date().toISOString(),
      };

      return { status: 'CONFLICT', conflict: conflictRecord };
    } catch (error) {
      if (error instanceof DeviceRevokedError) throw error;
      handleFirestoreError(error, OperationType.WRITE, wsPath);
    }
  },

  async resolveConflict(
    uid: string,
    conflict: ConflictRecord,
    strategy: ConflictResolutionStrategy,
    device: { deviceId: string; deviceName: string; deviceType: 'desktop' | 'tablet' | 'mobile' }
  ): Promise<{ newVersion: number; state: WorkspaceStateSnapshot }> {
    const safeUid = sanitizeId(uid);
    const conflictPath = `users/${safeUid}/workspaces/${conflict.workspaceId}/conflicts/${conflict.id}`;
    const merged = mergeSnapshots(conflict.serverState, conflict.incomingSnapshot, strategy);

    const saved = await this.saveFullWorkspaceToCloud(safeUid, merged, device, {
      reason: 'RESOLVE',
      logStatus: 'RESOLVED',
      customMessage: `Resolved conflict #${conflict.id} using strategy ${strategy}`,
    });

    try {
      await updateDoc(
        doc(
          db,
          'users',
          safeUid,
          'workspaces',
          String(conflict.workspaceId),
          'conflicts',
          String(conflict.id)
        ),
        {
          status: 'RESOLVED',
          resolutionStrategy: strategy,
          updatedAt: serverTimestamp(),
        }
      );
      return { newVersion: saved.newVersion, state: saved.state };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, conflictPath);
    }
  },

  async getHistory(
    uid: string,
    workspaceId: number | 'all',
    workspaces: WorkspaceSummary[]
  ): Promise<SnapshotHistoryItem[]> {
    const safeUid = sanitizeId(uid);
    const targetIds =
      workspaceId === 'all' ? workspaces.slice(0, 15).map((w) => w.id) : [workspaceId];

    const items: SnapshotHistoryItem[] = [];
    for (const wsId of targetIds) {
      const colPath = `users/${safeUid}/workspaces/${wsId}/snapshots`;
      try {
        const snap = await getDocs(
          query(
            collection(db, 'users', safeUid, 'workspaces', String(wsId), 'snapshots'),
            where('ownerId', '==', safeUid),
            limit(25)
          )
        );
        for (const d of snap.docs) {
          const data = d.data();
          const state = this._docToSnapshotState(data);
          items.push({
            id: Number(`${wsId}${String(data.version).padStart(4, '0')}`),
            workspaceId: wsId,
            workspaceName: String(data.workspaceName || state.projectName),
            version: Number(data.version || 1),
            deviceId: String(data.deviceId || ''),
            deviceName: String(data.deviceName || 'Cloud'),
            createdAt: toIsoString(data.createdAt),
            state,
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, colPath);
      }
    }

    return items.sort((a, b) => {
      const timeDiff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      return timeDiff !== 0 ? timeDiff : b.version - a.version;
    });
  },

  async getConflicts(
    uid: string,
    workspaceId: number | 'all',
    workspaces: WorkspaceSummary[]
  ): Promise<ConflictRecord[]> {
    const safeUid = sanitizeId(uid);
    const targetIds =
      workspaceId === 'all' ? workspaces.slice(0, 15).map((w) => w.id) : [workspaceId];

    const results: ConflictRecord[] = [];
    for (const wsId of targetIds) {
      const colPath = `users/${safeUid}/workspaces/${wsId}/conflicts`;
      try {
        const snap = await getDocs(
          query(
            collection(db, 'users', safeUid, 'workspaces', String(wsId), 'conflicts'),
            where('ownerId', '==', safeUid),
            limit(20)
          )
        );
        for (const d of snap.docs) {
          results.push(this._docToConflictRecord(d.data()));
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, colPath);
      }
    }
    return results.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },

  async restoreSnapshot(
    uid: string,
    workspaceId: number,
    version: number,
    device: { deviceId: string; deviceName: string; deviceType: 'desktop' | 'tablet' | 'mobile' }
  ): Promise<{ newVersion: number; state: WorkspaceStateSnapshot }> {
    const safeUid = sanitizeId(uid);
    const snapPath = `users/${safeUid}/workspaces/${workspaceId}/snapshots/${version}`;

    let snapData: Record<string, unknown>;
    try {
      const snapDoc = await getDoc(
        doc(db, 'users', safeUid, 'workspaces', String(workspaceId), 'snapshots', String(version))
      );
      if (!snapDoc.exists()) {
        throw new Error(`Snapshot v${version} was not found in Cloud Firestore.`);
      }
      snapData = snapDoc.data();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, snapPath);
    }

    // Preserve existing compressed images for matching tasks when restoring
    const existingCloud = await this.getWorkspaceState(safeUid, workspaceId).catch(() => null);
    const restoredState = this._docToSnapshotState(
      snapData,
      existingCloud?.state.tasks || []
    );

    const saved = await this.saveFullWorkspaceToCloud(safeUid, restoredState, device, {
      description: existingCloud?.workspace.description || '',
      reason: 'RESTORE',
      logStatus: 'RESTORED',
      customMessage: `Restored workshop snapshot v${version} as cloud version`,
    });

    return { newVersion: saved.newVersion, state: saved.state };
  },

  async getLogs(uid: string, workspaceId: number | 'all'): Promise<SyncLogRecord[]> {
    const safeUid = sanitizeId(uid);
    const colPath = `users/${safeUid}/syncLogs`;
    try {
      const snap = await getDocs(
        query(
          collection(db, 'users', safeUid, 'syncLogs'),
          where('ownerId', '==', safeUid),
          limit(50)
        )
      );
      const logs: SyncLogRecord[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: Number(data.id),
            workspaceId: Number(data.workspaceId),
            workspaceName: String(data.workspaceName || ''),
            deviceId: String(data.deviceId || ''),
            deviceName: String(data.deviceName || ''),
            operationId: String(data.operationId || ''),
            status: (data.status as SyncLogRecord['status']) || 'SYNCED',
            version: typeof data.version === 'number' ? data.version : undefined,
            message: String(data.message || ''),
            createdAt: toIsoString(data.createdAt),
          };
        })
        .filter((log) => workspaceId === 'all' || log.workspaceId === workspaceId)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

      return logs;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }
  },

  _docToSnapshotState(
    data: Record<string, unknown>,
    imageLookupTasks: TaskItem[] = []
  ): WorkspaceStateSnapshot {
    const imageMap = new Map<number, { imageDataUrl?: string; imageName?: string }>();
    for (const t of imageLookupTasks) {
      if (t.imageDataUrl) {
        imageMap.set(t.id, { imageDataUrl: t.imageDataUrl, imageName: t.imageName });
      }
    }

    const rawTasks = Array.isArray(data.tasksSummary) ? data.tasksSummary : [];
    const tasks: TaskItem[] = rawTasks.map((item) => {
      const t = item as Record<string, unknown>;
      const id = Number(t.id);
      const img = imageMap.get(id);
      return {
        id,
        title: String(t.title || `Task ${id}`),
        ...(typeof t.summary === 'string' && t.summary.trim() ? { summary: t.summary } : {}),
        ...(img?.imageDataUrl ? { imageDataUrl: img.imageDataUrl } : {}),
        ...(img?.imageName ? { imageName: img.imageName } : {}),
        ...(typeof t.createdAt === 'string' && t.createdAt ? { createdAt: t.createdAt } : {}),
        ...(typeof t.updatedAt === 'string' && t.updatedAt ? { updatedAt: t.updatedAt } : {}),
        completed: Boolean(t.completed),
        priority:
          t.priority === 'low' || t.priority === 'medium' || t.priority === 'high'
            ? t.priority
            : 'medium',
        assignee: String(t.assignee || 'Unassigned'),
        stage: (String(t.stage || 'planning') as WorkflowStage),
      };
    });

    const raw = {
      workspaceId: Number(data.workspaceId),
      activeProjectId: Number(data.workspaceId),
      projectName: String(data.projectName || data.workspaceName || 'Untitled Workshop'),
      currentPage: String(data.currentPage || `/workspace/${data.workspaceId}`),
      activeTab: data.activeTab,
      workflowStage: data.workflowStage,
      selectedTasks: Array.isArray(data.selectedTasks) ? data.selectedTasks : [],
      taskFilter: data.taskFilter,
      taskStageFilter: data.taskStageFilter,
      taskSort: data.taskSort,
      taskViewMode: data.taskViewMode,
      searchQuery: String(data.searchQuery || ''),
      editorContent: String(data.editorContent || ''),
      notesContent: String(data.notesContent || ''),
      tasks,
      ui: data.ui && typeof data.ui === 'object' ? data.ui : { sidebarOpen: true, scrollPosition: 0 },
      version: Number(data.version || 1),
      updatedAt: toIsoString(data.createdAt),
      sourceDeviceId: typeof data.deviceId === 'string' ? data.deviceId : undefined,
      sourceDeviceName: typeof data.deviceName === 'string' ? data.deviceName : undefined,
    };

    return validateWorkspaceState(raw).sanitized ?? (raw as WorkspaceStateSnapshot);
  },

  _docToConflictRecord(
    data: Record<string, unknown>,
    liveServerState?: WorkspaceStateSnapshot
  ): ConflictRecord {
    const workspaceId = Number(data.workspaceId);
    const serverState: WorkspaceStateSnapshot = liveServerState || {
      workspaceId,
      activeProjectId: workspaceId,
      projectName: String(data.workspaceName || 'Workspace'),
      currentPage: `/workspace/${workspaceId}`,
      activeTab: 'overview',
      workflowStage: (data.serverWorkflowStage as WorkflowStage) || 'planning',
      selectedTasks: Array.isArray(data.serverSelectedTasks)
        ? (data.serverSelectedTasks as number[])
        : [],
      taskFilter: 'all',
      taskStageFilter: 'all',
      taskSort: 'order',
      taskViewMode: 'list',
      searchQuery: '',
      editorContent: String(data.serverEditorContent || ''),
      notesContent: String(data.serverNotesContent || ''),
      tasks: [],
      ui: { sidebarOpen: true, scrollPosition: 0 },
      version: Number(data.serverVersion || 1),
      updatedAt: toIsoString(data.createdAt),
      sourceDeviceName: 'Cloud',
    };

    const incomingSnapshot: WorkspaceStateSnapshot = {
      ...serverState,
      workflowStage: (data.incomingWorkflowStage as WorkflowStage) || 'planning',
      selectedTasks: Array.isArray(data.incomingSelectedTasks)
        ? (data.incomingSelectedTasks as number[])
        : [],
      editorContent: String(data.incomingEditorContent || ''),
      notesContent: String(data.incomingNotesContent || ''),
      version: Number(data.baseVersion || 1),
      sourceDeviceId: String(data.deviceId || ''),
      sourceDeviceName: String(data.deviceName || 'This Device'),
    };

    return {
      id: Number(data.id),
      workspaceId,
      workspaceName: String(data.workspaceName || ''),
      operationId: String(data.operationId || ''),
      deviceId: String(data.deviceId || ''),
      deviceName: String(data.deviceName || ''),
      baseVersion: Number(data.baseVersion || 1),
      serverVersion: Number(data.serverVersion || 1),
      serverState,
      incomingChanges: {},
      incomingSnapshot,
      conflictedFields: Array.isArray(data.conflictedFields)
        ? (data.conflictedFields as string[])
        : ['editorContent'],
      status: (data.status as ConflictRecord['status']) || 'UNRESOLVED',
      resolutionStrategy: data.resolutionStrategy
        ? (data.resolutionStrategy as ConflictResolutionStrategy)
        : undefined,
      createdAt: toIsoString(data.createdAt),
      resolvedAt: data.status === 'RESOLVED' ? toIsoString(data.updatedAt) : null,
    };
  },
};
