export type WorkflowStage = 'planning' | 'design' | 'development' | 'review' | 'release';

export type WorkspaceTab = 'overview' | 'tasks' | 'notes' | 'activity';

export type TaskFilter = 'all' | 'open' | 'completed' | 'selected';

export type TaskSort = 'order' | 'priority' | 'title';

export type TaskViewMode = 'list' | 'board';

export type SyncStatus =
  | 'SYNCED'
  | 'SYNCING'
  | 'SAVED_LOCAL'
  | 'PENDING_SYNC'
  | 'CONFLICT'
  | 'OFFLINE';

export type ConflictResolutionStrategy = 'SERVER' | 'LOCAL' | 'KEEP_BOTH';

export interface TaskItem {
  id: number;
  title: string;
  summary?: string;
  imageDataUrl?: string;
  imageName?: string;
  createdAt?: string;
  updatedAt?: string;
  completed: boolean;
  priority: 'low' | 'medium' | 'high';
  assignee: string;
  stage: WorkflowStage;
}

export interface WorkspaceUIState {
  sidebarOpen: boolean;
  scrollPosition: number;
}

export interface WorkspaceStateSnapshot {
  workspaceId: number;
  activeProjectId: number;
  projectName: string;
  currentPage: string;
  activeTab: WorkspaceTab;
  workflowStage: WorkflowStage;
  selectedTasks: number[];
  taskFilter: TaskFilter;
  taskStageFilter?: WorkflowStage | 'all';
  taskSort: TaskSort;
  taskViewMode?: TaskViewMode;
  searchQuery: string;
  editorContent: string;
  notesContent: string;
  tasks: TaskItem[];
  ui: WorkspaceUIState;
  version: number;
  updatedAt: string;
  sourceDeviceId?: string;
  sourceDeviceName?: string;
}

export type WorkspaceChanges = Partial<
  Pick<
    WorkspaceStateSnapshot,
    | 'projectName'
    | 'currentPage'
    | 'activeTab'
    | 'workflowStage'
    | 'selectedTasks'
    | 'taskFilter'
    | 'taskStageFilter'
    | 'taskSort'
    | 'taskViewMode'
    | 'searchQuery'
    | 'editorContent'
    | 'notesContent'
    | 'tasks'
    | 'ui'
  >
>;

export interface PendingOperation {
  operationId: string;
  workspaceId: number;
  deviceId: string;
  deviceName: string;
  baseVersion: number;
  changes: WorkspaceChanges;
  snapshot: WorkspaceStateSnapshot;
  createdAt: string;
  retryCount: number;
  lastError?: string;
  status: 'PENDING' | 'SYNCING' | 'FAILED';
}

export interface WorkspaceSummary {
  id: number;
  name: string;
  description: string;
  currentVersion: number;
  updatedAt: string;
  lastCloudSavedAt?: string;
  workflowStage: WorkflowStage;
  taskCount: number;
  completedTaskCount: number;
  pendingCount?: number;
  hasConflict?: boolean;
}

export interface SnapshotHistoryItem {
  id: number;
  workspaceId: number;
  workspaceName?: string;
  version: number;
  deviceId: string;
  deviceName: string;
  createdAt: string;
  state: WorkspaceStateSnapshot;
}

export interface DeviceRecord {
  id: string;
  name: string;
  deviceType: 'desktop' | 'tablet' | 'mobile';
  lastSeen: string;
  lastSyncAt: string | null;
  revokedAt: string | null;
  status: 'ACTIVE' | 'OFFLINE' | 'REVOKED';
}

export interface ConflictRecord {
  id: number;
  workspaceId: number;
  workspaceName?: string;
  operationId: string;
  deviceId: string;
  deviceName: string;
  baseVersion: number;
  serverVersion: number;
  serverState: WorkspaceStateSnapshot;
  incomingChanges: WorkspaceChanges;
  incomingSnapshot: WorkspaceStateSnapshot;
  conflictedFields: string[];
  status: 'UNRESOLVED' | 'RESOLVED';
  resolutionStrategy?: ConflictResolutionStrategy;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface SyncLogRecord {
  id: number;
  workspaceId: number;
  workspaceName?: string;
  deviceId: string;
  deviceName: string;
  operationId: string;
  status: 'SYNCED' | 'CONFLICT' | 'RESTORED' | 'RESOLVED' | 'REJECTED';
  version?: number;
  message: string;
  createdAt: string;
}

export interface RecoverySummary {
  workspaceId: number;
  projectName: string;
  source: 'LOCAL_ONLY' | 'CLOUD' | 'LOCAL_AHEAD_OF_CLOUD' | 'MERGED_INIT';
  sourceDeviceName: string;
  cloudVersion: number | null;
  localVersion: number;
  pendingCount: number;
  activeTab: WorkspaceTab;
  workflowStage: WorkflowStage;
  restoredAt: string;
  recoveryLatencyMs: number;
  note: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  photoUrl?: string;
}

export interface LatencyMetrics {
  localSaveLatencyMs: number | null;
  syncLatencyMs: number | null;
  recoveryLatencyMs: number | null;
}
