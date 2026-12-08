import { useEffect, useState } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { firestoreService } from '../services/firestoreService';
import { useWorkspaceStore } from '../state/workspaceStore';
import type { ConflictRecord, SnapshotHistoryItem, SyncLogRecord } from '../state/stateTypes';

export function Recovery() {
  const {
    user,
    workspaces,
    isOnline,
    restoreVersion,
    openConflictModal,
    openWorkspace,
  } = useWorkspaceStore();

  const [selectedWsId, setSelectedWsId] = useState<number | 'all'>('all');
  const [history, setHistory] = useState<SnapshotHistoryItem[]>([]);
  const [conflicts, setConflicts] = useState<ConflictRecord[]>([]);
  const [logs, setLogs] = useState<SyncLogRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoringKey, setRestoringKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = async () => {
    if (!user?.id || !isOnline) return;
    setLoading(true);
    try {
      const [histList, confList, logsList] = await Promise.all([
        firestoreService.getHistory(user.id, selectedWsId, workspaces),
        firestoreService.getConflicts(user.id, selectedWsId, workspaces),
        firestoreService.getLogs(user.id, selectedWsId),
      ]);
      setHistory(histList);
      setConflicts(confList);
      setLogs(logsList);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [user?.id, selectedWsId, isOnline, workspaces]);

  const handleRestore = async (item: SnapshotHistoryItem) => {
    const key = `${item.workspaceId}:${item.version}`;
    setRestoringKey(key);
    setNotice(null);
    try {
      await restoreVersion(item.workspaceId, item.version);
      setNotice(
        `Restored "${item.workspaceName || `Workspace ${item.workspaceId}`}" from v${item.version} as a new cloud version.`
      );
      await loadData();
    } finally {
      setRestoringKey(null);
    }
  };

  const unresolvedConflicts = conflicts.filter((c) => c.status === 'UNRESOLVED');

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Recovery Center
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Inspect historical version snapshots, resolve concurrent edit conflicts, and restore
            prior workspace states.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="recovery-ws-filter" className="text-xs font-medium text-slate-600">
            Workspace:
          </label>
          <select
            id="recovery-ws-filter"
            value={selectedWsId}
            onChange={(e) =>
              setSelectedWsId(e.target.value === 'all' ? 'all' : Number(e.target.value))
            }
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-800"
          >
            <option value="all">All workspaces</option>
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {!isOnline && (
        <div className="p-4 rounded-md bg-amber-50 border border-amber-200 text-sm text-amber-800">
          Cloud recovery history requires connectivity. Reconnect to inspect server snapshots and
          conflicts.
        </div>
      )}

      {/* Unresolved Conflicts */}
      {unresolvedConflicts.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Unresolved Conflicts ({unresolvedConflicts.length})
          </h2>
          <div className="space-y-3">
            {unresolvedConflicts.map((c) => (
              <div
                key={c.id}
                className="bg-white border border-red-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-slate-900">
                      {c.workspaceName || `Workspace #${c.workspaceId}`} — Conflict #{c.id}
                    </div>
                    <div className="text-xs text-slate-600">
                      {c.deviceName} submitted base <span className="font-mono">v{c.baseVersion}</span>{' '}
                      while cloud was at <span className="font-mono">v{c.serverVersion}</span> ·
                      Fields: {c.conflictedFields.join(', ')}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openConflictModal(c)}
                  className="px-4 py-2 rounded-md bg-red-600 text-white text-xs font-medium hover:bg-red-700 whitespace-nowrap shrink-0"
                >
                  Compare & Resolve
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Snapshot Version History */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Historical Workspace Snapshots
        </h2>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {loading && history.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">Loading snapshot history...</div>
          ) : history.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">No historical snapshots found.</div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-3">Workspace</th>
                      <th className="py-2.5 px-3">Ver</th>
                      <th className="py-2.5 px-3">Source Device</th>
                      <th className="py-2.5 px-3">Stage & Content</th>
                      <th className="py-2.5 px-3">Saved At</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {history.map((item) => {
                      const key = `${item.workspaceId}:${item.version}`;
                      const isRestoring = restoringKey === key;
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap text-xs">
                            <button
                              type="button"
                              onClick={() => void openWorkspace(item.workspaceId)}
                              className="hover:underline text-left"
                            >
                              {item.workspaceName || `Workspace ${item.workspaceId}`}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-xs tabular-nums text-slate-800 whitespace-nowrap">
                            v{item.version}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                            {item.deviceName}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 max-w-[180px] lg:max-w-[230px]">
                            <div className="text-xs font-medium capitalize text-slate-800 truncate">
                              {item.state.workflowStage} · {item.state.activeTab}
                            </div>
                            <div className="text-xs text-slate-500 truncate">
                              {item.state.editorContent || 'Empty editor'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-xs tabular-nums text-slate-500 whitespace-nowrap">
                            {new Date(item.createdAt).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              disabled={!isOnline || isRestoring}
                              onClick={() => void handleRestore(item)}
                              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{isRestoring ? 'Restoring...' : 'Restore as New Version'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden divide-y divide-slate-100">
                {history.map((item) => {
                  const key = `${item.workspaceId}:${item.version}`;
                  const isRestoring = restoringKey === key;
                  return (
                    <div key={item.id} className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => void openWorkspace(item.workspaceId)}
                          className="text-sm font-medium text-slate-900 hover:underline text-left truncate"
                        >
                          {item.workspaceName || `Workspace ${item.workspaceId}`}
                        </button>
                        <span className="font-mono text-xs tabular-nums font-medium text-slate-700 shrink-0">
                          v{item.version}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600">
                        {item.deviceName} · <span className="capitalize">{item.state.workflowStage}</span>
                      </div>
                      <p className="text-xs text-slate-500 line-clamp-2">
                        {item.state.editorContent || 'Empty editor'}
                      </p>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] tabular-nums text-slate-400">
                          {new Date(item.createdAt).toLocaleString()}
                        </span>
                        <button
                          type="button"
                          disabled={!isOnline || isRestoring}
                          onClick={() => void handleRestore(item)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{isRestoring ? 'Restoring...' : 'Restore as New Version'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </section>

      {/* Audit Log */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900">Sync & Audit Log</h2>
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {logs.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">No audit entries available.</div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Workspace</th>
                      <th className="py-2.5 px-3">Message</th>
                      <th className="py-2.5 px-3">Operation ID</th>
                      <th className="py-2.5 px-3 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 px-3 text-xs font-medium whitespace-nowrap">
                          <span
                            className={
                              log.status === 'CONFLICT'
                                ? 'text-red-600'
                                : log.status === 'RESTORED'
                                  ? 'text-blue-600'
                                  : 'text-emerald-700'
                            }
                          >
                            {log.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-xs font-medium text-slate-800 whitespace-nowrap">
                          {log.workspaceName || `#${log.workspaceId}`}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600">{log.message}</td>
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-500 truncate max-w-[180px]">
                          {log.operationId}
                        </td>
                        <td className="py-2.5 px-3 text-right text-xs tabular-nums text-slate-400 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleTimeString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden divide-y divide-slate-100">
                {logs.map((log) => (
                  <div key={log.id} className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-medium ${
                          log.status === 'CONFLICT'
                            ? 'text-red-600'
                            : log.status === 'RESTORED'
                              ? 'text-blue-600'
                              : 'text-emerald-700'
                        }`}
                      >
                        {log.status}
                      </span>
                      <span className="tabular-nums text-slate-400">
                        {new Date(log.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-slate-800">
                      {log.workspaceName || `#${log.workspaceId}`}
                    </div>
                    <p className="text-xs text-slate-600">{log.message}</p>
                    <div className="font-mono text-[11px] text-slate-400 truncate">
                      {log.operationId}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
