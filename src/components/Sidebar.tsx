import {
  FolderKanban,
  History,
  Laptop,
  LayoutDashboard,
  LogOut,
  X,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { useWorkspaceStore, type AppRoute } from '../state/workspaceStore';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const {
    route,
    navigateTo,
    workspaces,
    activeWorkspaceId,
    activeDevice,
    user,
    signOut,
  } = useWorkspaceStore();

  const navItems: Array<{ id: AppRoute; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'recovery', label: 'Recovery', icon: History },
    { id: 'devices', label: 'Devices', icon: Laptop },
  ];

  const handleNav = (nextRoute: AppRoute, wsId?: number) => {
    navigateTo(nextRoute, wsId);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200 w-64">
      <div className="flex items-center justify-between h-14 px-4 border-b border-slate-200">
        <button
          type="button"
          onClick={() => handleNav('dashboard')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-blue-600 rounded"
        >
          <BrandMark className="w-6 h-6 shrink-0" />
          <span className="font-display font-semibold text-base tracking-tight text-slate-900 whitespace-nowrap">
            StateSync
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          aria-label="Close navigation menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Main navigation">
        <div className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div>
          <div className="px-3 mb-2 text-xs font-medium text-slate-500">Workspaces</div>
          <div className="space-y-1">
            {workspaces.length === 0 ? (
              <p className="px-3 py-2 text-xs text-slate-400">No workspaces yet</p>
            ) : (
              workspaces.map((ws) => {
                const isSelected = route === 'workspace' && activeWorkspaceId === ws.id;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => handleNav('workspace', ws.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-sm transition-colors text-left ${
                      isSelected
                        ? 'bg-blue-50 text-blue-700 font-medium'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <FolderKanban className="w-4 h-4 shrink-0 opacity-75" aria-hidden="true" />
                      <span className="truncate">{ws.name}</span>
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-400 shrink-0">
                      v{ws.currentVersion}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </nav>

      <div className="border-t border-slate-200 p-3 space-y-3">
        <div className="px-2 py-1.5">
          <div className="text-xs font-medium text-slate-900 truncate">{user?.name}</div>
          {user?.email && (
            <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
          )}
          <div className="text-[11px] text-slate-400 truncate mt-0.5">{activeDevice.deviceName}</div>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block shrink-0">{sidebarContent}</aside>

      {/* Mobile/Tablet drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
