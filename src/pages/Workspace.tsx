import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CloudUpload,
  Laptop,
  RefreshCw,
  X,
} from 'lucide-react';
import { useWorkspaceStore } from '../state/workspaceStore';
import { useAutoSave } from '../hooks/useAutoSave';
import { useRecovery } from '../hooks/useRecovery';
import {
  WORKFLOW_STAGES,
  buildWorkspaceExportPayload,
} from '../lib/syncLogic';
import { createNewTaskItem, updateTaskItem, type UpdateTaskInput } from '../utils/taskHelpers';
import {
  buildWorkspaceReportFilename,
  generateWorkspaceDocHtml,
  generateWorkspacePdfBytes,
  type ExportFormat,
} from '../utils/workspaceExport';
import { firestoreService } from '../services/firestoreService';
import { SyncStatus } from '../components/SyncStatus';
import { RecoveryModal } from '../components/RecoveryModal';
import { TaskSection } from '../components/TaskSection';
import { ExportMenu } from '../components/ExportMenu';
import type {
  SyncLogRecord,
  TaskItem,
  WorkflowStage,
  WorkspaceTab,
} from '../state/stateTypes';

interface WorkspacePageProps {
  statePanelOpen: boolean;
  onCloseStatePanel: () => void;
}

const PRIORITY_ORDER: Record<TaskItem['priority'], number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export function Workspace({ statePanelOpen, onCloseStatePanel }: WorkspacePageProps) {
  const {
    user,
    currentState,
    loadingWorkspace,
    isOnline,
    wsConnected,
    activeDevice,
    devices,
    lastCloudSyncAt,
    savingToCloud,
    cloudSaveSuccessAt,
    pendingOps,
    activeConflict,
    openConflictModal,
    triggerSyncNow,
    saveWorkshopToCloud,
    switchActiveDevice,
    metrics,
    navigateTo,
  } = useWorkspaceStore();

  const {
    updateDebounced,
    updateImmediate,
    updateScrollPosition,
    syncStatus,
    syncMessage,
  } = useAutoSave();

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const { recoverySummary, dismissRecoverySummary } = useRecovery(scrollContainerRef);

  const [showRecoveryModal, setShowRecoveryModal] = useState(false);
  const [workspaceLogs, setWorkspaceLogs] = useState<SyncLogRecord[]>([]);
  const [exportedFormatFeedback, setExportedFormatFeedback] = useState<ExportFormat | null>(null);

  useEffect(() => {
    if (!user?.id || !currentState || currentState.activeTab !== 'activity' || !isOnline) return;
    firestoreService
      .getLogs(user.id, currentState.workspaceId)
      .then((logs) => setWorkspaceLogs(logs))
      .catch(() => undefined);
  }, [user?.id, currentState?.workspaceId, currentState?.activeTab, currentState?.version, isOnline]);

  const boardTasks = useMemo(() => {
    if (!currentState) return [];
    const selectedSet = new Set(currentState.selectedTasks);
    const q = currentState.searchQuery.trim().toLowerCase();

    let list = currentState.tasks.filter((task) => {
      if (
        q &&
        !task.title.toLowerCase().includes(q) &&
        !(task.summary || '').toLowerCase().includes(q) &&
        !task.assignee.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (currentState.taskFilter === 'open') return !task.completed;
      if (currentState.taskFilter === 'completed') return task.completed;
      if (currentState.taskFilter === 'selected') return selectedSet.has(task.id);
      return true;
    });

    if (currentState.taskSort === 'priority') {
      list = [...list].sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);
    } else if (currentState.taskSort === 'title') {
      list = [...list].sort((a, b) => a.title.localeCompare(b.title));
    }

    return list;
  }, [currentState]);

  const visibleTasks = useMemo(() => {
    if (!currentState) return [];
    const stageFilter = currentState.taskStageFilter || 'all';
    if (stageFilter === 'all') return boardTasks;
    return boardTasks.filter((task) => task.stage === stageFilter);
  }, [boardTasks, currentState]);

  const stageCounts = useMemo(() => {
    const counts: Record<WorkflowStage, number> = {
      planning: 0,
      design: 0,
      development: 0,
      review: 0,
      release: 0,
    };
    if (!currentState) return counts;
    for (const task of currentState.tasks) {
      if (task.stage in counts) {
        counts[task.stage] += 1;
      }
    }
    return counts;
  }, [currentState]);

  if (loadingWorkspace && !currentState) {
    return (
      <div className="p-8 max-w-4xl mx-auto space-y-4">
        <div className="h-8 w-64 bg-slate-200 rounded animate-pulse" />
        <div className="h-4 w-96 bg-slate-200 rounded animate-pulse" />
        <div className="h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (!currentState) {
    return (
      <div className="p-10 text-center space-y-4">
        <p className="text-sm text-slate-600">Select a workspace from the Dashboard to begin.</p>
        <button
          type="button"
          onClick={() => navigateTo('dashboard')}
          className="px-4 py-2 rounded-md bg-slate-900 text-white text-sm font-medium"
        >
          Go to Dashboard
        </button>
      </div>
    );
  }

  const handleStageChange = (stage: WorkflowStage) => {
    updateImmediate((prev) => ({ ...prev, workflowStage: stage }));
  };

  const handleTabChange = (tab: WorkspaceTab) => {
    updateImmediate((prev) => ({ ...prev, activeTab: tab }));
  };

  const handleToggleTaskSelected = (taskId: number) => {
    updateImmediate((prev) => {
      const exists = prev.selectedTasks.includes(taskId);
      const selectedTasks = exists
        ? prev.selectedTasks.filter((id) => id !== taskId)
        : [...prev.selectedTasks, taskId];
      return { ...prev, selectedTasks };
    });
  };

  const handleToggleTaskCompleted = (taskId: number) => {
    updateImmediate((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, completed: !t.completed } : t)),
    }));
  };

  const handleAddTask = (payload: {
    title: string;
    summary?: string;
    imageDataUrl?: string;
    imageName?: string;
    stage: WorkflowStage;
    priority: TaskItem['priority'];
  }) => {
    updateImmediate((prev) => {
      const nextId = prev.tasks.reduce((max, t) => Math.max(max, t.id), 0) + 1;
      const newTask = createNewTaskItem({
        nextId,
        title: payload.title,
        summary: payload.summary,
        imageDataUrl: payload.imageDataUrl,
        imageName: payload.imageName,
        stage: payload.stage,
        priority: payload.priority,
        assignee: user?.name || 'Unassigned',
      });
      return {
        ...prev,
        tasks: [...prev.tasks, newTask],
        selectedTasks: [...prev.selectedTasks, nextId],
      };
    });
  };

  const handleUpdateTask = (taskId: number, updates: UpdateTaskInput) => {
    updateImmediate((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === taskId ? updateTaskItem(t, updates) : t)),
    }));
  };

  const handleTaskStageChange = (taskId: number, stage: WorkflowStage) => {
    updateImmediate((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, stage } : t)),
    }));
  };

  const handleDeleteTask = (taskId: number) => {
    updateImmediate((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== taskId),
      selectedTasks: prev.selectedTasks.filter((id) => id !== taskId),
    }));
  };

  const handleExportWorkspace = (format: ExportFormat) => {
    if (!currentState) return;
    const deviceMeta = {
      deviceId: activeDevice.deviceId,
      deviceName: activeDevice.deviceName,
    };
    const filename = buildWorkspaceReportFilename(
      currentState.projectName,
      currentState.version,
      format
    );

    let blob: Blob;
    if (format === 'pdf') {
      const pdfBytes = generateWorkspacePdfBytes(currentState, deviceMeta);
      blob = new Blob([pdfBytes], { type: 'application/pdf' });
    } else if (format === 'doc') {
      const docHtml = generateWorkspaceDocHtml(currentState, deviceMeta);
      blob = new Blob([docHtml], { type: 'application/msword;charset=utf-8' });
    } else {
      const bundle = buildWorkspaceExportPayload(currentState, deviceMeta);
      const json = JSON.stringify(bundle, null, 2);
      blob = new Blob([json], { type: 'application/json' });
    }

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    setExportedFormatFeedback(format);
    window.setTimeout(() => setExportedFormatFeedback(null), 2500);
  };

  const statePanelContent = (
    <div className="h-full flex flex-col bg-white border-l border-slate-200 w-80 overflow-y-auto">
      <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-900">Workspace State & Sync</span>
        <button
          type="button"
          onClick={onCloseStatePanel}
          className="xl:hidden p-1 rounded text-slate-400 hover:text-slate-700"
          aria-label="Close state panel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-5 text-xs">
        {/* Status summary */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Sync State</span>
            <SyncStatus status={syncStatus} pendingCount={pendingOps.length} />
          </div>
          {syncMessage && <p className="text-slate-600 leading-relaxed">{syncMessage}</p>}
          <button
            type="button"
            onClick={() => void saveWorkshopToCloud()}
            disabled={savingToCloud}
            data-testid="panel-save-to-cloud-btn"
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {savingToCloud ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Saving Workshop...</span>
              </>
            ) : (
              <>
                <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Save Workshop to Cloud</span>
              </>
            )}
          </button>
        </div>

        <div className="border-t border-slate-100 pt-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Connectivity</span>
            <span className={`font-medium ${isOnline ? 'text-emerald-700' : 'text-red-600'}`}>
              {isOnline ? 'Online' : 'Offline'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Cloud Firestore</span>
            <span className="font-mono text-slate-700">
              {wsConnected ? 'Live' : 'Standby'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Cloud Version</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              v{currentState.version}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Last Cloud Sync</span>
            <span className="font-mono tabular-nums text-slate-700">
              {lastCloudSyncAt
                ? new Date(lastCloudSyncAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })
                : 'Not synced yet'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Scroll Offset</span>
            <span className="font-mono tabular-nums text-slate-700">
              {currentState.ui.scrollPosition}px
            </span>
          </div>
        </div>

        {/* Measured Latencies */}
        <div className="border-t border-slate-100 pt-4 space-y-2">
          <div className="font-medium text-slate-700">Measured Latency</div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Local Save (IndexedDB)</span>
            <span className="font-mono tabular-nums text-slate-900">
              {metrics.localSaveLatencyMs !== null ? `${metrics.localSaveLatencyMs}ms` : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Cloud Sync</span>
            <span className="font-mono tabular-nums text-slate-900">
              {metrics.syncLatencyMs !== null ? `${metrics.syncLatencyMs}ms` : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Recovery</span>
            <span className="font-mono tabular-nums text-slate-900">
              {metrics.recoveryLatencyMs !== null ? `${metrics.recoveryLatencyMs}ms` : '—'}
            </span>
          </div>
        </div>

        {/* Cross-Device Switcher for instant multi-device simulation */}
        <div className="border-t border-slate-100 pt-4 space-y-2">
          <label htmlFor="active-device-select" className="block font-medium text-slate-700">
            Active Browser Device
          </label>
          <div className="flex items-center gap-2">
            <Laptop className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            <select
              id="active-device-select"
              value={activeDevice.deviceId}
              onChange={(e) => {
                const chosen = devices.find((d) => d.id === e.target.value);
                if (chosen && chosen.status !== 'REVOKED') {
                  void switchActiveDevice({
                    deviceId: chosen.id,
                    deviceName: chosen.name,
                    deviceType: chosen.deviceType,
                  });
                }
              }}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {devices.length === 0 ? (
                <option value={activeDevice.deviceId}>{activeDevice.deviceName}</option>
              ) : (
                devices.map((d) => (
                  <option key={d.id} value={d.id} disabled={d.status === 'REVOKED'}>
                    {d.name} {d.status === 'REVOKED' ? '(Revoked)' : ''}
                  </option>
                ))
              )}
            </select>
          </div>
          <p className="text-[11px] text-slate-500 leading-snug">
            Each device maintains isolated IndexedDB storage to verify cross-device recovery and
            concurrent edit conflicts.
          </p>
        </div>

        {/* Pending Queue Inspector */}
        <div className="border-t border-slate-100 pt-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-700">
              Pending Sync Queue ({pendingOps.length})
            </span>
            <button
              type="button"
              onClick={() => void triggerSyncNow()}
              disabled={!isOnline || pendingOps.length === 0}
              className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700 font-medium disabled:opacity-40"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>Sync now</span>
            </button>
          </div>

          {pendingOps.length === 0 ? (
            <p className="text-slate-400">No pending operations in IndexedDB.</p>
          ) : (
            <div className="space-y-2">
              {pendingOps.map((op) => (
                <div
                  key={op.operationId}
                  className="p-2.5 rounded border border-amber-200 bg-amber-50/60 space-y-1"
                >
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-slate-800 truncate max-w-[140px]">{op.operationId}</span>
                    <span className="text-amber-800">base v{op.baseVersion}</span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Fields: {Object.keys(op.changes).join(', ') || 'snapshot'}
                  </div>
                  {op.lastError && <div className="text-[11px] text-red-600">{op.lastError}</div>}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Workspace Configuration Backup & Reports */}
        <div className="border-t border-slate-100 pt-4 space-y-2.5">
          <div className="font-medium text-slate-700">Export & Backup</div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => handleExportWorkspace('pdf')}
              data-testid="panel-export-pdf-btn"
              className="rounded-md border border-slate-300 bg-slate-100 px-2 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-200 transition-colors text-center"
            >
              {exportedFormatFeedback === 'pdf' ? 'Saved' : 'PDF'}
            </button>
            <button
              type="button"
              onClick={() => handleExportWorkspace('doc')}
              data-testid="panel-export-doc-btn"
              className="rounded-md border border-slate-300 bg-slate-100 px-2 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-200 transition-colors text-center"
            >
              {exportedFormatFeedback === 'doc' ? 'Saved' : 'Docs'}
            </button>
            <button
              type="button"
              onClick={() => handleExportWorkspace('json')}
              data-testid="panel-export-json-btn"
              className="rounded-md border border-slate-300 bg-slate-100 px-2 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-200 transition-colors text-center"
            >
              {exportedFormatFeedback === 'json' ? 'Saved' : 'JSON'}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 leading-snug">
            Export stage-grouped PDF or Docs reports, or download full JSON workspace state.
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 overflow-hidden relative">
      {/* Center Work Area */}
      <div
        ref={scrollContainerRef}
        onScroll={(e) => updateScrollPosition(e.currentTarget.scrollTop)}
        data-testid="workspace-scroll-container"
        className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-6"
      >
        <div className="max-w-4xl mx-auto space-y-6 pb-16">
          {/* Recovery Summary Banner */}
          {recoverySummary && (
            <div
              data-testid="recovery-summary-banner"
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="text-xs font-semibold text-slate-900">
                  Workspace Reconstructed · {recoverySummary.sourceDeviceName} ·{' '}
                  <span className="font-mono tabular-nums">
                    v{recoverySummary.localVersion}
                  </span>
                </div>
                <p className="text-xs text-slate-600">{recoverySummary.note}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowRecoveryModal(true)}
                  className="px-3 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  Inspect State
                </button>
                <button
                  type="button"
                  onClick={dismissRecoverySummary}
                  className="px-3 py-1.5 rounded-md bg-slate-900 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  Continue
                </button>
              </div>
            </div>
          )}

          {/* Unresolved Conflict Banner */}
          {activeConflict && (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-xs text-red-900">
                  <span className="font-semibold">Version conflict detected:</span> Your local edit
                  (base v{activeConflict.baseVersion}) overlaps with cloud v
                  {activeConflict.serverVersion}. Review both versions before syncing further.
                </div>
              </div>
              <button
                type="button"
                onClick={() => openConflictModal(activeConflict)}
                className="px-3 py-1.5 rounded-md bg-red-600 text-white text-xs font-medium hover:bg-red-700 whitespace-nowrap shrink-0"
              >
                Resolve Conflict
              </button>
            </div>
          )}

          {/* Project Title & Workflow Stage Stepper */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex-1 min-w-0">
                <label htmlFor="workspace-project-name" className="sr-only">
                  Project Name
                </label>
                <input
                  id="workspace-project-name"
                  type="text"
                  value={currentState.projectName}
                  onChange={(e) =>
                    updateDebounced((prev) => ({ ...prev, projectName: e.target.value }))
                  }
                  className="font-display text-xl sm:text-2xl font-semibold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-200 focus:border-blue-600 focus:outline-none w-full py-0.5"
                />
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1">
                  <span>Selected tasks: {currentState.selectedTasks.length}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">Version {currentState.version}</span>
                  <span aria-hidden="true">·</span>
                  <span>Last source: {currentState.sourceDeviceName || activeDevice.deviceName}</span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => void saveWorkshopToCloud()}
                  disabled={savingToCloud}
                  data-testid="save-to-cloud-btn"
                  className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    cloudSaveSuccessAt
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-blue-600 text-white hover:bg-blue-700'
                  } disabled:opacity-60`}
                >
                  {savingToCloud ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>Saving...</span>
                    </>
                  ) : cloudSaveSuccessAt ? (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Saved to Cloud</span>
                    </>
                  ) : (
                    <>
                      <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Save to Cloud</span>
                    </>
                  )}
                </button>

                <ExportMenu
                  lastExportedFormat={exportedFormatFeedback}
                  onExport={handleExportWorkspace}
                />
              </div>
            </div>

            {/* Workflow Stage Stepper */}
            <div>
              <div className="text-xs font-medium text-slate-500 mb-2">Workflow Stage</div>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Workflow Stage">
                {WORKFLOW_STAGES.map((stage, idx) => {
                  const isCurrent = currentState.workflowStage === stage;
                  const stageIdx = WORKFLOW_STAGES.indexOf(currentState.workflowStage);
                  const isPast = idx < stageIdx;
                  return (
                    <button
                      key={stage}
                      type="button"
                      onClick={() => handleStageChange(stage)}
                      aria-pressed={isCurrent}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                        isCurrent
                          ? 'bg-blue-600 text-white'
                          : isPast
                            ? 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {isPast && <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />}
                      <span>{stage}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Segmented Workspace Tabs */}
          <div className="border-b border-slate-200 flex items-center gap-6 overflow-x-auto" role="tablist">
            {(
              [
                { id: 'overview', label: 'Overview & Editor' },
                { id: 'tasks', label: `Tasks (${currentState.tasks.length})` },
                { id: 'notes', label: 'Handoff Notes' },
                { id: 'activity', label: 'Sync Activity' },
              ] as const
            ).map((tab) => {
              const active = currentState.activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleTabChange(tab.id)}
                  className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Tab Panel: Overview & Editor */}
          {currentState.activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="workspace-editor-textarea"
                    className="text-sm font-semibold text-slate-900"
                  >
                    Project Implementation Brief
                  </label>
                  <span className="text-xs text-slate-400">Auto-persists to IndexedDB</span>
                </div>
                <textarea
                  id="workspace-editor-textarea"
                  rows={10}
                  value={currentState.editorContent}
                  onChange={(e) =>
                    updateDebounced((prev) => ({ ...prev, editorContent: e.target.value }))
                  }
                  placeholder="Describe the active implementation work, blockers, and technical context..."
                  className="w-full rounded-md border border-slate-200 bg-slate-50/50 p-3.5 text-sm text-slate-900 leading-relaxed focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {/* Quick Task Selection Preview in Overview so users can also select tasks right here */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Active Task Focus ({currentState.selectedTasks.length} selected)
                  </h3>
                  <button
                    type="button"
                    onClick={() => handleTabChange('tasks')}
                    className="text-xs font-medium text-blue-600 hover:text-blue-700"
                  >
                    Manage all tasks
                  </button>
                </div>

                {currentState.tasks.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    No tasks added yet. Open the Tasks tab to assign deliverables to Planning,
                    Design, or Development.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {currentState.tasks.map((task) => {
                      const isSelected = currentState.selectedTasks.includes(task.id);
                      return (
                        <div key={task.id} className="py-2.5 flex items-center justify-between gap-3">
                          <label className="flex items-center gap-3 cursor-pointer min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleTaskSelected(task.id)}
                              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                            />
                            <span
                              className={`text-sm truncate ${
                                task.completed ? 'line-through text-slate-400' : 'text-slate-800'
                              }`}
                            >
                              {task.title}
                            </span>
                          </label>
                          <span className="text-xs text-slate-500 capitalize shrink-0">
                            {task.stage} · {task.priority}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tab Panel: Tasks */}
          {currentState.activeTab === 'tasks' && (
            <TaskSection
              tasks={currentState.tasks}
              visibleTasks={visibleTasks}
              boardTasks={boardTasks}
              selectedTasks={currentState.selectedTasks}
              stageCounts={stageCounts}
              taskStageFilter={currentState.taskStageFilter || 'all'}
              taskFilter={currentState.taskFilter}
              taskSort={currentState.taskSort}
              taskViewMode={currentState.taskViewMode || 'list'}
              searchQuery={currentState.searchQuery}
              defaultStage={currentState.workflowStage}
              onAddTask={handleAddTask}
              onUpdateTask={handleUpdateTask}
              onToggleTaskSelected={handleToggleTaskSelected}
              onToggleTaskCompleted={handleToggleTaskCompleted}
              onChangeTaskStage={handleTaskStageChange}
              onDeleteTask={handleDeleteTask}
              onChangeStageFilter={(stage) =>
                updateImmediate((prev) => ({ ...prev, taskStageFilter: stage }))
              }
              onChangeTaskFilter={(filter) =>
                updateImmediate((prev) => ({ ...prev, taskFilter: filter }))
              }
              onChangeSearchQuery={(query) =>
                updateDebounced((prev) => ({ ...prev, searchQuery: query }))
              }
              onChangeTaskSort={(sort) =>
                updateImmediate((prev) => ({ ...prev, taskSort: sort }))
              }
              onChangeTaskViewMode={(mode) =>
                updateImmediate((prev) => ({ ...prev, taskViewMode: mode }))
              }
            />
          )}

          {/* Tab Panel: Handoff Notes */}
          {currentState.activeTab === 'notes' && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="workspace-notes-textarea"
                  className="text-sm font-semibold text-slate-900"
                >
                  Cross-Device Handoff & Engineering Notes
                </label>
                <span className="text-xs text-slate-400">Synced with workspace state</span>
              </div>
              <textarea
                id="workspace-notes-textarea"
                rows={12}
                value={currentState.notesContent}
                onChange={(e) =>
                  updateDebounced((prev) => ({ ...prev, notesContent: e.target.value }))
                }
                placeholder="Write checklists, environment notes, or device handoff instructions..."
                className="w-full rounded-md border border-slate-200 bg-slate-50/50 p-3.5 text-sm text-slate-900 leading-relaxed focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}

          {/* Tab Panel: Sync Activity */}
          {currentState.activeTab === 'activity' && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              {workspaceLogs.length === 0 ? (
                <div className="p-6 text-sm text-slate-500">
                  {isOnline
                    ? 'No synchronization events for this workspace yet.'
                    : 'Offline — cloud audit history will load once reconnected.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {workspaceLogs.map((log) => (
                    <div key={log.id} className="p-4 flex items-center justify-between gap-4 text-sm">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-slate-900 font-medium">{log.message}</div>
                        <div className="text-xs text-slate-500">
                          {log.deviceName} · <span className="font-mono">{log.operationId}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-xs tabular-nums text-slate-700">
                          {log.version ? `v${log.version}` : log.status}
                        </div>
                        <div className="text-xs tabular-nums text-slate-400">
                          {new Date(log.createdAt).toLocaleTimeString()}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Extra scroll section to make scrollPosition capture & restoration clearly testable */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Workspace Context Snapshot</h3>
            <p className="text-xs text-slate-500">
              Your current route, active tab, workflow stage, task selections, editor drafts, and
              scroll position ({currentState.ui.scrollPosition}px) are continuously captured to
              IndexedDB and synchronized across devices.
            </p>
          </div>
        </div>
      </div>

      {/* Desktop Right State Panel */}
      <aside className="hidden xl:block shrink-0">{statePanelContent}</aside>

      {/* Tablet / Mobile State Panel Drawer */}
      {statePanelOpen && (
        <div className="fixed inset-0 z-50 xl:hidden flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseStatePanel}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{statePanelContent}</div>
        </div>
      )}

      <RecoveryModal
        open={showRecoveryModal}
        summary={recoverySummary}
        currentState={currentState}
        onClose={() => setShowRecoveryModal(false)}
      />
    </div>
  );
}
