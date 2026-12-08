import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import type { SyncStatus as SyncStatusType } from '../state/stateTypes';

interface SyncStatusProps {
  status: SyncStatusType;
  pendingCount?: number;
  compact?: boolean;
}

const STATUS_CONFIG: Record<
  SyncStatusType,
  {
    label: string;
    description: string;
    textClass: string;
    borderClass: string;
    bgClass: string;
    Icon: typeof CheckCircle2;
  }
> = {
  SYNCED: {
    label: 'Synced',
    description: 'The server has accepted and persisted the change.',
    textClass: 'text-emerald-700',
    borderClass: 'border-emerald-200',
    bgClass: 'bg-emerald-50',
    Icon: CheckCircle2,
  },
  SYNCING: {
    label: 'Syncing',
    description: 'A request is currently being processed.',
    textClass: 'text-blue-700',
    borderClass: 'border-blue-200',
    bgClass: 'bg-blue-50',
    Icon: RefreshCw,
  },
  SAVED_LOCAL: {
    label: 'Saved locally',
    description: 'The browser has persisted the change in IndexedDB.',
    textClass: 'text-amber-800',
    borderClass: 'border-amber-200',
    bgClass: 'bg-amber-50',
    Icon: HardDrive,
  },
  PENDING_SYNC: {
    label: 'Pending sync',
    description: 'The change is local but has not been accepted by the server.',
    textClass: 'text-amber-800',
    borderClass: 'border-amber-200',
    bgClass: 'bg-amber-50',
    Icon: Clock,
  },
  CONFLICT: {
    label: 'Conflict',
    description: 'The server detected a stale base version or overlapping edit.',
    textClass: 'text-red-700',
    borderClass: 'border-red-200',
    bgClass: 'bg-red-50',
    Icon: AlertTriangle,
  },
  OFFLINE: {
    label: 'Offline',
    description: 'Network disconnected. Changes will persist locally.',
    textClass: 'text-slate-700',
    borderClass: 'border-slate-300',
    bgClass: 'bg-slate-100',
    Icon: CloudOff,
  },
};

export function SyncStatus({ status, pendingCount = 0, compact = false }: SyncStatusProps) {
  const cfg = STATUS_CONFIG[status];
  const Icon = cfg.Icon;

  return (
    <div
      className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${cfg.bgClass} ${cfg.borderClass} ${cfg.textClass}`}
      title={cfg.description}
      data-testid="sync-status-indicator"
      data-status={status}
    >
      <Icon
        className={`w-3.5 h-3.5 shrink-0 ${status === 'SYNCING' ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      <span>{cfg.label}</span>
      {pendingCount > 0 && status !== 'SYNCED' && (
        <span className="font-mono tabular-nums opacity-80">({pendingCount})</span>
      )}
    </div>
  );
}
