import { useEffect, useState } from 'react';
import { ArrowRight, Plus, Search, X } from 'lucide-react';
import { firestoreService } from '../services/firestoreService';
import { useWorkspaceStore } from '../state/workspaceStore';
import type { SyncLogRecord } from '../state/stateTypes';

export function Dashboard() {
  const {
    user,
    workspaces,
    devices,
    pendingOps,
    openWorkspace,
    createWorkspace,
    activeDevice,
    isOnline,
    metrics,
  } = useWorkspaceStore();

  const [search, setSearch] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [creatingSample, setCreatingSample] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [recentLogs, setRecentLogs] = useState<SyncLogRecord[]>([]);

  useEffect(() => {
    if (!user?.id || !isOnline) return;
    firestoreService
      .getLogs(user.id, 'all')
      .then((logs) => setRecentLogs(logs.slice(0, 8)))
      .catch(() => undefined);
  }, [user?.id, isOnline, workspaces]);

  const filteredWorkspaces = workspaces.filter((ws) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return ws.name.toLowerCase().includes(q) || ws.description.toLowerCase().includes(q);
  });

  const activeDevicesCount = devices.filter((d) => d.status === 'ACTIVE').length;
  const conflictCount = workspaces.filter((w) => w.hasConflict).length;

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!newName.trim()) {
      setCreateError('Project name is required.');
      return;
    }
    setCreating(true);
    try {
      const created = await createWorkspace(newName.trim(), newDesc.trim());
      setShowCreateModal(false);
      setNewName('');
      setNewDesc('');
      if (created) {
        await openWorkspace(created.id);
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Workspace Dashboard
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Resume any active project with full navigation, editor, task, and scroll state restored.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          disabled={!isOnline}
          className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New Project</span>
        </button>
      </div>

      {/* Status Summary Strip (Hairline grid, no nested cards) */}
      <div className="bg-white border border-slate-200 rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-500">Active Workspaces</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {workspaces.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {conflictCount > 0 ? `${conflictCount} conflict needing review` : 'All versions healthy'}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-500">Pending Sync Queue</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {pendingOps.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {pendingOps.length > 0 ? 'Stored locally in IndexedDB' : 'Queue clear'}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-500">Registered Devices</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {devices.length || 1}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {activeDevicesCount || 1} active · {activeDevice.deviceName}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-500">Measured Local Save</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {metrics.localSaveLatencyMs !== null ? `${metrics.localSaveLatencyMs}ms` : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {metrics.syncLatencyMs !== null ? `Last sync ${metrics.syncLatencyMs}ms` : 'IndexedDB latency'}
          </div>
        </div>
      </div>

      {/* Projects Section */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold text-slate-900">Your Projects</h2>

          <div className="relative w-full sm:w-72">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter projects..."
              aria-label="Filter projects"
              className="w-full rounded-md border border-slate-200 bg-white pl-9 pr-3 py-1.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {filteredWorkspaces.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
            <p className="text-sm text-slate-600">
              {search ? 'No projects match your search query.' : 'No projects created yet.'}
            </p>
            {!search && (
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create First Workspace</span>
                </button>
                <button
                  type="button"
                  disabled={!isOnline || creatingSample}
                  onClick={() => {
                    setCreatingSample(true);
                    void createWorkspace(
                      'Product Launch Workshop',
                      'Sample workshop configured with Cloud Firestore sync and multi-stage tasks.',
                      { seedSample: true }
                    )
                      .then((created) => (created ? openWorkspace(created.id) : undefined))
                      .finally(() => setCreatingSample(false));
                  }}
                  className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <span>{creatingSample ? 'Creating sample...' : 'Load Sample Workshop'}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredWorkspaces.map((ws) => (
              <div
                key={ws.id}
                className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-5 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display text-base font-semibold text-slate-900 leading-snug">
                      {ws.name}
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-slate-500 shrink-0">
                      v{ws.currentVersion}
                    </span>
                  </div>

                  <p className="text-sm text-slate-600 line-clamp-2">
                    {ws.description || 'Active project workspace'}
                  </p>

                  {/* Clean unboxed metadata with typographic separators */}
                  <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <span className="capitalize">{ws.workflowStage}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {ws.completedTaskCount}/{ws.taskCount} tasks
                    </span>
                    {ws.pendingCount ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700 font-medium tabular-nums">
                          {ws.pendingCount} pending sync
                        </span>
                      </>
                    ) : null}
                    {ws.hasConflict ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-red-600 font-medium">Conflict</span>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-400 tabular-nums">
                    {new Date(ws.updatedAt).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>

                  <button
                    type="button"
                    onClick={() => void openWorkspace(ws.id)}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
                  >
                    <span>Open Workspace</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent Cloud Sync Activity */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Recent Synchronization Activity
        </h2>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {recentLogs.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              {isOnline
                ? 'No recent synchronization events recorded.'
                : 'Offline — activity log will refresh when reconnected.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Workspace</th>
                    <th className="py-2.5 px-4">Event</th>
                    <th className="py-2.5 px-4">Device</th>
                    <th className="py-2.5 px-4 text-right">Version</th>
                    <th className="py-2.5 px-4 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {log.workspaceName || `#${log.workspaceId}`}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{log.message}</td>
                      <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">
                        {log.deviceName}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                        {log.version ? `v${log.version}` : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right text-xs tabular-nums text-slate-400 whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Create Workspace Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-project-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 id="new-project-title" className="text-base font-semibold text-slate-900">
                Create New Workspace
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateProject(e)} className="p-5 space-y-4">
              {createError && (
                <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
                  {createError}
                </div>
              )}

              <div>
                <label
                  htmlFor="project-name-input"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Project name
                </label>
                <input
                  id="project-name-input"
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Billing Portal Redesign"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="project-desc-input"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Description
                </label>
                <textarea
                  id="project-desc-input"
                  rows={3}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Scope, goals, or initial handoff notes"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-md border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-md bg-blue-600 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {creating ? 'Creating...' : 'Create Workspace'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
