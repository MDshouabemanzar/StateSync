import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  auth,
  db,
  firebaseSignOut,
  googleProvider,
  handleFirestoreError,
  OperationType,
  signInWithPopup,
} from '../firebase';
import {
  detectBrowserDevice,
  getActiveDeviceMeta,
  getCachedSessionProfile,
  getLastActiveRouteMeta,
  getSimulatedOfflineMeta,
  setActiveDeviceMeta,
  setCachedSessionProfile,
  setLastActiveRouteMeta,
  setSimulatedOfflineMeta,
  type ActiveDeviceInfo,
} from '../database/stateDatabase';
import {
  clearWorkspacePendingOperations,
  enqueuePendingOperation,
  getPendingOperations,
  loadCachedDeviceList,
  loadCachedWorkspaceList,
  saveCachedDeviceList,
  saveCachedWorkspaceList,
  saveLocalSnapshot,
} from '../services/localPersistence';
import { firestoreService } from '../services/firestoreService';
import { captureWorkspaceState } from '../services/stateCapture';
import { flushPendingOperations } from '../services/syncService';
import { executeWorkspaceRecovery } from '../services/recoveryService';
import { computeRetryDelayMs, createStateChanges } from '../lib/syncLogic';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type {
  ConflictRecord,
  ConflictResolutionStrategy,
  DeviceRecord,
  LatencyMetrics,
  PendingOperation,
  RecoverySummary,
  SyncStatus,
  UserProfile,
  WorkflowStage,
  WorkspaceStateSnapshot,
  WorkspaceSummary,
} from './stateTypes';

export type AppRoute = 'login' | 'dashboard' | 'workspace' | 'recovery' | 'devices';

interface WorkspaceContextValue {
  authReady: boolean;
  user: UserProfile | null;
  route: AppRoute;
  activeWorkspaceId: number | null;
  workspaces: WorkspaceSummary[];
  devices: DeviceRecord[];
  activeDevice: ActiveDeviceInfo;
  simulatedOffline: boolean;
  isOnline: boolean;
  wsConnected: boolean;
  currentState: WorkspaceStateSnapshot | null;
  syncStatus: SyncStatus;
  syncMessage: string | null;
  pendingOps: PendingOperation[];
  activeConflict: ConflictRecord | null;
  conflictModalOpen: boolean;
  recoverySummary: RecoverySummary | null;
  lastCloudSyncAt: string | null;
  savingToCloud: boolean;
  cloudSaveSuccessAt: string | null;
  metrics: LatencyMetrics;
  loadingWorkspace: boolean;
  authError: string | null;

  signInWithGoogle: () => Promise<boolean>;
  signOut: () => Promise<void>;
  navigateTo: (route: AppRoute, workspaceId?: number) => void;
  openWorkspace: (workspaceId: number) => Promise<void>;
  createWorkspace: (
    name: string,
    description: string,
    options?: { seedSample?: boolean }
  ) => Promise<WorkspaceSummary | null>;
  updateWorkspaceState: (
    updater: (prev: WorkspaceStateSnapshot) => WorkspaceStateSnapshot,
    options?: { debounce?: boolean; localOnly?: boolean }
  ) => void;
  toggleSimulatedOffline: () => Promise<void>;
  triggerSyncNow: () => Promise<void>;
  saveWorkshopToCloud: () => Promise<boolean>;
  resolveActiveConflict: (
    strategy: ConflictResolutionStrategy,
    customEditorContent?: string
  ) => Promise<boolean>;
  dismissRecoverySummary: () => void;
  restoreVersion: (workspaceId: number, version: number) => Promise<boolean>;
  switchActiveDevice: (device: ActiveDeviceInfo) => Promise<void>;
  registerNewDevice: (name: string, deviceType: 'desktop' | 'tablet' | 'mobile') => Promise<void>;
  revokeDevice: (deviceId: string) => Promise<void>;
  refreshDashboardData: () => Promise<void>;
  setActiveConflict: (conflict: ConflictRecord | null) => void;
  openConflictModal: (conflict: ConflictRecord) => void;
  closeConflictModal: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function parseRouteFromUrl(): { route: AppRoute; workspaceId: number | null } {
  const path = window.location.pathname;
  const wsMatch = path.match(/^\/workspace\/(\d+)/);
  if (wsMatch) {
    return { route: 'workspace', workspaceId: Number(wsMatch[1]) };
  }
  if (path.startsWith('/recovery')) return { route: 'recovery', workspaceId: null };
  if (path.startsWith('/devices')) return { route: 'devices', workspaceId: null };
  if (path.startsWith('/dashboard')) return { route: 'dashboard', workspaceId: null };
  return { route: 'dashboard', workspaceId: null };
}

function toUserProfile(fbUser: FirebaseUser): UserProfile {
  return {
    id: fbUser.uid,
    email: fbUser.email || '',
    name: fbUser.displayName || fbUser.email?.split('@')[0] || 'StateSync User',
    photoUrl: fbUser.photoURL || undefined,
  };
}

function mapFirebaseAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before completing authentication.';
  }
  if (msg.includes('auth/popup-blocked')) {
    return 'Browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
  }
  if (msg.includes('auth/network-request-failed')) {
    return 'Network unavailable. Check your internet connection to sign in with Google.';
  }
  if (msg.includes('auth/unauthorized-domain')) {
    return 'This domain is not authorized for Firebase Google Sign-In.';
  }
  return msg || 'Google sign-in failed.';
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const initialUrl = parseRouteFromUrl();
  const [route, setRoute] = useState<AppRoute>(initialUrl.route);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<number | null>(initialUrl.workspaceId);

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [activeDevice, setActiveDevice] = useState<ActiveDeviceInfo>(() => detectBrowserDevice());
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const { isOnline } = useOnlineStatus(simulatedOffline);
  const [wsConnected, setWsConnected] = useState(false);

  const [currentState, setCurrentState] = useState<WorkspaceStateSnapshot | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('SYNCED');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [pendingOps, setPendingOps] = useState<PendingOperation[]>([]);
  const [activeConflict, setActiveConflict] = useState<ConflictRecord | null>(null);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [recoverySummary, setRecoverySummary] = useState<RecoverySummary | null>(null);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<string | null>(null);
  const [savingToCloud, setSavingToCloud] = useState(false);
  const [cloudSaveSuccessAt, setCloudSaveSuccessAt] = useState<string | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [metrics, setMetrics] = useState<LatencyMetrics>({
    localSaveLatencyMs: null,
    syncLatencyMs: null,
    recoveryLatencyMs: null,
  });

  const lastCommittedStateRef = useRef<WorkspaceStateSnapshot | null>(null);
  const latestStateRef = useRef<WorkspaceStateSnapshot | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const syncInFlightRef = useRef(false);
  const pendingSyncRequestedRef = useRef(false);
  const userRef = useRef<UserProfile | null>(null);
  const activeDeviceRef = useRef<ActiveDeviceInfo>(activeDevice);
  const isOnlineRef = useRef<boolean>(isOnline);
  const bootstrappedUidRef = useRef<string | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    activeDeviceRef.current = activeDevice;
  }, [activeDevice]);

  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  const refreshPendingQueue = useCallback(async (uid: string, devId: string, wsId?: number) => {
    const ops = await getPendingOperations(uid, devId, wsId);
    setPendingOps(ops);
    return ops;
  }, []);

  const refreshDashboardData = useCallback(async () => {
    const uid = userRef.current?.id;
    const dev = activeDeviceRef.current;
    if (!uid) return;

    const allOps = await getPendingOperations(uid, dev.deviceId);
    setPendingOps(allOps);

    if (!isOnlineRef.current) {
      const [cachedWs, cachedDevs] = await Promise.all([
        loadCachedWorkspaceList(uid),
        loadCachedDeviceList(uid),
      ]);
      setWorkspaces(
        cachedWs.map((w) => ({
          ...w,
          pendingCount: allOps.filter((op) => op.workspaceId === w.id).length,
        }))
      );
      if (cachedDevs.length > 0) setDevices(cachedDevs);
      return;
    }

    try {
      const [wsList, devList] = await Promise.all([
        firestoreService.listWorkspaces(uid),
        firestoreService.listDevices(uid),
      ]);
      const enriched = wsList.map((w) => ({
        ...w,
        pendingCount: allOps.filter((op) => op.workspaceId === w.id).length,
      }));
      setWorkspaces(enriched);
      setDevices(devList);
      await Promise.all([
        saveCachedWorkspaceList(uid, enriched),
        saveCachedDeviceList(uid, devList),
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions') || msg.includes('Quota exceeded')) {
        throw err;
      }
      const [cachedWs, cachedDevs] = await Promise.all([
        loadCachedWorkspaceList(uid),
        loadCachedDeviceList(uid),
      ]);
      if (cachedWs.length > 0) setWorkspaces(cachedWs);
      if (cachedDevs.length > 0) setDevices(cachedDevs);
    }
  }, []);

  const runSyncWorker = useCallback(async () => {
    const uid = userRef.current?.id;
    const dev = activeDeviceRef.current;
    if (!uid || !isOnlineRef.current) {
      return;
    }
    if (syncInFlightRef.current) {
      pendingSyncRequestedRef.current = true;
      return;
    }

    const currentOps = await getPendingOperations(uid, dev.deviceId);
    if (currentOps.length === 0) return;

    syncInFlightRef.current = true;
    pendingSyncRequestedRef.current = false;
    setSyncStatus('SYNCING');
    setSyncMessage('Synchronizing local changes to Cloud Firestore...');

    let pausedByErrorOrConflict = false;
    try {
      const result = await flushPendingOperations(
        uid,
        dev.deviceId,
        dev.deviceType,
        !isOnlineRef.current
      );
      const remaining = await getPendingOperations(uid, dev.deviceId);
      setPendingOps(remaining);

      if (result.conflict) {
        pausedByErrorOrConflict = true;
        setActiveConflict(result.conflict);
        setConflictModalOpen(true);
        setSyncStatus('CONFLICT');
        setSyncMessage('Version conflict detected with Cloud Firestore.');
        return;
      }

      if (result.error) {
        pausedByErrorOrConflict = true;
        setSyncStatus('PENDING_SYNC');
        setSyncMessage(result.error);
        const maxRetry = remaining.reduce((acc, o) => Math.max(acc, o.retryCount), 0);
        if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = window.setTimeout(() => {
          void runSyncWorker();
        }, computeRetryDelayMs(maxRetry));
        return;
      }

      if (result.latestState) {
        if (latestStateRef.current?.workspaceId === result.latestState.workspaceId) {
          const updated: WorkspaceStateSnapshot = {
            ...latestStateRef.current,
            version: result.latestState.version,
            updatedAt: result.latestState.updatedAt,
            sourceDeviceId: result.latestState.sourceDeviceId,
            sourceDeviceName: result.latestState.sourceDeviceName,
          };
          latestStateRef.current = updated;
          lastCommittedStateRef.current = updated;
          setCurrentState(updated);
        }
        setLastCloudSyncAt(new Date().toISOString());
      }

      if (result.syncLatencyMs) {
        setMetrics((m) => ({ ...m, syncLatencyMs: result.syncLatencyMs ?? m.syncLatencyMs }));
      }

      if (remaining.length === 0) {
        setSyncStatus('SYNCED');
        setSyncMessage(null);
      } else {
        setSyncStatus('PENDING_SYNC');
        pendingSyncRequestedRef.current = true;
      }

      await refreshDashboardData();
    } finally {
      syncInFlightRef.current = false;
      if (!pausedByErrorOrConflict && pendingSyncRequestedRef.current && isOnlineRef.current) {
        pendingSyncRequestedRef.current = false;
        void runSyncWorker();
      }
    }
  }, [refreshDashboardData]);

  const openWorkspace = useCallback(
    async (workspaceId: number) => {
      const uid = userRef.current?.id;
      const dev = activeDeviceRef.current;
      if (!uid) return;

      setLoadingWorkspace(true);
      setActiveWorkspaceId(workspaceId);
      setRoute('workspace');
      const targetUrl = `/workspace/${workspaceId}`;
      if (window.location.pathname !== targetUrl) {
        window.history.replaceState(null, '', targetUrl);
      }
      await setLastActiveRouteMeta(uid, targetUrl);

      try {
        const outcome = await executeWorkspaceRecovery(
          uid,
          workspaceId,
          dev.deviceId,
          dev.deviceName,
          !isOnlineRef.current
        );

        if (outcome.snapshot) {
          latestStateRef.current = outcome.snapshot;
          lastCommittedStateRef.current = outcome.snapshot;
          setCurrentState(outcome.snapshot);
        } else {
          setCurrentState(null);
        }

        if (outcome.summary) {
          setRecoverySummary(outcome.summary);
          setMetrics((m) => ({
            ...m,
            recoveryLatencyMs: outcome.summary?.recoveryLatencyMs ?? m.recoveryLatencyMs,
          }));
        }

        const ops = await refreshPendingQueue(uid, dev.deviceId);
        if (outcome.conflicts.length > 0) {
          setActiveConflict(outcome.conflicts[0]);
          setConflictModalOpen(true);
          setSyncStatus('CONFLICT');
        } else if (!isOnlineRef.current) {
          setSyncStatus(ops.length > 0 ? 'SAVED_LOCAL' : 'OFFLINE');
        } else if (ops.length > 0) {
          setSyncStatus('PENDING_SYNC');
          void runSyncWorker();
        } else {
          setSyncStatus('SYNCED');
          if (outcome.onlineReached) {
            setLastCloudSyncAt(new Date().toISOString());
          }
        }
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [refreshPendingQueue, runSyncWorker]
  );

  // Firebase Auth listener & startup session restoration
  useEffect(() => {
    let mounted = true;
    let unsubscribeAuth: (() => void) | undefined;

    async function initAuthAndDevice() {
      const [dev, simOffline] = await Promise.all([
        getActiveDeviceMeta(),
        getSimulatedOfflineMeta(),
      ]);
      if (!mounted) return;
      setActiveDevice(dev);
      activeDeviceRef.current = dev;
      setSimulatedOffline(simOffline);

      unsubscribeAuth = onAuthStateChanged(auth, async (fbUser) => {
        if (!mounted) return;
        const browserOn = typeof navigator === 'undefined' ? true : navigator.onLine;
        const canReachCloud = !simOffline && browserOn;

        let authenticatedUser: UserProfile | null = fbUser ? toUserProfile(fbUser) : null;
        if (!authenticatedUser && !canReachCloud) {
          authenticatedUser = await getCachedSessionProfile();
        }

        if (!mounted) return;
        setUser(authenticatedUser);
        userRef.current = authenticatedUser;
        await setCachedSessionProfile(authenticatedUser);

        if (authenticatedUser) {
          if (bootstrappedUidRef.current === authenticatedUser.id) {
            setAuthReady(true);
            return;
          }
          bootstrappedUidRef.current = authenticatedUser.id;

          if (canReachCloud) {
            try {
              if (fbUser) {
                await fbUser.getIdToken(true);
              }
              await firestoreService.ensureUserProfile(authenticatedUser);
              await firestoreService.ensureDeviceActive(authenticatedUser.id, dev, false);
            } catch (err) {
              console.warn('Cloud profile init skipped:', err);
            }
          }

          const urlParsed = parseRouteFromUrl();
          const savedRoute = await getLastActiveRouteMeta(authenticatedUser.id);
          const targetWsId =
            urlParsed.route === 'workspace' && urlParsed.workspaceId
              ? urlParsed.workspaceId
              : window.location.pathname === '/' && savedRoute?.match(/^\/workspace\/(\d+)/)
                ? Number(savedRoute.match(/^\/workspace\/(\d+)/)![1])
                : null;

          if (targetWsId) {
            setLoadingWorkspace(true);
          }
          setAuthReady(true);

          await refreshDashboardData();

          if (targetWsId) {
            await openWorkspace(targetWsId);
          } else if (window.location.pathname === '/' && savedRoute) {
            if (savedRoute === '/recovery') {
              setRoute('recovery');
              window.history.replaceState(null, '', '/recovery');
            } else if (savedRoute === '/devices') {
              setRoute('devices');
              window.history.replaceState(null, '', '/devices');
            } else {
              setRoute('dashboard');
              window.history.replaceState(null, '', '/dashboard');
            }
          } else {
            setRoute(urlParsed.route);
          }
        } else {
          bootstrappedUidRef.current = null;
          setAuthReady(true);
          setRoute('login');
        }
      });
    }

    void initAuthAndDevice();
    return () => {
      mounted = false;
      if (unsubscribeAuth) unsubscribeAuth();
    };
  }, [openWorkspace, refreshDashboardData]);

  // Register Service Worker for offline shell caching
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => reg.update().catch(() => undefined))
        .catch(() => undefined);
    }
  }, []);

  // Real-time Firestore listener for cross-device workspace updates (only when authReady, user signed in, and online)
  const uid = user?.id;
  useEffect(() => {
    if (!authReady || !uid || !isOnline) {
      setWsConnected(false);
      return;
    }

    const colPath = `users/${uid}/workspaces`;
    const liveQuery = query(
      collection(db, 'users', uid, 'workspaces'),
      where('ownerId', '==', uid),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      liveQuery,
      (snapshot) => {
        setWsConnected(true);
        const list: WorkspaceSummary[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            const updatedAtIso =
              data.updatedAt && typeof data.updatedAt.toDate === 'function'
                ? data.updatedAt.toDate().toISOString()
                : new Date().toISOString();
            const lastCloudSavedIso =
              data.lastCloudSavedAt && typeof data.lastCloudSavedAt.toDate === 'function'
                ? data.lastCloudSavedAt.toDate().toISOString()
                : updatedAtIso;
            return {
              id: Number(data.workspaceId),
              name: String(data.projectName || 'Untitled Workshop'),
              description: String(data.description || ''),
              currentVersion: Number(data.version || 1),
              updatedAt: updatedAtIso,
              lastCloudSavedAt: lastCloudSavedIso,
              workflowStage: (data.workflowStage as WorkflowStage) || 'planning',
              taskCount: Number(data.taskCount || 0),
              completedTaskCount: Number(data.completedTaskCount || 0),
              hasConflict: Boolean(data.hasConflict),
            };
          })
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

        setWorkspaces((prev) => {
          const pendingMap = new Map(prev.map((p) => [p.id, p.pendingCount ?? 0]));
          return list.map((w) => ({
            ...w,
            pendingCount: pendingMap.get(w.id) ?? 0,
          }));
        });
        void saveCachedWorkspaceList(uid, list);
      },
      (error) => {
        setWsConnected(false);
        handleFirestoreError(error, OperationType.LIST, colPath);
      }
    );

    return () => {
      unsubscribe();
      setWsConnected(false);
    };
  }, [authReady, uid, isOnline]);

  const prevIsOnlineRef = useRef<boolean>(isOnline);

  // Trigger sync or recover cloud state automatically when connectivity returns
  useEffect(() => {
    const wasOnline = prevIsOnlineRef.current;
    prevIsOnlineRef.current = isOnline;

    if (isOnline && user && !wasOnline) {
      void (async () => {
        const ops = await getPendingOperations(user.id, activeDeviceRef.current.deviceId);
        if (ops.length > 0) {
          await runSyncWorker();
        } else {
          setSyncStatus((prev) => (prev === 'CONFLICT' ? 'CONFLICT' : 'SYNCED'));
          setSyncMessage(null);
          if (route === 'workspace' && activeWorkspaceId) {
            await openWorkspace(activeWorkspaceId);
          }
        }
        await refreshDashboardData();
      })();
    } else if (!isOnline && user) {
      setSyncStatus((prev) =>
        prev === 'CONFLICT' ? 'CONFLICT' : pendingOps.length > 0 ? 'SAVED_LOCAL' : 'OFFLINE'
      );
    }
  }, [
    isOnline,
    user,
    runSyncWorker,
    refreshDashboardData,
    pendingOps.length,
    route,
    activeWorkspaceId,
    openWorkspace,
  ]);

  const navigateTo = useCallback(
    (nextRoute: AppRoute, workspaceId?: number) => {
      const currentUid = userRef.current?.id;
      if (nextRoute === 'workspace' && workspaceId) {
        void openWorkspace(workspaceId);
        return;
      }
      setRoute(nextRoute);
      const path = `/${nextRoute}`;
      if (window.location.pathname !== path) {
        window.history.replaceState(null, '', path);
      }
      if (currentUid) {
        void setLastActiveRouteMeta(currentUid, path);
      }
    },
    [openWorkspace]
  );

  const persistAndQueueState = useCallback(
    async (
      prevSnapshot: WorkspaceStateSnapshot,
      nextSnapshot: WorkspaceStateSnapshot,
      localOnly = false
    ) => {
      const currentUid = userRef.current?.id;
      const dev = activeDeviceRef.current;
      if (!currentUid) return;

      const captured = captureWorkspaceState(nextSnapshot, dev.deviceId, dev.deviceName);
      const { latencyMs } = await saveLocalSnapshot(currentUid, dev.deviceId, captured);
      setMetrics((m) => ({ ...m, localSaveLatencyMs: latencyMs }));

      if (localOnly) {
        return;
      }

      const changes = createStateChanges(prevSnapshot, captured);
      if (Object.keys(changes).length === 0) return;

      lastCommittedStateRef.current = captured;
      const latestVersion =
        latestStateRef.current?.workspaceId === captured.workspaceId
          ? latestStateRef.current.version
          : captured.version;
      await enqueuePendingOperation(currentUid, {
        workspaceId: captured.workspaceId,
        deviceId: dev.deviceId,
        deviceName: dev.deviceName,
        baseVersion: Math.max(captured.version, latestVersion),
        changes,
        snapshot: captured,
      });

      const ops = await refreshPendingQueue(currentUid, dev.deviceId);
      setSyncStatus(isOnlineRef.current ? 'PENDING_SYNC' : 'SAVED_LOCAL');
      setSyncMessage(
        isOnlineRef.current
          ? `Saved locally (${latencyMs}ms). Syncing ${ops.length} change(s)...`
          : `Saved locally in IndexedDB (${latencyMs}ms). Queued for Cloud Firestore.`
      );

      if (isOnlineRef.current) {
        void runSyncWorker();
      }
    },
    [refreshPendingQueue, runSyncWorker]
  );

  const updateWorkspaceState = useCallback(
    (
      updater: (prev: WorkspaceStateSnapshot) => WorkspaceStateSnapshot,
      options?: { debounce?: boolean; localOnly?: boolean }
    ) => {
      const prev = latestStateRef.current;
      if (!prev) return;

      const next = updater(prev);
      latestStateRef.current = next;
      setCurrentState(next);

      if (options?.localOnly) {
        if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = window.setTimeout(() => {
          void persistAndQueueState(lastCommittedStateRef.current || prev, next, true);
        }, 300);
        return;
      }

      setSyncStatus('SAVED_LOCAL');

      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }

      const delay = options?.debounce ? 600 : 80;
      debounceTimerRef.current = window.setTimeout(() => {
        const baseline = lastCommittedStateRef.current || prev;
        void persistAndQueueState(baseline, latestStateRef.current || next, false);
      }, delay);
    },
    [persistAndQueueState]
  );

  const saveWorkshopToCloud = useCallback(async (): Promise<boolean> => {
    const currentUid = userRef.current?.id;
    const dev = activeDeviceRef.current;
    const activeSnapshot = latestStateRef.current;
    if (!currentUid || !activeSnapshot) return false;

    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const captured = captureWorkspaceState(activeSnapshot, dev.deviceId, dev.deviceName);
    const { latencyMs } = await saveLocalSnapshot(currentUid, dev.deviceId, captured);
    setMetrics((m) => ({ ...m, localSaveLatencyMs: latencyMs }));

    if (!isOnlineRef.current) {
      await enqueuePendingOperation(currentUid, {
        workspaceId: captured.workspaceId,
        deviceId: dev.deviceId,
        deviceName: dev.deviceName,
        baseVersion: captured.version,
        changes: createStateChanges(lastCommittedStateRef.current || captured, captured),
        snapshot: captured,
      });
      await refreshPendingQueue(currentUid, dev.deviceId);
      setSyncStatus('SAVED_LOCAL');
      setSyncMessage('Offline — workshop saved locally in IndexedDB and queued for Cloud.');
      return false;
    }

    setSavingToCloud(true);
    setSyncStatus('SYNCING');
    setSyncMessage('Saving entire workshop to Cloud Firestore...');

    try {
      const saved = await firestoreService.saveFullWorkspaceToCloud(currentUid, captured, dev, {
        reason: 'SAVE_TO_CLOUD',
      });

      await clearWorkspacePendingOperations(currentUid, dev.deviceId, captured.workspaceId);
      await saveLocalSnapshot(currentUid, dev.deviceId, saved.state);
      latestStateRef.current = saved.state;
      lastCommittedStateRef.current = saved.state;
      setCurrentState(saved.state);

      await refreshPendingQueue(currentUid, dev.deviceId);
      const nowIso = new Date().toISOString();
      setLastCloudSyncAt(nowIso);
      setCloudSaveSuccessAt(nowIso);
      setSyncStatus('SYNCED');
      setSyncMessage(
        `Entire workshop saved to Cloud Firestore (v${saved.newVersion}, ${saved.state.tasks.length} tasks).`
      );
      setMetrics((m) => ({ ...m, syncLatencyMs: saved.syncLatencyMs }));
      await refreshDashboardData();

      window.setTimeout(() => {
        setCloudSaveSuccessAt((prev) => (prev === nowIso ? null : prev));
      }, 3000);

      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save workshop to Cloud';
      setSyncStatus('PENDING_SYNC');
      setSyncMessage(msg);
      return false;
    } finally {
      setSavingToCloud(false);
    }
  }, [refreshDashboardData, refreshPendingQueue]);

  const toggleSimulatedOffline = useCallback(async () => {
    const next = !simulatedOffline;
    setSimulatedOffline(next);
    if (next) {
      setSyncStatus((prev) => (prev === 'CONFLICT' ? 'CONFLICT' : 'OFFLINE'));
      setSyncMessage('Offline simulation enabled. Edits are persisted locally in IndexedDB.');
    } else {
      setSyncMessage('Connectivity restored. Checking Cloud Firestore state...');
    }
    await setSimulatedOfflineMeta(next);
  }, [simulatedOffline]);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await cred.user.getIdToken(true);
      const profile = toUserProfile(cred.user);
      setUser(profile);
      userRef.current = profile;
      await setCachedSessionProfile(profile);
      try {
        await firestoreService.ensureUserProfile(profile);
        await firestoreService.ensureDeviceActive(profile.id, activeDeviceRef.current, false);
      } catch (err) {
        console.warn('Cloud profile init deferred:', err);
      }
      await refreshDashboardData();
      navigateTo('dashboard');
      return true;
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
      return false;
    }
  }, [navigateTo, refreshDashboardData]);

  const signOut = useCallback(async () => {
    try {
      await firebaseSignOut(auth);
    } catch {
      // ignore offline logout
    }
    bootstrappedUidRef.current = null;
    await setCachedSessionProfile(null);
    setUser(null);
    userRef.current = null;
    setWorkspaces([]);
    setDevices([]);
    setCurrentState(null);
    setActiveWorkspaceId(null);
    setRoute('login');
    window.history.replaceState(null, '', '/');
  }, []);

  const createWorkspace = useCallback(
    async (
      name: string,
      description: string,
      options?: { seedSample?: boolean }
    ): Promise<WorkspaceSummary | null> => {
      const currentUid = userRef.current?.id;
      const dev = activeDeviceRef.current;
      if (!currentUid) return null;
      const res = await firestoreService.createWorkspace(currentUid, {
        name,
        description,
        deviceId: dev.deviceId,
        deviceName: dev.deviceName,
        deviceType: dev.deviceType,
        seedSample: options?.seedSample,
      });
      await saveLocalSnapshot(currentUid, dev.deviceId, res.state);
      await refreshDashboardData();
      return res.workspace;
    },
    [refreshDashboardData]
  );

  const resolveActiveConflict = useCallback(
    async (strategy: ConflictResolutionStrategy): Promise<boolean> => {
      const currentUid = userRef.current?.id;
      const dev = activeDeviceRef.current;
      if (!currentUid || !activeConflict) return false;

      const res = await firestoreService.resolveConflict(
        currentUid,
        activeConflict,
        strategy,
        dev
      );

      await clearWorkspacePendingOperations(currentUid, dev.deviceId, activeConflict.workspaceId);
      await saveLocalSnapshot(currentUid, dev.deviceId, res.state);
      if (latestStateRef.current?.workspaceId === activeConflict.workspaceId) {
        latestStateRef.current = res.state;
        lastCommittedStateRef.current = res.state;
        setCurrentState(res.state);
      }

      setActiveConflict(null);
      setConflictModalOpen(false);
      await refreshPendingQueue(currentUid, dev.deviceId);
      setSyncStatus('SYNCED');
      setLastCloudSyncAt(new Date().toISOString());
      setSyncMessage(`Conflict resolved (${strategy}) and saved to Cloud at v${res.newVersion}.`);
      await refreshDashboardData();
      return true;
    },
    [activeConflict, refreshDashboardData, refreshPendingQueue]
  );

  const restoreVersion = useCallback(
    async (workspaceId: number, version: number): Promise<boolean> => {
      const currentUid = userRef.current?.id;
      const dev = activeDeviceRef.current;
      if (!currentUid) return false;

      const res = await firestoreService.restoreSnapshot(currentUid, workspaceId, version, dev);
      await clearWorkspacePendingOperations(currentUid, dev.deviceId, workspaceId);
      await saveLocalSnapshot(currentUid, dev.deviceId, res.state);

      if (latestStateRef.current?.workspaceId === workspaceId) {
        latestStateRef.current = res.state;
        lastCommittedStateRef.current = res.state;
        setCurrentState(res.state);
      }

      await refreshPendingQueue(currentUid, dev.deviceId);
      setSyncStatus('SYNCED');
      setLastCloudSyncAt(new Date().toISOString());
      setSyncMessage(`Restored snapshot v${version} as new cloud version v${res.newVersion}.`);
      await refreshDashboardData();
      return true;
    },
    [refreshDashboardData, refreshPendingQueue]
  );

  const switchActiveDevice = useCallback(
    async (device: ActiveDeviceInfo) => {
      setActiveDevice(device);
      activeDeviceRef.current = device;
      await setActiveDeviceMeta(device);
      setActiveConflict(null);
      setConflictModalOpen(false);
      setRecoverySummary(null);
      setCurrentState(null);
      latestStateRef.current = null;
      lastCommittedStateRef.current = null;

      const currentUid = userRef.current?.id;
      if (!currentUid) return;
      if (isOnlineRef.current) {
        await firestoreService.ensureDeviceActive(currentUid, device, false).catch(() => undefined);
      }
      await refreshPendingQueue(currentUid, device.deviceId);
      await refreshDashboardData();

      if (route === 'workspace' && activeWorkspaceId) {
        await openWorkspace(activeWorkspaceId);
      }
    },
    [activeWorkspaceId, openWorkspace, refreshDashboardData, refreshPendingQueue, route]
  );

  const registerNewDevice = useCallback(
    async (name: string, deviceType: 'desktop' | 'tablet' | 'mobile') => {
      const currentUid = userRef.current?.id;
      if (!currentUid) return;
      await firestoreService.registerDevice(currentUid, { name, deviceType });
      await refreshDashboardData();
    },
    [refreshDashboardData]
  );

  const revokeDevice = useCallback(
    async (deviceId: string) => {
      const currentUid = userRef.current?.id;
      if (!currentUid) return;
      await firestoreService.revokeDevice(currentUid, deviceId);
      await refreshDashboardData();
    },
    [refreshDashboardData]
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      authReady,
      user,
      route,
      activeWorkspaceId,
      workspaces,
      devices,
      activeDevice,
      simulatedOffline,
      isOnline,
      wsConnected,
      currentState,
      syncStatus,
      syncMessage,
      pendingOps,
      activeConflict,
      conflictModalOpen,
      recoverySummary,
      lastCloudSyncAt,
      savingToCloud,
      cloudSaveSuccessAt,
      metrics,
      loadingWorkspace,
      authError,
      signInWithGoogle,
      signOut,
      navigateTo,
      openWorkspace,
      createWorkspace,
      updateWorkspaceState,
      toggleSimulatedOffline,
      triggerSyncNow: runSyncWorker,
      saveWorkshopToCloud,
      resolveActiveConflict,
      dismissRecoverySummary: () => setRecoverySummary(null),
      restoreVersion,
      switchActiveDevice,
      registerNewDevice,
      revokeDevice,
      refreshDashboardData,
      setActiveConflict,
      openConflictModal: (conflict: ConflictRecord) => {
        setActiveConflict(conflict);
        setConflictModalOpen(true);
      },
      closeConflictModal: () => setConflictModalOpen(false),
    }),
    [
      authReady,
      user,
      route,
      activeWorkspaceId,
      workspaces,
      devices,
      activeDevice,
      simulatedOffline,
      isOnline,
      wsConnected,
      currentState,
      syncStatus,
      syncMessage,
      pendingOps,
      activeConflict,
      conflictModalOpen,
      recoverySummary,
      lastCloudSyncAt,
      savingToCloud,
      cloudSaveSuccessAt,
      metrics,
      loadingWorkspace,
      authError,
      signInWithGoogle,
      signOut,
      navigateTo,
      openWorkspace,
      createWorkspace,
      updateWorkspaceState,
      toggleSimulatedOffline,
      runSyncWorker,
      saveWorkshopToCloud,
      resolveActiveConflict,
      restoreVersion,
      switchActiveDevice,
      registerNewDevice,
      revokeDevice,
      refreshDashboardData,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspaceStore() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspaceStore must be used inside WorkspaceProvider');
  return ctx;
}
