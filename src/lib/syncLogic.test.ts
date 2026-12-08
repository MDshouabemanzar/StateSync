import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeConcurrencyConflict,
  applyStateChanges,
  buildRecoveryPlan,
  buildWorkspaceExportFilename,
  buildWorkspaceExportPayload,
  computeRetryDelayMs,
  createStateChanges,
  mergeSnapshots,
  validateWorkspaceState,
} from './syncLogic.ts';
import type { WorkspaceStateSnapshot } from '../state/stateTypes.ts';

function makeSnapshot(overrides: Partial<WorkspaceStateSnapshot> = {}): WorkspaceStateSnapshot {
  return {
    workspaceId: 501,
    activeProjectId: 501,
    projectName: 'E-Commerce Platform',
    currentPage: '/workspace/501',
    activeTab: 'tasks',
    workflowStage: 'development',
    selectedTasks: [12, 15],
    taskFilter: 'all',
    taskSort: 'order',
    searchQuery: '',
    editorContent: 'Payment integration is 70% complete',
    notesContent: 'Check Stripe webhook idempotency.',
    tasks: [
      {
        id: 12,
        title: 'Implement payment gateway',
        completed: false,
        priority: 'high',
        assignee: 'Alex',
        stage: 'development',
      },
      {
        id: 15,
        title: 'Write checkout unit tests',
        completed: true,
        priority: 'medium',
        assignee: 'Maya',
        stage: 'review',
      },
    ],
    ui: {
      sidebarOpen: true,
      scrollPosition: 450,
    },
    version: 12,
    updatedAt: '2026-12-05T12:00:00Z',
    sourceDeviceId: 'device-laptop-a',
    sourceDeviceName: 'Laptop A',
    ...overrides,
  };
}

test('validateWorkspaceState strips sensitive keys and clamps invalid values', () => {
  const dirtyInput = {
    ...makeSnapshot(),
    password: 'leaky-password',
    accessToken: 'jwt-secret',
    ui: { sidebarOpen: false, scrollPosition: -25 },
  };
  const result = validateWorkspaceState(dirtyInput);
  assert.equal(result.valid, true);
  assert.ok(result.sanitized);
  assert.equal(result.sanitized.ui.scrollPosition, 0);
  assert.equal('password' in result.sanitized, false);
  assert.equal('accessToken' in result.sanitized, false);
});

test('validateWorkspaceState rejects oversized editorContent and invalid workspaceId', () => {
  assert.equal(validateWorkspaceState({ workspaceId: -1 }).valid, false);
  assert.equal(
    validateWorkspaceState({
      workspaceId: 1,
      editorContent: 'x'.repeat(50_005),
    }).valid,
    false
  );
});

test('createStateChanges and applyStateChanges round-trip cleanly', () => {
  const base = makeSnapshot();
  const next = makeSnapshot({
    workflowStage: 'review',
    editorContent: 'Payment integration is 95% complete',
    selectedTasks: [12],
  });
  const changes = createStateChanges(base, next);
  assert.deepEqual(Object.keys(changes).sort(), [
    'editorContent',
    'selectedTasks',
    'workflowStage',
  ]);

  const applied = applyStateChanges(base, changes, 13, {
    deviceId: 'device-tablet-b',
    deviceName: 'Tablet B',
  });
  assert.equal(applied.version, 13);
  assert.equal(applied.workflowStage, 'review');
  assert.equal(applied.editorContent, 'Payment integration is 95% complete');
  assert.deepEqual(applied.selectedTasks, [12]);
  assert.equal(applied.sourceDeviceName, 'Tablet B');
});

test('analyzeConcurrencyConflict detects overlapping same-field edit and auto-merges disjoint fields', () => {
  const ancestor = makeSnapshot({ version: 12 });
  const server = makeSnapshot({
    version: 13,
    editorContent: 'Updated by Tablet B on cloud',
  });

  // Same field conflict (both modified editorContent)
  const sameFieldConflict = analyzeConcurrencyConflict(
    server,
    { editorContent: 'Updated offline on Laptop A' },
    ancestor
  );
  assert.equal(sameFieldConflict.hasConflict, true);
  assert.deepEqual(sameFieldConflict.conflictedFields, ['editorContent']);

  // Disjoint field safe merge (server changed editorContent, client only changed workflowStage)
  const disjointMerge = analyzeConcurrencyConflict(
    server,
    { workflowStage: 'review' },
    ancestor
  );
  assert.equal(disjointMerge.hasConflict, false);
  assert.equal(disjointMerge.autoMergedSnapshot?.editorContent, 'Updated by Tablet B on cloud');
  assert.equal(disjointMerge.autoMergedSnapshot?.workflowStage, 'review');

  // UI-only change never triggers conflict
  const uiOnly = analyzeConcurrencyConflict(server, {
    ui: { sidebarOpen: false, scrollPosition: 800 },
    taskViewMode: 'board',
  });
  assert.equal(uiOnly.hasConflict, false);
  assert.equal(uiOnly.autoMergedSnapshot?.taskViewMode, 'board');
});

test('mergeSnapshots supports SERVER, LOCAL, and KEEP_BOTH without losing content', () => {
  const server = makeSnapshot({
    version: 13,
    editorContent: 'Cloud line A',
    selectedTasks: [12],
  });
  const local = makeSnapshot({
    version: 12,
    editorContent: 'Local line B',
    selectedTasks: [15],
    sourceDeviceName: 'Laptop A',
  });

  const keepServer = mergeSnapshots(server, local, 'SERVER');
  assert.equal(keepServer.editorContent, 'Cloud line A');

  const keepLocal = mergeSnapshots(server, local, 'LOCAL');
  assert.equal(keepLocal.editorContent, 'Local line B');
  assert.equal(keepLocal.version, 13);

  const keepBoth = mergeSnapshots(server, local, 'KEEP_BOTH');
  assert.match(keepBoth.editorContent, /Cloud line A/);
  assert.match(keepBoth.editorContent, /Local line B/);
  assert.deepEqual(keepBoth.selectedTasks.sort(), [12, 15]);
});

test('buildRecoveryPlan prioritizes pending local changes and restores cloud state on fresh device', () => {
  const cloud = makeSnapshot({ version: 14, sourceDeviceName: 'Tablet B' });
  const localAhead = makeSnapshot({ version: 12, sourceDeviceName: 'Laptop A' });

  // Fresh second device: no local snapshot
  const secondDevicePlan = buildRecoveryPlan(null, cloud, 0, 'Desktop C', 12);
  assert.equal(secondDevicePlan.chosenSnapshot?.version, 14);
  assert.equal(secondDevicePlan.summary?.source, 'CLOUD');

  // Local device with pending offline edits
  const pendingPlan = buildRecoveryPlan(localAhead, cloud, 2, 'Laptop A', 8);
  assert.equal(pendingPlan.chosenSnapshot?.version, 12);
  assert.equal(pendingPlan.summary?.source, 'LOCAL_AHEAD_OF_CLOUD');
  assert.equal(pendingPlan.summary?.pendingCount, 2);

  // Offline startup with no cloud snapshot
  const offlinePlan = buildRecoveryPlan(localAhead, null, 1, 'Laptop A', 5);
  assert.equal(offlinePlan.summary?.source, 'LOCAL_ONLY');

  // Stale higher local version with 0 pending changes aligns back to authoritative cloud version
  const staleHigherLocal = makeSnapshot({ version: 31, sourceDeviceName: 'Chrome (Windows)' });
  const staleCloud = makeSnapshot({ version: 23, sourceDeviceName: 'Chrome (Windows)' });
  const realignPlan = buildRecoveryPlan(staleHigherLocal, staleCloud, 0, 'Chrome (Windows)', 7);
  assert.equal(realignPlan.chosenSnapshot?.version, 23);
  assert.equal(realignPlan.summary?.source, 'CLOUD');
});

test('computeRetryDelayMs enforces bounded exponential backoff', () => {
  assert.equal(computeRetryDelayMs(0), 1000);
  assert.equal(computeRetryDelayMs(1), 2000);
  assert.equal(computeRetryDelayMs(2), 4000);
  assert.equal(computeRetryDelayMs(10), 16000);
});

test('buildWorkspaceExportFilename and buildWorkspaceExportPayload sanitize and structure backup JSON', () => {
  assert.equal(
    buildWorkspaceExportFilename('Billing Portal (v2)!', 4),
    'statesync-billing-portal-v2-v4.json'
  );
  assert.equal(buildWorkspaceExportFilename('   ', 0), 'statesync-workspace-v1.json');

  const dirtySnapshot = {
    ...makeSnapshot({ projectName: 'Billing Portal', version: 4 }),
    token: 'must-strip',
    secret: 'also-strip',
  } as WorkspaceStateSnapshot;

  const bundle = buildWorkspaceExportPayload(dirtySnapshot, {
    deviceId: 'device-linux-1234',
    deviceName: 'Chrome (Linux)',
  });

  assert.equal(bundle.format, 'statesync-workspace-backup');
  assert.equal(bundle.schemaVersion, 1);
  assert.equal(bundle.exportedFromDevice?.deviceName, 'Chrome (Linux)');
  assert.equal(bundle.workspace.projectName, 'Billing Portal');
  assert.equal(bundle.workspace.version, 4);
  assert.equal('token' in bundle.workspace, false);
  assert.equal('secret' in bundle.workspace, false);
});

test('validateWorkspaceState preserves task summary, valid image, and createdAt while filtering unsafe image URLs', () => {
  const validPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const result = validateWorkspaceState(
    makeSnapshot({
      tasks: [
        {
          id: 1,
          title: 'Safe task',
          summary: 'Detailed summary text',
          imageDataUrl: validPng,
          imageName: 'diagram.png',
          createdAt: '2026-12-05T16:40:00.000Z',
          completed: false,
          priority: 'high',
          assignee: 'Elena',
          stage: 'design',
        },
        {
          id: 2,
          title: 'Unsafe image task',
          summary: 'Should keep summary',
          imageDataUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
          imageName: 'evil.svg',
          createdAt: '2026-12-05T16:41:00.000Z',
          completed: false,
          priority: 'low',
          assignee: 'Elena',
          stage: 'planning',
        },
      ],
    })
  );

  assert.equal(result.valid, true);
  assert.ok(result.sanitized);
  assert.equal(result.sanitized.tasks[0].summary, 'Detailed summary text');
  assert.equal(result.sanitized.tasks[0].imageDataUrl, validPng);
  assert.equal(result.sanitized.tasks[0].imageName, 'diagram.png');
  assert.equal(result.sanitized.tasks[0].createdAt, '2026-12-05T16:40:00.000Z');

  assert.equal(result.sanitized.tasks[1].summary, 'Should keep summary');
  assert.equal(result.sanitized.tasks[1].imageDataUrl, undefined);
  assert.equal(result.sanitized.tasks[1].imageName, undefined);
});

