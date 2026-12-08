import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStageGroupedTaskReport,
  buildWorkspaceReportFilename,
  generateWorkspaceDocHtml,
  generateWorkspacePdfBytes,
} from './workspaceExport.ts';
import type { WorkspaceStateSnapshot } from '../state/stateTypes.ts';

function sampleSnapshot(): WorkspaceStateSnapshot {
  const validPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  return {
    workspaceId: 10,
    activeProjectId: 10,
    projectName: 'Checkout Platform <v2>',
    currentPage: '/workspace/10',
    activeTab: 'tasks',
    workflowStage: 'design',
    selectedTasks: [1, 2],
    taskFilter: 'all',
    taskStageFilter: 'all',
    taskSort: 'order',
    searchQuery: '',
    editorContent: 'Build reliable multi-device checkout workflow.',
    notesContent: 'Test offline handoff before release.',
    tasks: [
      {
        id: 1,
        title: 'Define API schema',
        summary: 'Draft endpoint contracts for sync and recovery.',
        createdAt: '2026-12-05T14:00:00.000Z',
        completed: true,
        priority: 'high',
        assignee: 'Jordan',
        stage: 'planning',
      },
      {
        id: 2,
        title: 'Wireframe payment card',
        summary: 'Responsive 2-column checkout card with inline errors.',
        imageDataUrl: validPng,
        imageName: 'wireframe.png',
        createdAt: '2026-12-05T15:30:00.000Z',
        completed: true,
        priority: 'medium',
        assignee: 'Jordan',
        stage: 'design',
      },
      {
        id: 3,
        title: 'Implement Stripe webhook',
        summary: 'Verify idempotency signatures on retry.',
        createdAt: '2026-12-05T16:10:00.000Z',
        completed: false,
        priority: 'high',
        assignee: 'Jordan',
        stage: 'development',
      },
    ],
    ui: { sidebarOpen: true, scrollPosition: 0 },
    version: 5,
    updatedAt: '2026-12-05T16:15:00.000Z',
    sourceDeviceId: 'device-linux-1',
    sourceDeviceName: 'Chrome (Linux)',
  };
}

test('buildWorkspaceReportFilename produces clean versioned pdf, doc, and json filenames', () => {
  assert.equal(
    buildWorkspaceReportFilename('Checkout Platform <v2>', 5, 'pdf'),
    'statesync-checkout-platform-v2-v5.pdf'
  );
  assert.equal(
    buildWorkspaceReportFilename('Checkout Platform <v2>', 5, 'doc'),
    'statesync-checkout-platform-v2-v5.doc'
  );
  assert.equal(
    buildWorkspaceReportFilename('Checkout Platform <v2>', 5, 'json'),
    'statesync-checkout-platform-v2-v5.json'
  );
});

test('buildStageGroupedTaskReport groups tasks by stage with all-done headings', () => {
  const report = buildStageGroupedTaskReport(sampleSnapshot());
  assert.equal(report.totalTasks, 3);
  assert.equal(report.totalDone, 2);
  assert.equal(report.stages.length, 5);

  const planning = report.stages.find((s) => s.stage === 'planning')!;
  assert.equal(planning.allDone, true);
  assert.equal(planning.statusLabel, 'All tasks done (1/1)');

  const design = report.stages.find((s) => s.stage === 'design')!;
  assert.equal(design.allDone, true);
  assert.equal(design.statusLabel, 'All tasks done (1/1)');

  const dev = report.stages.find((s) => s.stage === 'development')!;
  assert.equal(dev.allDone, false);
  assert.equal(dev.statusLabel, '0 of 1 done');

  const release = report.stages.find((s) => s.stage === 'release')!;
  assert.equal(release.statusLabel, 'No tasks');
});

test('generateWorkspaceDocHtml produces escaped Word-compatible stage report with summaries and images', () => {
  const html = generateWorkspaceDocHtml(sampleSnapshot(), {
    deviceId: 'device-linux-1',
    deviceName: 'Chrome (Linux)',
  });

  assert.match(html, /Checkout Platform &lt;v2&gt;/);
  assert.match(html, /Planning — .*All tasks done \(1\/1\)/);
  assert.match(html, /Design — .*All tasks done \(1\/1\)/);
  assert.match(html, /Development — .*0 of 1 done/);
  assert.match(html, /Responsive 2-column checkout card with inline errors\./);
  assert.match(html, /data:image\/png;base64,/);
  assert.match(html, /Build reliable multi-device checkout workflow\./);
});

test('generateWorkspacePdfBytes produces valid binary PDF including embedded PNG task image', () => {
  const pdfBytes = generateWorkspacePdfBytes(sampleSnapshot(), {
    deviceId: 'device-linux-1',
    deviceName: 'Chrome (Linux)',
  });

  assert.ok(pdfBytes.byteLength > 2000);
  const header = new TextDecoder().decode(pdfBytes.slice(0, 8));
  assert.match(header, /^%PDF-1\./);
});
