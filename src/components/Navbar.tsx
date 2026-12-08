import { ChevronRight, Laptop, Menu, PanelRight, Wifi, WifiOff } from 'lucide-react';
import { SyncStatus } from './SyncStatus';
import { useWorkspaceStore } from '../state/workspaceStore';

interface NavbarProps {
  onOpenSidebar: () => void;
  onToggleStatePanel?: () => void;
  showStatePanelToggle?: boolean;
}

export function Navbar({
  onOpenSidebar,
  onToggleStatePanel,
  showStatePanelToggle = false,
}: NavbarProps) {
  const {
    route,
    currentState,
    syncStatus,
    pendingOps,
    isOnline,
    simulatedOffline,
    toggleSimulatedOffline,
    activeDevice,
  } = useWorkspaceStore();

  const breadcrumbLabel =
    route === 'dashboard'
      ? 'Dashboard'
      : route === 'recovery'
        ? 'Recovery Center'
        : route === 'devices'
          ? 'Device Management'
          : currentState?.projectName || 'Workspace';

  return (
    <header className="h-14 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0">
      {/* Left: Mobile menu + Breadcrumb trail */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="lg:hidden p-2 -ml-2 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          aria-label="Open navigation menu"
        >
          <Menu className="w-4 h-4" />
        </button>

        <nav className="flex items-center gap-1.5 text-sm min-w-0" aria-label="Breadcrumb">
          <span className="text-slate-500 whitespace-nowrap hidden sm:inline">StateSync</span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400 hidden sm:inline shrink-0" />
          <span className="font-medium text-slate-900 truncate">{breadcrumbLabel}</span>
          {route === 'workspace' && currentState && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                v{currentState.version}
              </span>
            </>
          )}
        </nav>
      </div>

      {/* Right: Sync Status + Connectivity Toggle + Device Indicator */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="hidden md:flex items-center gap-1.5 text-xs text-slate-600 pr-2 border-r border-slate-200 whitespace-nowrap">
          <Laptop className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          <span className="max-w-[140px] truncate">{activeDevice.deviceName}</span>
        </div>

        <SyncStatus status={syncStatus} pendingCount={pendingOps.length} />

        <button
          type="button"
          onClick={() => void toggleSimulatedOffline()}
          data-testid="toggle-offline-btn"
          aria-label={isOnline ? 'Go offline' : 'Reconnect'}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            isOnline
              ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
          }`}
          title={
            simulatedOffline
              ? 'Simulated offline mode active. Click to reconnect.'
              : 'Online. Click to simulate network disconnect.'
          }
        >
          {isOnline ? (
            <>
              <Wifi className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              <span className="hidden sm:inline">Go Offline</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />
              <span>Reconnect</span>
            </>
          )}
        </button>

        {showStatePanelToggle && onToggleStatePanel && (
          <button
            type="button"
            onClick={onToggleStatePanel}
            className="xl:hidden p-2 rounded-md border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            aria-label="Toggle workspace state inspector"
          >
            <PanelRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </header>
  );
}
