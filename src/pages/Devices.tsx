import { useState } from 'react';
import { Check, Laptop, Plus, ShieldOff, Smartphone, Tablet } from 'lucide-react';
import { useWorkspaceStore } from '../state/workspaceStore';

export function Devices() {
  const {
    devices,
    activeDevice,
    switchActiveDevice,
    registerNewDevice,
    revokeDevice,
    isOnline,
  } = useWorkspaceStore();

  const [name, setName] = useState('');
  const [deviceType, setDeviceType] = useState<'desktop' | 'tablet' | 'mobile'>('tablet');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Device name is required.');
      return;
    }
    setSubmitting(true);
    try {
      await registerNewDevice(name.trim(), deviceType);
      setName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register device');
    } finally {
      setSubmitting(false);
    }
  };

  const renderIcon = (type: string) => {
    if (type === 'tablet') return <Tablet className="w-4 h-4 text-slate-500" aria-hidden="true" />;
    if (type === 'mobile')
      return <Smartphone className="w-4 h-4 text-slate-500" aria-hidden="true" />;
    return <Laptop className="w-4 h-4 text-slate-500" aria-hidden="true" />;
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto space-y-8">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
          Device Management
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          View registered devices, switch active browser device identity for cross-device testing,
          or revoke compromised sessions.
        </p>
      </div>

      {/* Register Device Form */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Register New Device</h2>
        {error && (
          <div className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}
        <form onSubmit={(e) => void handleRegister(e)} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Office Desktop or Work Tablet"
            aria-label="New device name"
            className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <select
            value={deviceType}
            onChange={(e) => setDeviceType(e.target.value as 'desktop' | 'tablet' | 'mobile')}
            aria-label="Device type"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 bg-white"
          >
            <option value="desktop">Desktop</option>
            <option value="tablet">Tablet</option>
            <option value="mobile">Mobile</option>
          </select>
          <button
            type="submit"
            disabled={!isOnline || submitting}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Register Device</span>
          </button>
        </form>
      </div>

      {/* Registered Devices List */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {devices.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No devices registered yet. Register a device above to manage cross-device sessions.
          </div>
        ) : (
          <>
            {/* Mobile stacked cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {devices.map((dev) => {
            const isCurrent = dev.id === activeDevice.deviceId;
            return (
              <div key={dev.id} className={`p-4 space-y-3 ${isCurrent ? 'bg-blue-50/40' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="mt-0.5 shrink-0">{renderIcon(dev.deviceType)}</span>
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 text-sm truncate">{dev.name}</div>
                      <div className="font-mono text-xs text-slate-400 truncate">{dev.id}</div>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-medium shrink-0 ${
                      dev.status === 'REVOKED'
                        ? 'text-red-600'
                        : dev.status === 'ACTIVE'
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                    }`}
                  >
                    {dev.status === 'REVOKED'
                      ? 'Revoked'
                      : dev.status === 'ACTIVE'
                        ? 'Active'
                        : 'Offline'}
                  </span>
                </div>

                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="capitalize">{dev.deviceType}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Seen {new Date(dev.lastSeen).toLocaleTimeString()}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {isCurrent ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 py-1">
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Current Device</span>
                    </span>
                  ) : (
                    dev.status !== 'REVOKED' && (
                      <button
                        type="button"
                        onClick={() =>
                          void switchActiveDevice({
                            deviceId: dev.id,
                            deviceName: dev.name,
                            deviceType: dev.deviceType,
                          })
                        }
                        className="px-3 py-2 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Switch to Device
                      </button>
                    )
                  )}

                  {dev.status !== 'REVOKED' && !isCurrent && (
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => void revokeDevice(dev.id)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-red-200 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"
                    >
                      <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Revoke</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop & Tablet Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Device</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Last Seen</th>
                <th className="py-3 px-4">Last Sync</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {devices.map((dev) => {
                const isCurrent = dev.id === activeDevice.deviceId;
                return (
                  <tr key={dev.id} className={isCurrent ? 'bg-blue-50/40' : ''}>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <span className="shrink-0">{renderIcon(dev.deviceType)}</span>
                        <div>
                          <div className="font-medium text-slate-900">{dev.name}</div>
                          <div className="font-mono text-xs text-slate-400">{dev.id}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 capitalize text-slate-600">{dev.deviceType}</td>
                    <td className="py-3.5 px-4 text-xs font-medium">
                      <span
                        className={
                          dev.status === 'REVOKED'
                            ? 'text-red-600'
                            : dev.status === 'ACTIVE'
                              ? 'text-emerald-700'
                              : 'text-slate-500'
                        }
                      >
                        {dev.status === 'REVOKED'
                          ? 'Revoked'
                          : dev.status === 'ACTIVE'
                            ? 'Active'
                            : 'Offline'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(dev.lastSeen).toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      {dev.lastSyncAt ? new Date(dev.lastSyncAt).toLocaleString() : 'Never'}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-2">
                      {isCurrent ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 px-2.5 py-1">
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Current Device</span>
                        </span>
                      ) : (
                        dev.status !== 'REVOKED' && (
                          <button
                            type="button"
                            onClick={() =>
                              void switchActiveDevice({
                                deviceId: dev.id,
                                deviceName: dev.name,
                                deviceType: dev.deviceType,
                              })
                            }
                            className="px-3 py-1.5 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Switch to Device
                          </button>
                        )
                      )}

                      {dev.status !== 'REVOKED' && !isCurrent && (
                        <button
                          type="button"
                          disabled={!isOnline}
                          onClick={() => void revokeDevice(dev.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-red-200 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"
                        >
                          <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Revoke</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
          </>
        )}
      </div>
    </div>
  );
}
