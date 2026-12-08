import { useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkspaceProvider, useWorkspaceStore } from './state/workspaceStore';
import { Sidebar } from './components/Sidebar';
import { Navbar } from './components/Navbar';
import { ConflictModal } from './components/ConflictModal';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Workspace } from './pages/Workspace';
import { Recovery } from './pages/Recovery';
import { Devices } from './pages/Devices';

function AppShell() {
  const {
    authReady,
    user,
    route,
    activeConflict,
    conflictModalOpen,
    resolveActiveConflict,
    closeConflictModal,
  } = useWorkspaceStore();

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [statePanelOpen, setStatePanelOpen] = useState(false);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Restoring workspace session...</div>
      </div>
    );
  }

  if (!user || route === 'login') {
    return <Login />;
  }

  return (
    <div className="h-screen flex overflow-hidden bg-slate-50">
      <Sidebar
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Navbar
          onOpenSidebar={() => setMobileSidebarOpen(true)}
          onToggleStatePanel={() => setStatePanelOpen((v) => !v)}
          showStatePanelToggle={route === 'workspace'}
        />

        <main className="flex-1 min-h-0 overflow-y-auto">
          {route === 'dashboard' && <Dashboard />}
          {route === 'workspace' && (
            <Workspace
              statePanelOpen={statePanelOpen}
              onCloseStatePanel={() => setStatePanelOpen(false)}
            />
          )}
          {route === 'recovery' && <Recovery />}
          {route === 'devices' && <Devices />}
        </main>
      </div>

      <ConflictModal
        conflict={conflictModalOpen ? activeConflict : null}
        onResolve={resolveActiveConflict}
        onClose={closeConflictModal}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceProvider>
        <AppShell />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}
